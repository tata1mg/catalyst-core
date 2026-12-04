/* global globalThis */
import React from "react"
import { renderStart, renderEnd } from "./render.js"
import { Provider } from "react-redux"
import { Body } from "./document/Body.jsx"
import { Head } from "./document/Head.jsx"

import { StaticRouter, matchRoutes as NestedMatchRoutes } from "react-router"
import ServerRouter from "../../router/ServerRouter.js"
import { renderToPipeableStream } from "react-dom/server"
import { getUserAgentDetails } from "../utils/userAgentUtil.js"
import { generateNonce, isCspNonceEnabled, isValidNonce } from "../utils/cspNonce.js"
import { serverDataFetcher } from "../../web-router/components/RouterDataProvider.jsx"
import { getMetaData } from "../../web-router/utils/metaDataUtils.jsx"
import {
    validateConfigureStore,
    validateGetRoutes,
    validateCustomDocument,
    handleError,
    safeCall,
} from "../utils/validator.js"
import { ChunkExtractor } from "./ChunkExtractor.js"
import {
    readCssFromDisk,
    generateScriptElements,
    generateScriptStrings,
    getDeferredRouteKey,
    getCachedDeferredCssPathsForRoute,
    registerDeferredAssetsForRoute,
    getDeferredPreloadScriptUrls,
    generateModulePreloadLinkElements,
    generateLinkHeader,
    generateCustomLinkHeader,
} from "./extract.js"
import path from "path"
import { Transform } from "node:stream"

import CustomDocument from "@catalyst/template/server/document"

import App from "@catalyst/template/src/js/containers/App/index"
import { getRoutes } from "@catalyst/template/src/js/routes/utils"
import createStore from "@catalyst/template/src/js/store/index.js"
import { SsrRequestProvider } from "../../web-router/components/SsrRequestContext.jsx"
import { getManifest, getAssetManifest, getIntegrityManifest } from "../manifestCache.js"
import { wrapSSRError, formatError } from "../../errors/index.js"
import { resolveOutputMode, getDebugEnvInfo } from "../../scripts/scriptUtils.js"

// Resolved once at module load — spawned via serve.js/start.js, which
// forward the mode as CATALYST_OUTPUT_MODE. Passed an empty argv on purpose:
// this process never sees the parent's CLI flags, so process.argv here would
// never contain --debug/--verbose — only CATALYST_OUTPUT_MODE is real input.
const outputMode = resolveOutputMode([], process.env)
const STAGE_LABEL: Record<string, string> = {
    RENDER: "render",
    FETCHER: "serverFetcher",
    SERVER_SIDE_FUNCTION: "serverSideFunction",
    REQUEST_HANDLING: "request",
}

// One failure is reported once. A render error used to surface at every catch
// site it bubbled through -- render, fetcher, serverSideFunction, request --
// each re-rendering the same broken tree, so one throw printed four coded
// reports and four stacks per request.
const reported = new WeakSet<object>()

// Marks an error that came out of rendering. The fetcher and
// serverSideFunction fallbacks re-render the page; re-rendering after the
// render itself failed only throws the same error again.
const RENDER_FAILED = Symbol.for("catalyst.renderFailed")

const asError = (error: any) => (error && typeof error === "object" ? error : new Error(String(error)))
const markRenderFailure = (error: any) => {
    const err = asError(error)
    err[RENDER_FAILED] = true
    // Already reported by the render path; a thrown string arrives here as a
    // fresh Error the outer catch would otherwise report a second time.
    reported.add(err)
    return err
}
const isRenderFailure = (error: any) => Boolean(error && typeof error === "object" && error[RENDER_FAILED])

const logSSRError = (stage: string, error: any, req?: any) => {
    if (error && typeof error === "object") {
        if (reported.has(error)) return
        reported.add(error)
    }
    const wrapped = wrapSSRError(stage, error)

    // This module is bundled into the app's build, so it cannot reach
    // catalyst-core's terminal renderer by path. The server that loads it
    // provides one (see expressServer.ts); a custom server without it gets the
    // registry's plain formatting.
    const report = (globalThis as any).__catalystReportRuntimeError
    if (typeof report === "function") {
        const where = req ? `${req.method} ${req.originalUrl}` : null
        report({
            error,
            code: wrapped.code,
            docs: wrapped.docUrl,
            scope: [where, STAGE_LABEL[stage]].filter(Boolean).join(" · "),
        })
        return
    }
    // Debug mode's boxed output already embeds the full stack trace (see
    // errors/index.js#formatDebug), so only default/verbose need the original
    // error printed separately to avoid losing the stack.
    const debugEnv = outputMode === "debug" ? getDebugEnvInfo() : undefined
    console.error(formatError(wrapped, outputMode, debugEnv))
    if (outputMode !== "debug") console.error(error)
}

/**
 * Finish a request whose handling failed. Without this a render error left the
 * response open: the browser spun until it timed out and the terminal was the
 * only place the failure showed.
 */
const sendFailure = (res: any, error: any) => {
    // Plain Node response calls, and never a throw: failing while reporting a
    // failure would turn one error into an unhandled rejection.
    try {
        if (res.headersSent) {
            if (!res.writableEnded) res.end()
            return
        }
        const detail =
            process.env.NODE_ENV !== "production" && error
                ? `\n\n${error?.message || String(error)}\n\nThe full error is in the terminal running catalyst start.`
                : ""
        res.statusCode = 500
        res.setHeader?.("content-type", "text/plain; charset=utf-8")
        res.end(`Internal Server Error${detail}`)
    } catch {
        // The connection is already gone; nothing left to tell it.
    }
}

const DEFAULT_SAFE_AREA_INSETS = { top: 0, right: 0, bottom: 0, left: 0 }

const parseSafeAreaFromHeaders = (req: any) => {
    const readEdge = (header: string) => {
        const raw = req.get(header) ?? req.headers[header.toLowerCase()]
        const value = Number(raw)
        return Number.isFinite(value) && value >= 0 ? value : null
    }

    const top = readEdge("X-Safe-Area-Top")
    const right = readEdge("X-Safe-Area-Right")
    const bottom = readEdge("X-Safe-Area-Bottom")
    const left = readEdge("X-Safe-Area-Left")

    if (![top, right, bottom, left].some((value: any) => value !== null)) return null

    return {
        top: top ?? 0,
        right: right ?? 0,
        bottom: bottom ?? 0,
        left: left ?? 0,
    }
}

// App contract checks run at module load, not per request. The validators
// log-and-continue (see server/utils/validator.ts): a violation is reported once
// through the shared structured-error formatter at module load — server startup
// in production, first SSR request in dev — rather than being re-reported on
// every request or swallowed into onRequestError by _handler's try/catch.
validateGetRoutes(getRoutes)
validateConfigureStore(createStore)

// Routes are static for the lifetime of the server — resolve once and reuse
// the same instance per request to avoid per-request allocation.
let _cachedRoutes: any
const getCachedRoutes = () => {
    if (_cachedRoutes === undefined) {
        const getRoutesErr = validateGetRoutes(getRoutes)
        if (getRoutesErr) handleError(getRoutesErr)
        _cachedRoutes = getRoutesErr ? null : getRoutes()
    }
    return _cachedRoutes
}

// Try to import user-defined hooks. These are optional — apps that don't export them
// will get undefined, and safeCall is a no-op for non-functions.
let _onRouteMatch: any,
    _onFetcherSuccess: any,
    _onFetcherError: any,
    _onAppServerSideSuccess: any,
    _onAppServerSideError: any,
    _onRenderError: any,
    _onRequestError: any,
    _getEarlyHintLinks: any
try {
    const hooks = await import("@catalyst/template/server/index.js")
    _onRouteMatch = hooks.onRouteMatch
    _onFetcherSuccess = hooks.onFetcherSuccess
    _onFetcherError = hooks.onFetcherError
    _onAppServerSideSuccess = hooks.onAppServerSideSuccess
    _onAppServerSideError = hooks.onAppServerSideError
    _onRenderError = hooks.onRenderError
    _onRequestError = hooks.onRequestError
    // ({ req, res, matches }) => EarlyHintLink[]: preconnect/preload entries for the early-hints Link
    // header that change per release or per route (see EARLY_HINTS_LINKS). The CDN replays the header
    // to later visitors of the URL, so nothing derived from the user or session belongs here.
    _getEarlyHintLinks = (hooks as any).getEarlyHintLinks
} catch {
    // No hooks file — all hooks remain undefined, safeCall will skip them
}

// Passthrough no-ops used when OTEL_ENABLE is not set; replaced below if enabled.
let withObservability: any = (_service: any, fn: any) => fn
let withSyncObservability: any = (_service: any, fn: any) => fn

// config.json booleans survive the process.env swap in loadEnvironmentVariables(),
// so this is genuinely true at runtime when config sets OTEL_ENABLE: true. The cast
// exists only because TS types process.env values as string | undefined.
if ((process.env.OTEL_ENABLE as any) === true) {
    try {
        const otel = await import("../../otel.js")
        withObservability = otel.withObservability
        withSyncObservability = otel.withSyncObservability
    } catch {
        // otel packages not installed — continue without tracing
    }
}

const SSR_SERVICE = process.env.SERVICE_NAME || `pwa-${process.env.APPLICATION}-node-server`

// ── Early Hints config (config.json) ───────────────────────────────────
// CLOUDFLARE_EARLY_HINTS_ENABLE: when on, the early-hint links are sent as a `Link` header on rendered
// responses so a fronting CDN (e.g. Cloudflare Early Hints) can learn them and replay them as a 103 on
// later requests to the same URL. Off by default. (Cast: config.json booleans survive the env swap.)
const CLOUDFLARE_EARLY_HINTS_ENABLE = (process.env.CLOUDFLARE_EARLY_HINTS_ENABLE as any) === true

// PRELOAD_STATIC_IMPORTS_ENABLE: render a <link rel="modulepreload"> in the head for each static import
// of the route's chunks, so they download alongside the route chunk instead of after it is parsed. Off by
// default: on a slow link, dozens of extra preloads at the LCP image's priority can delay it.
const PRELOAD_STATIC_IMPORTS_ENABLE = (process.env.PRELOAD_STATIC_IMPORTS_ENABLE as any) === true

// EARLY_HINTS_LINKS: static app-supplied preconnect/preload entries, a JSON array of
// { url, rel: "preconnect"|"preload", as?, type?, crossorigin?, fetchPriority? }. URLs that change per
// release or route belong in the getEarlyHintLinks hook instead.
const readEarlyHintsLinks = () => {
    const raw: any = process.env.EARLY_HINTS_LINKS
    if (Array.isArray(raw)) return raw
    try {
        const parsed = JSON.parse(raw || "[]")
        return Array.isArray(parsed) ? parsed : []
    } catch {
        return []
    }
}
const staticHintLinks = generateCustomLinkHeader(readEarlyHintsLinks())

const readNumber = (value: any, fallback: number) => {
    if (value === undefined || value === null || value === "") return fallback
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : fallback
}

// EARLY_HINTS_MAX_DEFERRED_LINKS: how many split() chunks learned from earlier renders of the route are
// hinted at fetchpriority=low. Keeps the header (which a CDN may drop whole when oversized) small.
// Default 10; 0 disables; negative means no cap.
const EARLY_HINTS_MAX_DEFERRED_LINKS = readNumber(process.env.EARLY_HINTS_MAX_DEFERRED_LINKS, 10)
const capDeferredHints = (urls: string[]) =>
    EARLY_HINTS_MAX_DEFERRED_LINKS < 0 ? urls : urls.slice(0, EARLY_HINTS_MAX_DEFERRED_LINKS)

// EARLY_HINTS_MAX_LINK_BYTES: byte budget for the hint list sent as the 200's `Link` header. A route's
// static-import closure can run to dozens of chunks, and proxies/CDNs reject or drop oversized response
// headers. Entries are kept in priority order (route scripts, static links, app links, static deps,
// learned deferred). An entry that doesn't fit is skipped and later, smaller ones may still fit, so a
// large high-priority entry can be left out while lower-priority ones go in (more hints in the same
// bytes). Default 4096; negative means no budget.
const EARLY_HINTS_MAX_LINK_BYTES = readNumber(process.env.EARLY_HINTS_MAX_LINK_BYTES, 4096)
const fitLinkBudget = (links: string[]) => {
    if (EARLY_HINTS_MAX_LINK_BYTES < 0) return links
    const kept: string[] = []
    let bytes = 0
    for (const link of links) {
        // Header bytes, not UTF-16 code units: a non-ASCII URL or attribute is longer on the wire.
        const size = Buffer.byteLength(link, "utf8") + (kept.length ? 2 : 0)
        if (bytes + size > EARLY_HINTS_MAX_LINK_BYTES) continue
        kept.push(link)
        bytes += size
    }
    return kept
}

const CSP_NONCE_ENABLE = isCspNonceEnabled()

const traceHook = (fn: any, spanName: string) =>
    typeof fn === "function" ? withSyncObservability(SSR_SERVICE, fn, spanName) : fn

const onRouteMatch = traceHook(_onRouteMatch, "onRouteMatch")
const onFetcherSuccess = traceHook(_onFetcherSuccess, "onFetcherSuccess")
const onFetcherError = traceHook(_onFetcherError, "onFetcherError")
const onAppServerSideSuccess = traceHook(_onAppServerSideSuccess, "onAppServerSideSuccess")
const onAppServerSideError = traceHook(_onAppServerSideError, "onAppServerSideError")
const onRenderError = traceHook(_onRenderError, "onRenderError")
const onRequestError = traceHook(_onRequestError, "onRequestError")

// ── Asset collection ───────────────────────────────────────────────────
const _collectAssets = (req: any, allMatches: any) => {
    const chunkExtractor = new ChunkExtractor({
        manifest: getManifest() || {},
        assetManifest: getAssetManifest() || {},
        includeStaticImports: PRELOAD_STATIC_IMPORTS_ENABLE,
    })

    // Add route-matched CSS/JS to critical bucket (loaded in <head>)
    chunkExtractor.preloadRouteCss(allMatches)

    return chunkExtractor
}

const collectAssets = withSyncObservability(SSR_SERVICE, _collectAssets, "collectAssets")

// ── Early Hints ────────────────────────────────────────────────────────
// Critical JS depends only on the matched route and the build manifests, so it is computed once per
// leaf route and reused.
const criticalHintCache = new Map<any, { js: string[]; rootLinks: string[]; depLinks: string[] }>()
const getCriticalHintLinks = (allMatches: any) => {
    const key = allMatches[allMatches.length - 1]?.route ?? null
    let hint = criticalHintCache.get(key)
    if (!hint) {
        const extractor = new ChunkExtractor({
            manifest: getManifest() || {},
            assetManifest: getAssetManifest() || {},
            registerGlobal: false,
            // the Link header carries the static-import closure whatever PRELOAD_STATIC_IMPORTS_ENABLE says
            includeStaticImports: true,
        })
        extractor.preloadRouteCss(allMatches)
        const { js, scripts } = extractor.getCriticalAssets()
        const roots = new Set(scripts)
        hint = {
            js,
            rootLinks: generateLinkHeader(scripts, "high"),
            depLinks: generateLinkHeader(
                js.filter((url: string) => !roots.has(url)),
                "high"
            ),
        }
        criticalHintCache.set(key, hint)
    }
    return hint
}

const getEarlyHintLinks = async (req: any, res: any, allMatches: any) => {
    const critical = getCriticalHintLinks(allMatches)
    const deferredJs = getDeferredPreloadScriptUrls(getDeferredRouteKey(req, allMatches), critical.js)
    // safeCall is async (it awaits the hook to catch rejections), so its result must be awaited; the
    // hook itself may be sync or async.
    const appLinks = await safeCall(_getEarlyHintLinks, { req, res, matches: allMatches })
    return fitLinkBudget([
        ...new Set([
            ...critical.rootLinks,
            ...staticHintLinks,
            ...generateCustomLinkHeader(Array.isArray(appLinks) ? appLinks : []),
            ...critical.depLinks,
            ...generateLinkHeader(capDeferredHints(deferredJs), "low"),
        ]),
    ])
}

// ── JSX tree ───────────────────────────────────────────────────────────
// Three type-only escape hatches in the tree below. They are declared here as
// plain aliases rather than inline @ts-expect-error comments, whose placement
// inside JSX is unreliable. The aliases are erased at compile time and change
// nothing at runtime.
//
//   - SsrRequestProvider / Provider are still .jsx, so TypeScript infers their
//     props from the implementation and does not model implicit JSX children.
//     Both aliases can go away once those modules are converted.
//   - `context` is a react-router v5 prop that v7's StaticRouter no longer
//     accepts or reads. It is kept because this conversion must not change
//     runtime behaviour; removing it is a separate change.
const SsrRequestProviderAny = SsrRequestProvider as any
const ProviderAny = Provider as any
const StaticRouterAny = StaticRouter as any

const getComponent = (store: any, context: any, req: any, fetcherData: any, isBot: any) => (
    <div id="app">
        <SsrRequestProviderAny value={{ isBot }}>
            <ProviderAny store={store}>
                <StaticRouterAny context={context} location={req.originalUrl}>
                    <ServerRouter store={store} intialData={fetcherData} />
                </StaticRouterAny>
            </ProviderAny>
        </SsrRequestProviderAny>
    </div>
)

// ── Render and stream ──────────────────────────────────────────────────
const _renderMarkUp = async (
    errorCode: any,
    req: any,
    res: any,
    metaTags: any,
    fetcherData: any,
    store: any,
    allMatches: any,
    context: any,
    chunkExtractor: any,
    nonce?: string
) => {
    const deviceDetails = getUserAgentDetails(req.headers["user-agent"] || "")
    // Match mweb's wider definition: synthetic monitors (StatusCake) and AI crawlers
    // also need the bot code path — no JS, and split(... ssr: false ...) widgets that
    // previously read state.shellReducer.isBot now read this via SsrRequestContext.
    const isBot = !!(deviceDetails.googleBot || deviceDetails.aiBot || deviceDetails.statusCakeBot)
    const safeArea = parseSafeAreaFromHeaders(req) || { ...DEFAULT_SAFE_AREA_INSETS }
    const previousSafeArea = globalThis.__SAFE_AREA_INITIAL__
    globalThis.__SAFE_AREA_INITIAL__ = safeArea

    const cleanupSafeArea = () => {
        if (previousSafeArea === undefined) {
            delete globalThis.__SAFE_AREA_INITIAL__
        } else {
            globalThis.__SAFE_AREA_INITIAL__ = previousSafeArea
        }
    }

    // Critical assets → <head>
    const criticalAssets = chunkExtractor
        ? chunkExtractor.getCriticalAssets()
        : { js: [], scripts: [], css: [] }

    // Inline critical CSS from disk (small thanks to natural code-splitting)
    const buildDir = path.join(process.env.src_path!, process.env.BUILD_OUTPUT_PATH || "build")
    const inlineCss = readCssFromDisk(criticalAssets.css, buildDir)

    const deferredRouteKey = getDeferredRouteKey(req, allMatches)
    const deferredRouteInlineCss = readCssFromDisk(
        getCachedDeferredCssPathsForRoute(deferredRouteKey),
        buildDir
    )

    const integrityManifest = getIntegrityManifest()
    const jsScripts = generateScriptElements(criticalAssets.scripts, nonce, integrityManifest)
    const criticalPreloadLinks = generateModulePreloadLinkElements(
        criticalAssets.js,
        "critical-js",
        nonce,
        integrityManifest
    )
    const deferredPreloadUrls = getDeferredPreloadScriptUrls(deferredRouteKey, criticalAssets.js)
    const deferredPreloadLinks = generateModulePreloadLinkElements(
        deferredPreloadUrls,
        "deferred-js",
        nonce,
        integrityManifest
    )

    // Build Head props
    const shellStart = renderStart({
        inlineCss,
        deferredRouteInlineCss,
        jsScripts,
        criticalPreloadLinks,
        deferredPreloadLinks,
        metaTags,
        isBot,
        fetcherData,
    })

    const state = store.getState()
    const jsx = getComponent(store, context, req, fetcherData, isBot)
    const shellEnd = renderEnd(state, res, jsx, errorCode, fetcherData)

    // The response status also reaches the document as `statusCode`, which Body
    // exposes as window.__STATUS_CODE__. `errorCode` stays for custom documents.
    const status = errorCode || (allMatches.length && allMatches[0]?.route?.path === "*" ? 404 : 200)
    const finalProps: any = { ...shellStart, ...shellEnd, jsx, req, res, safeArea, statusCode: status, nonce }

    const CompleteDocument = () => {
        // CustomDocument is an OPTIONAL export (server/document.js) — its
        // absence is valid, so PREFLIGHT-020 (missing) is not surfaced. If it
        // IS exported but isn't callable, flag it (PREFLIGHT-021) and fall
        // back to the built-in document rather than crashing the render.
        if (CustomDocument) {
            const customDocErr = validateCustomDocument(CustomDocument)
            if (customDocErr) handleError(customDocErr)
            else return CustomDocument(finalProps)
        }
        return (
            <html lang={finalProps.lang}>
                <Head
                    isBot={finalProps.isBot}
                    inlineCss={finalProps.inlineCss}
                    deferredRouteInlineCss={finalProps.deferredRouteInlineCss}
                    jsScripts={finalProps.jsScripts}
                    criticalPreloadLinks={finalProps.criticalPreloadLinks}
                    deferredPreloadLinks={finalProps.deferredPreloadLinks}
                    fetcherData={finalProps.fetcherData}
                    metaTags={finalProps.metaTags}
                    publicAssetPath={finalProps.publicAssetPath}
                    nonce={finalProps.nonce}
                />
                <Body
                    initialState={finalProps.initialState}
                    jsx={finalProps.jsx}
                    statusCode={finalProps.statusCode}
                    fetcherData={finalProps.fetcherData}
                    safeArea={finalProps.safeArea}
                    nonce={finalProps.nonce}
                />
            </html>
        )
    }

    try {
        res.set({ "content-type": "text/html; charset=utf-8" })
        res.status(status)
        if (res.locals?.earlyHintLinks) {
            // The header is only a hint, so a value Node rejects (ERR_INVALID_CHAR) must not fail the page.
            try {
                res.append("link", res.locals.earlyHintLinks.join(", "))
            } catch (error: any) {
                console.warn(`[catalyst] Early Hints: Link header skipped: ${error?.message || error}`)
            }
        }

        return new Promise<void>((resolve, reject) => {
            // Single completion path: React's pipe() auto-ends `tail`, and
            // `flush()` appends the deferred asset tags before that end
            // signal propagates to `res` via the plain pipe below. This
            // avoids the onShellReady/onAllReady race where React's own
            // stream-end and a manual res.end() compete to close `res`
            // (see issue #320).
            const tail = new Transform({
                transform(chunk: any, _enc: any, cb: any) {
                    cb(null, chunk)
                },
                flush(cb: any) {
                    // Deferred assets — injected after body (non-blocking)
                    const deferredAssets = chunkExtractor
                        ? chunkExtractor.getDeferredAssets()
                        : { js: [], scripts: [], css: [] }

                    const nonceAttr = nonce ? ` nonce="${nonce}"` : ""

                    // Tell client which components were SSR'd so split() can
                    // eagerly import them (prevents Suspense fallback flash)
                    this.push(
                        `<script${nonceAttr}>window.__CATALYST_IS_BOT__=${isBot ? "true" : "false"};</script>`
                    )
                    if (chunkExtractor) {
                        const renderedKeys = chunkExtractor.getRenderedComponentKeys()
                        this.push(
                            // nosemgrep: javascript.lang.security.audit.unknown-value-with-script-tag.unknown-value-with-script-tag - renderedKeys are internal bundler component-module keys tracked by ChunkExtractor, never request/user input, and are JSON.stringify-escaped before embedding.
                            `<script${nonceAttr}>window.__SSR_RENDERED_COMPONENTS__=new Set(${JSON.stringify(renderedKeys)})</script>`
                        )
                    }

                    const { newCssPaths } = registerDeferredAssetsForRoute(
                        deferredRouteKey,
                        deferredAssets,
                        isBot
                    )
                    if (newCssPaths.length) {
                        this.push(`<style>${readCssFromDisk(newCssPaths, buildDir)}</style>`)
                    }
                    if (!isBot) {
                        this.push(generateScriptStrings(deferredAssets.scripts, nonce, integrityManifest))
                    }

                    cb()
                },
            })
            // destroy(error) below emits "error" on this stream. Unhandled, that
            // became an uncaughtException per render on top of the report
            // already printed; the failure is handled through reject().
            tail.on("error", () => {})
            tail.pipe(res)

            const { pipe } = renderToPipeableStream(<CompleteDocument />, {
                // Nonces React's own streamed inline scripts (Suspense boundary swaps)
                nonce,
                onShellReady() {
                    res.setHeader("content-type", "text/html")
                    pipe(tail)
                },

                onAllReady() {
                    cleanupSafeArea()
                    resolve()
                },

                onError(error: any) {
                    logSSRError("RENDER", error, req)
                    safeCall(onRenderError, { req, res, store, error })
                    cleanupSafeArea()
                    tail.destroy(error)
                    reject(markRenderFailure(error))
                },
            })
        })
    } catch (error: any) {
        cleanupSafeArea()
        logSSRError("RENDER", error, req)
        safeCall(onRenderError, { req, res, store, error })
        return Promise.reject(markRenderFailure(error))
    }
}

const tracedRenderMarkUp = withObservability(SSR_SERVICE, _renderMarkUp, "renderMarkUp")
const tracedAppServerSideFunction = withObservability(
    SSR_SERVICE,
    (args: any) => App.serverSideFunction(args),
    "App.serverSideFunction"
)
const tracedServerDataFetcher = withObservability(SSR_SERVICE, serverDataFetcher, "serverDataFetcher")
// Waits for the promises passed to runInParallel. Its own span keeps their time and any rejection
// in the trace, which serverSideFunction's span covered when it awaited them itself.
const tracedParallelWork = withObservability(
    SSR_SERVICE,
    async (work: Promise<{ error: any } | null>[]) => {
        const failed = (await Promise.all(work)).find(Boolean)
        if (failed) throw failed.error
    },
    "App.serverSideFunction.runInParallel"
)
const tracedGetMetaData = withSyncObservability(SSR_SERVICE, getMetaData, "getMetaData")

// ── Express middleware ──────────────────────────────────────────────────
/**
 * SSR request handler. Execution pipeline per request:
 *   1. Match route → collect assets
 *   2. App.serverSideFunction (app-level server hook)
 *   3. serverDataFetcher (route-level data fetching), alongside anything
 *      serverSideFunction passed to runInParallel()
 *   4. renderMarkUp → renderToPipeableStream (stream to client)
 *
 * res.headersSent is checked after each async step: if a user hook
 * (onRouteMatch, onFetcherSuccess, etc.) has already sent a response
 * (e.g. a redirect), we bail out early without attempting another render.
 */
async function _handler(req: any, res: any) {
    try {
        let context: any = {}
        let fetcherData: any = {}
        // A missing / non-function configureStore is not recoverable per
        // request: every downstream step (serverSideFunction, data fetchers,
        // render) assumes a real store. Log the coded error and fail the
        // request with a 500 rather than rendering with `store = null`, which
        // surfaces as a confusing render-time crash further down.
        const configureStoreErr = validateConfigureStore(createStore)
        if (configureStoreErr) {
            handleError(configureStoreErr)
            if (!res.headersSent) res.status(500).send("Internal Server Error")
            return
        }
        const store = await createStore({}, req, res)

        // res.locals.cspNonce is set before the app's middlewares run (see
        // cspNonceMiddleware) and may be replaced by the app's own nonce. Use it
        // so the header and the script tags match; a missing or invalid value
        // is replaced with a generated one.
        const nonce = CSP_NONCE_ENABLE
            ? isValidNonce(res.locals.cspNonce)
                ? res.locals.cspNonce
                : generateNonce()
            : undefined
        if (nonce) res.locals.cspNonce = nonce

        const cachedRoutes = getCachedRoutes()
        const allMatches = cachedRoutes ? NestedMatchRoutes(cachedRoutes, req.originalUrl) || [] : []
        let allTags: any = []

        safeCall(onRouteMatch, { req, res, matches: allMatches, store })

        if (res.headersSent) return

        if (CLOUDFLARE_EARLY_HINTS_ENABLE) {
            const earlyHintLinks = await getEarlyHintLinks(req, res, allMatches)
            if (earlyHintLinks.length && res.locals) res.locals.earlyHintLinks = earlyHintLinks
            // A hook that redirected or responded skips the rest of the request, like onRouteMatch.
            if (res.headersSent) return
        }

        const parallelWork: Promise<{ error: any } | null>[] = []

        // Handle each promise immediately so a rejection is never unhandled. A reason that isn't an
        // object (null, undefined, a string) becomes an Error, since the tracing wrapper and the catch
        // below read its properties.
        const runInParallel = (...promises: unknown[]) => {
            for (const promise of promises) {
                parallelWork.push(
                    Promise.resolve(promise).then(
                        () => null,
                        (error) => ({ error: asError(error) })
                    )
                )
            }
        }

        // Every exit below waits through this, so each request records its parallel work on one span.
        // No span when nothing was registered, so apps that never call runInParallel trace as before.
        let parallelDone: Promise<{ error: any } | null> | null = null
        const waitForParallelWork = () => {
            if (!parallelWork.length) return null
            if (!parallelDone) {
                parallelDone = tracedParallelWork(parallelWork).then(
                    () => null,
                    (error: any) => ({ error })
                )
            }
            return parallelDone
        }

        try {
            await tracedAppServerSideFunction({ store, req, res, runInParallel })
            safeCall(onAppServerSideSuccess, { req, res, store })

            if (res.headersSent) {
                // The response is already out, but registered work still finishes before the handler returns.
                if (parallelWork.length) await waitForParallelWork()
                return
            }

            // Page fetchers can now run while parallel work is still running.
            const fetcherResult = tracedServerDataFetcher(
                { routes: cachedRoutes, req, res, url: req.originalUrl },
                { store }
            )
            const parallelResult = waitForParallelWork()

            // Both finish before any fetcher hook runs or store state is serialized.
            // A fetcher rejection is ignored here and rethrown by the await below.
            await fetcherResult.catch(() => {})
            const failed = await parallelResult

            // A response a fetcher already sent (e.g. a redirect) wins over a parallel failure.
            // Otherwise it takes the same catch below as a rejected serverSideFunction.
            if (failed && !res.headersSent) throw failed.error

            try {
                fetcherData = await fetcherResult

                if (res.headersSent) return

                const err = fetcherData?.[req.originalUrl]?.error
                allTags = tracedGetMetaData(allMatches, fetcherData)
                const chunkExtractor = collectAssets(req, allMatches)

                if (err) {
                    safeCall(onFetcherError, { req, res, store, error: err })

                    if (res.headersSent) return

                    const statusCode = err.status_code || 404
                    await tracedRenderMarkUp(
                        statusCode,
                        req,
                        res,
                        allTags,
                        fetcherData,
                        store,
                        allMatches,
                        context,
                        chunkExtractor,
                        nonce
                    )
                } else {
                    safeCall(onFetcherSuccess, { req, res, store })

                    if (res.headersSent) return

                    await tracedRenderMarkUp(
                        null,
                        req,
                        res,
                        allTags,
                        fetcherData,
                        store,
                        allMatches,
                        context,
                        chunkExtractor,
                        nonce
                    )
                }
            } catch (error: any) {
                if (isRenderFailure(error)) throw error
                logSSRError("FETCHER", error, req)
                safeCall(onFetcherError, { req, res, store, error })

                if (res.headersSent) return

                const chunkExtractor = collectAssets(req, allMatches)
                await tracedRenderMarkUp(
                    404,
                    req,
                    res,
                    allTags,
                    fetcherData,
                    store,
                    allMatches,
                    context,
                    chunkExtractor,
                    nonce
                )
            }
        } catch (error: any) {
            if (isRenderFailure(error)) throw error
            logSSRError("SERVER_SIDE_FUNCTION", error, req)
            // serverSideFunction can throw with parallel work still running. A parallel failure is
            // only traced here; the hook below still gets the error this catch received.
            if (parallelWork.length) await waitForParallelWork()
            safeCall(onAppServerSideError, { req, res, store, error })

            if (res.headersSent) return

            const chunkExtractor = collectAssets(req, allMatches)
            await tracedRenderMarkUp(
                error.status_code,
                req,
                res,
                allTags,
                fetcherData,
                store,
                allMatches,
                context,
                chunkExtractor,
                nonce
            )
        }
    } catch (error: any) {
        logSSRError("REQUEST_HANDLING", error, req)
        safeCall(onRequestError, { req, res, error })
        sendFailure(res, error)
    }
}

const handler = withObservability(SSR_SERVICE, _handler, "handler")

export default handler
