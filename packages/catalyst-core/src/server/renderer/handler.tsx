/* global globalThis */
import React from "react"
import { renderStart, renderEnd } from "./render.js"
import { Provider } from "react-redux"
import { Body } from "./document/Body.jsx"
import { Head } from "./document/Head.jsx"

import { StaticRouter } from "react-router"
import ServerRouter from "../../router/ServerRouter.js"
import { fastMatchRoutesWithPath } from "../../router/fastMatchRoutes.js"
// Namespace import: resumeToPipeableStream only exists from React 19.2.
import * as ReactDOMServer from "react-dom/server"
import { prerenderToNodeStream } from "react-dom/static"
import { isBotUserAgent } from "../utils/userAgentUtil.js"
import { generateNonce, isCspNonceEnabled, isValidNonce } from "../utils/cspNonce.js"
import { generateRouteKey, serverDataFetcher } from "../../web-router/components/RouterDataProvider.jsx"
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
    getDeferredRouteVersion,
    getCachedDeferredCssPathsForRoute,
    registerDeferredAssetsForRoute,
    getDeferredPreloadScriptUrls,
    generateModulePreloadLinkElements,
    generateModulePreloadLinkStrings,
    generateLinkHeader,
    generateCustomLinkHeader,
} from "./extract.js"
import {
    DEFAULT_SAFE_AREA_JSON,
    inspectFastDocument,
    inspectFastDocumentElement,
    getOrBuildHeadShell,
    renderTitleTags,
    renderExtraChildren,
    sendHeadAndTail,
    sendFastHtml,
    precompressStaticBuffer,
    sendStaticCachedPage,
} from "./fastHtml.js"
import {
    isPPREnabled,
    PPR_PRERENDER_SETTLE_MS,
    PPR_RESUME_TIMEOUT_MS,
    PPR_PROGRESSIVE_CHUNK_SIZE,
    ShellCache,
    shellCache,
    STATIC_PAGE_CACHE_MAX,
    STATIC_PAGE_CACHE_MAX_BYTES,
    STATIC_PAGE_CACHE_TTL_MS,
    cssSignature,
    createNoncePlaceholder,
    applyNonce,
    prepareReactScripts,
    serializeForScript,
    guardLateResponseCalls,
    isPreloadLearningEnabled,
    extractPriorityImagePreloads,
    PreloadLearner,
    findHeadPreloadOffset,
    insertAt,
} from "./ppr.js"
import path from "path"
import { Transform } from "node:stream"

import CustomDocument from "@catalyst/template/server/document"

import App from "@catalyst/template/src/js/containers/App/index"
import { getRoutes } from "@catalyst/template/src/js/routes/utils"
import createStore from "@catalyst/template/src/js/store/index.js"
import { SsrRequestProvider } from "../../web-router/components/SsrRequestContext.jsx"
import { PPRRenderProvider, PPRRouteBoundary } from "../../web-router/components/PPR.jsx"
import {
    PPRDataProvider,
    createLazyPPRRequestCache,
    getRequestCachedData,
    getRouteDataKey,
} from "../../web-router/components/DataFetcher.jsx"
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
    const headers = req.headers
    if (!headers) {
        // Let malformed requests without headers throw inside _handler's REQUEST_HANDLING stage
        req.get("X-Safe-Area-Top")
        return null
    }
    const readEdge = (lower: string) => {
        const raw = headers[lower]
        if (raw === undefined) return null
        const value = Number(raw)
        return Number.isFinite(value) && value >= 0 ? value : null
    }

    const top = readEdge("x-safe-area-top")
    const right = readEdge("x-safe-area-right")
    const bottom = readEdge("x-safe-area-bottom")
    const left = readEdge("x-safe-area-left")

    if (top === null && right === null && bottom === null && left === null) return null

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
const configureStoreErrAtLoad = validateConfigureStore(createStore)
const customDocErrAtLoad = CustomDocument ? validateCustomDocument(CustomDocument) : null

// Routes that repeatedly suspend during renderToString fall back to streaming.
// Use a retry threshold instead of a permanent 1-strike ban so routes whose cold
// split() widgets resolve on Request #1 recover onto the sync fast path on Request #2+.
const MAX_SYNC_SUSPENSE_FALLBACKS = 3
const streamingRouteFailures = new Map<any, number>()
let customDocFastMode: "unknown" | "fast-a" | "fast-b" = CustomDocument ? "unknown" : "fast-a"
const BUILD_DIR_CACHED = path.join(process.env.src_path || "", process.env.BUILD_OUTPUT_PATH || "build")
const PUBLIC_ASSET_PATH_CACHED = `${process.env.PUBLIC_STATIC_ASSET_URL || ""}${process.env.PUBLIC_STATIC_ASSET_PATH || ""}`
const getBuildDir = () =>
    process.env.NODE_ENV === "production"
        ? BUILD_DIR_CACHED
        : path.join(process.env.src_path!, process.env.BUILD_OUTPUT_PATH || "build")
const getPublicAssetPath = () =>
    process.env.NODE_ENV === "production"
        ? PUBLIC_ASSET_PATH_CACHED
        : `${process.env.PUBLIC_STATIC_ASSET_URL}${process.env.PUBLIC_STATIC_ASSET_PATH}`

// Safe hook invocation helper that skips allocating Promises when a hook is unset.
const callHookIfFn = (fn: any, arg: any) => {
    if (typeof fn === "function") return safeCall(fn, arg)
}

const EMPTY_STRINGS: string[] = []

// Avoid Express's slow res.set() normalization on real ServerResponse instances while
// keeping unit-test spies that assign an own `res.set` mock working identically.
const setHtmlContentType = (res: any) => {
    if (Object.prototype.hasOwnProperty.call(res, "set") && typeof res.set === "function") {
        res.set({ "content-type": "text/html; charset=utf-8" })
    } else if (typeof res.setHeader === "function") {
        res.setHeader("content-type", "text/html; charset=utf-8")
    }
}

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
    _getEarlyHintLinks: any,
    getPPRShellKey: any,
    getPPRPreloadKey: any,
    beforePPRFlush: any
try {
    const hooks = await import("@catalyst/template/server/index.js")
    _onRouteMatch = hooks.onRouteMatch
    _onFetcherSuccess = hooks.onFetcherSuccess
    _onFetcherError = hooks.onFetcherError
    _onAppServerSideSuccess = hooks.onAppServerSideSuccess
    _onAppServerSideError = hooks.onAppServerSideError
    _onRenderError = hooks.onRenderError
    _onRequestError = hooks.onRequestError
    // ({ req, res, matches }) => EarlyHintLink[]: per-route hint entries. The CDN replays them to every
    // visitor of the URL, so nothing user-specific.
    _getEarlyHintLinks = (hooks as any).getEarlyHintLinks
    const pprHooks: any = hooks
    // ({ req, res, store, matches }) => string | null: every request property the shell markup
    // depends on (language, platform). null/false serves the request on the classic path.
    getPPRShellKey = pprHooks.getPPRShellKey
    // ({ req, res, store }) => string: request properties that change image URLs but not the shell
    // (e.g. device pixel ratio), for learned LCP preloads.
    getPPRPreloadKey = pprHooks.getPPRPreloadKey
    // ({ req, res, store }) => void: last point to set headers and cookies before the shell is written.
    beforePPRFlush = pprHooks.beforePPRFlush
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
// CLOUDFLARE_EARLY_HINTS_ENABLE: send the hints as a `Link` header for the CDN to replay as a 103.
const CLOUDFLARE_EARLY_HINTS_ENABLE = (process.env.CLOUDFLARE_EARLY_HINTS_ENABLE as any) === true

// PRELOAD_STATIC_IMPORTS_ENABLE: also modulepreload the route chunks' static imports. Off by default:
// on a slow link, many extra preloads can delay the LCP image.
const PRELOAD_STATIC_IMPORTS_ENABLE = (process.env.PRELOAD_STATIC_IMPORTS_ENABLE as any) === true

// EARLY_HINTS_LINKS: JSON array of { url, rel: "preconnect"|"preload", as?, type?, crossorigin?,
// fetchPriority? } sent on every route.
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

// EARLY_HINTS_MAX_DEFERRED_LINKS: learned split() chunks hinted at low priority. Default 10, negative = no cap.
const EARLY_HINTS_MAX_DEFERRED_LINKS = readNumber(process.env.EARLY_HINTS_MAX_DEFERRED_LINKS, 10)
const capDeferredHints = (urls: string[]) =>
    EARLY_HINTS_MAX_DEFERRED_LINKS < 0 ? urls : urls.slice(0, EARLY_HINTS_MAX_DEFERRED_LINKS)

// EARLY_HINTS_MAX_LINK_BYTES: byte budget for the `Link` header (CDNs drop oversized headers). Entries
// are taken in priority order, skipping any that doesn't fit. Default 4096, negative = no budget.
const EARLY_HINTS_MAX_LINK_BYTES = readNumber(process.env.EARLY_HINTS_MAX_LINK_BYTES, 4096)
const fitLinkBudget = (links: string[]) => {
    if (EARLY_HINTS_MAX_LINK_BYTES < 0) return links
    const kept: string[] = []
    let bytes = 0
    for (const link of links) {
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

const getLogger = (): any => (globalThis as any).logger || console

const { renderToPipeableStream } = ReactDOMServer
const resumeToPipeableStream: any = (ReactDOMServer as any).resumeToPipeableStream

// PPR needs React >= 19.2. On an older React, PPR routes use the classic path and this logs why once.
let pprUnsupportedLogged = false
const isPPRAvailable = () => {
    if (!isPPREnabled()) return false
    if (typeof resumeToPipeableStream === "function") return true
    if (!pprUnsupportedLogged) {
        pprUnsupportedLogged = true
        getLogger().error?.(
            `[PPR] PPR_ENABLE is on but react-dom ${(ReactDOMServer as any).version || "(unknown)"} has no resumeToPipeableStream; PPR needs React 19.2 or newer. PPR routes are rendered with the classic path.`
        )
    }
    return false
}

// The leaf-matched route's component (matches are root-first). Its renderMode ("ppr" | "static")
// picks the render path; unset is the classic streaming path.
const getRouteComponent = (allMatches: any) => {
    const route = allMatches[allMatches.length - 1]?.route
    return route?.Component || route?.component
}
const getRenderMode = (allMatches: any) => getRouteComponent(allMatches)?.renderMode

const isBotRequest = (req: any) => isBotUserAgent(req.headers?.["user-agent"] || "")

// Never throws (Express accepts paths like `//[x`). The path is appended to a fixed origin, not
// resolved against it, so `//host/x` keeps its own key.
const parseRequestUrl = (req: any): URL | null => {
    const raw = String(req.originalUrl ?? req.url ?? "/")
    try {
        return new URL(raw.startsWith("/") ? `http://localhost${raw}` : raw, "http://localhost")
    } catch {
        return null
    }
}
const getPathname = (req: any): string => {
    const raw = req.originalUrl ?? req.url ?? "/"
    if (typeof raw === "string" && raw.charCodeAt(0) === 47 && raw.charCodeAt(1) !== 47) {
        const q = raw.indexOf("?")
        const h = raw.indexOf("#")
        if (q === -1 && h === -1) return raw
        const end = q === -1 ? h : h === -1 ? q : q < h ? q : h
        return end === 0 ? "/" : raw.slice(0, end)
    }
    return parseRequestUrl(req)?.pathname ?? (req.path || "/")
}
// Static pages: route fetchers read req.query, so the (sorted) query is part of the key.
const getStaticCacheKey = (req: any) => {
    const raw = req.originalUrl ?? req.url ?? "/"
    if (
        typeof raw === "string" &&
        raw.charCodeAt(0) === 47 &&
        raw.charCodeAt(1) !== 47 &&
        !raw.includes("?") &&
        !raw.includes("#")
    ) {
        return raw
    }
    const url = parseRequestUrl(req)
    if (!url) return getPathname(req)
    url.searchParams.delete("__refresh_static_cache") // dev bypass refreshes the plain entry
    return getRouteDataKey(url)
}
// usePPRRouteData results: same key as the client's (path + sorted query, see DataFetcher.tsx).
const getRequestRouteDataKey = (req: any) => {
    const raw = req.originalUrl ?? req.url ?? "/"
    if (
        typeof raw === "string" &&
        raw.charCodeAt(0) === 47 &&
        raw.charCodeAt(1) !== 47 &&
        !raw.includes("?") &&
        !raw.includes("#")
    ) {
        return raw
    }
    const url = parseRequestUrl(req)
    return url ? getRouteDataKey(url) : getPathname(req)
}

// Resolves split()/loadable route modules, which copies their statics (setMetaData) onto the route
// component. A failed load is left for serverDataFetcher to report.
const loadRouteComponents = (allMatches: any[]) =>
    Promise.allSettled(
        (allMatches || [])
            .map((match: any) => match?.route?.component)
            .filter((component: any) => typeof component?.load === "function")
            .map((component: any) => component.load())
    )

const routeStatus = (allMatches: any) => (allMatches.length && allMatches[0]?.route?.path === "*" ? 404 : 200)

function collectStream(stream: any): Promise<Buffer> {
    return new Promise((resolve, reject) => {
        const chunks: Buffer[] = []
        stream.on("data", (chunk: any) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)))
        stream.on("end", () => resolve(Buffer.concat(chunks)))
        stream.on("error", reject)
    })
}

// ── Asset collection ───────────────────────────────────────────────────
const _collectAssets = (_req: any, allMatches: any) =>
    ChunkExtractor.fromRoute(
        getManifest() || {},
        getAssetManifest() || {},
        allMatches,
        PRELOAD_STATIC_IMPORTS_ENABLE,
        true
    )

const collectAssets = withSyncObservability(SSR_SERVICE, _collectAssets, "collectAssets")

// ── Early Hints ────────────────────────────────────────────────────────
// Critical JS depends only on the route and the manifests: computed once per leaf route.
const criticalHintCache = new Map<any, { js: string[]; rootLinks: string[]; depLinks: string[] }>()
const getCriticalHintLinks = (allMatches: any) => {
    const key = allMatches[allMatches.length - 1]?.route ?? null
    let hint = criticalHintCache.get(key)
    if (!hint) {
        const extractor = new ChunkExtractor({
            manifest: getManifest() || {},
            assetManifest: getAssetManifest() || {},
            registerGlobal: false,
            includeStaticImports: true,
        })
        extractor.preloadRouteCss(allMatches)
        const { js, scripts } = extractor.getCriticalAssets()
        const roots = new Set(scripts)
        const integrityManifest = getIntegrityManifest()
        hint = {
            js,
            rootLinks: generateLinkHeader(scripts, "high", integrityManifest),
            depLinks: generateLinkHeader(
                js.filter((url: string) => !roots.has(url)),
                "high",
                integrityManifest
            ),
        }
        criticalHintCache.set(key, hint)
    }
    return hint
}

const getEarlyHintLinks = async (req: any, res: any, allMatches: any) => {
    const critical = getCriticalHintLinks(allMatches)
    const deferredJs = getDeferredPreloadScriptUrls(getDeferredRouteKey(req, allMatches), critical.js)
    const appLinks = await safeCall(_getEarlyHintLinks, { req, res, matches: allMatches })
    return fitLinkBudget([
        ...new Set([
            ...critical.rootLinks,
            ...staticHintLinks,
            ...generateCustomLinkHeader(Array.isArray(appLinks) ? appLinks : []),
            ...critical.depLinks,
            ...generateLinkHeader(capDeferredHints(deferredJs), "low", getIntegrityManifest()),
        ]),
    ])
}

// Adds the Link header when the response starts, whichever render path writes it (streaming, or
// a cached or prerendered page written with res.end), and only on a 2xx: a redirect or an error page
// has no use for the page's hints, and a CDN would replay them for the URL.
const setEarlyHintLinkHeader = (res: any, links: string[]) => {
    const append = () => {
        // only a hint: a value Node rejects must not fail the page
        try {
            res.append("link", links.join(", "))
        } catch (error: any) {
            console.warn(`[catalyst] Early Hints: Link header skipped: ${error?.message || error}`)
        }
    }
    const writeHead = res.writeHead
    if (typeof writeHead !== "function") {
        append()
        return
    }
    let done = false
    res.writeHead = function (this: any, ...args: any[]) {
        if (!done) {
            done = true
            const status = typeof args[0] === "number" ? args[0] : res.statusCode
            if (status >= 200 && status < 300 && !res.headersSent) append()
        }
        return writeHead.apply(this, args)
    }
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

// requestCache: per-request store for usePPRRouteData, so a PPR route served classic (bots,
// PPR_ENABLE off) doesn't refetch on retry and the client gets window.cachedData.
const getComponent = (
    store: any,
    context: any,
    req: any,
    fetcherData: any,
    isBot: any,
    chunkExtractor?: any,
    requestCache?: any,
    ssrMetaTags?: any[],
    matchedRoutes?: any[],
    matchIndexPath?: number[],
    routeDataKey?: string
) => (
    <div id="app">
        <SsrRequestProviderAny
            value={{
                isBot,
                chunkExtractor,
                metaTags: ssrMetaTags,
                matchedRoutes,
                matchIndexPath,
            }}
        >
            <PPRDataProvider
                cacheKey={routeDataKey ?? (() => getRequestRouteDataKey(req))}
                cache={requestCache}
            >
                <ProviderAny store={store}>
                    <StaticRouterAny context={context} location={req.originalUrl}>
                        <ServerRouter store={store} intialData={fetcherData} />
                    </StaticRouterAny>
                </ProviderAny>
            </PPRDataProvider>
        </SsrRequestProviderAny>
    </div>
)

// usePPRRouteData results for window.cachedData, so the client hydrates without refetching.
const routeCacheScript = (requestCache: any, req: any, nonceAttr = "", routeDataKey?: string) => {
    if (!requestCache?.data || requestCache.data.size === 0) return ""
    const cacheKey = routeDataKey ?? getRequestRouteDataKey(req)
    const routeCache = getRequestCachedData(requestCache, cacheKey)
    return routeCache === undefined
        ? ""
        : `<script${nonceAttr}>window.cachedData=${serializeForScript({ [cacheKey]: routeCache })}</script>`
}

// Shared <head>/<body> props for every render path.
const buildShellStart = (
    req: any,
    allMatches: any,
    chunkExtractor: any,
    metaTags: any,
    isBot: boolean,
    fetcherData: any,
    nonce?: string
) => {
    // Critical assets → <head>
    const criticalAssets = chunkExtractor
        ? chunkExtractor.getCriticalAssets()
        : { js: [], scripts: [], css: [] }

    // Inline critical CSS from disk (small thanks to natural code-splitting)
    const buildDir = getBuildDir()
    const inlineCss = readCssFromDisk(criticalAssets.css, buildDir)

    const deferredRouteKey = getDeferredRouteKey(req, allMatches)
    const deferredCssPaths = getCachedDeferredCssPathsForRoute(deferredRouteKey)
    const deferredRouteInlineCss = readCssFromDisk(deferredCssPaths, buildDir)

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

    return {
        deferredRouteKey,
        buildDir,
        deferredCssPaths,
        integrityManifest,
        shellStart: renderStart({
            inlineCss,
            deferredRouteInlineCss,
            jsScripts,
            criticalPreloadLinks,
            deferredPreloadLinks,
            metaTags,
            isBot,
            fetcherData,
        }),
    }
}

const renderDocument = (finalProps: any) => {
    // CustomDocument is an OPTIONAL export (server/document.js) — its
    // absence is valid, so PREFLIGHT-020 (missing) is not surfaced. If it
    // IS exported but isn't callable, flag it (PREFLIGHT-021) and fall
    // back to the built-in document rather than crashing the render.
    if (CustomDocument) {
        if (customDocErrAtLoad) handleError(customDocErrAtLoad)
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
                pprShell={finalProps.pprShell}
                nonce={finalProps.nonce}
            />
        </html>
    )
}

const buildTrailerHtml = (
    chunkExtractor: any,
    requestCache: any,
    req: any,
    deferredRouteKey: any,
    buildDir: string,
    isBot: boolean,
    nonce: string | undefined,
    integrityManifest: any,
    routeDataKey?: string
) => {
    const deferredAssets = chunkExtractor
        ? chunkExtractor.getDeferredAssets()
        : { js: EMPTY_STRINGS, scripts: EMPTY_STRINGS, css: EMPTY_STRINGS }
    const nonceAttr = nonce ? ` nonce="${nonce}"` : ""
    let out = `<script${nonceAttr}>window.__CATALYST_IS_BOT__=${isBot ? "true" : "false"};</script>`
    if (requestCache?.data && requestCache.data.size > 0) {
        out += routeCacheScript(requestCache, req, nonceAttr, routeDataKey)
    }
    if (chunkExtractor) {
        const renderedKeys = chunkExtractor.getRenderedComponentKeys()
        // nosemgrep: javascript.lang.security.audit.unknown-value-with-script-tag.unknown-value-with-script-tag - renderedKeys are internal bundler component-module keys tracked by ChunkExtractor, never request/user input, and are JSON.stringify-escaped before embedding.
        out += `<script${nonceAttr}>window.__SSR_RENDERED_COMPONENTS__=new Set(${renderedKeys.length ? JSON.stringify(renderedKeys) : "[]"})</script>`
    }
    if (deferredAssets.css.length || (!isBot && deferredAssets.js.length)) {
        const { newCssPaths } = registerDeferredAssetsForRoute(deferredRouteKey, deferredAssets, isBot)
        if (newCssPaths.length) {
            out += `<style>${readCssFromDisk(newCssPaths, buildDir)}</style>`
        }
    }
    if (!isBot && deferredAssets.scripts.length) {
        out += generateScriptStrings(deferredAssets.scripts, nonce, integrityManifest)
    }
    return out
}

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
    nonce?: string,
    matchIndexPath?: number[],
    preParsedSafeArea?: any,
    routeDataKey?: string
) => {
    const isBot = isBotRequest(req)
    const parsedSafeArea =
        preParsedSafeArea !== undefined ? preParsedSafeArea : parseSafeAreaFromHeaders(req)
    const safeArea = parsedSafeArea || DEFAULT_SAFE_AREA_INSETS
    const previousSafeArea = globalThis.__SAFE_AREA_INITIAL__
    globalThis.__SAFE_AREA_INITIAL__ = safeArea

    const cleanupSafeArea = () => {
        if (previousSafeArea === undefined) {
            delete globalThis.__SAFE_AREA_INITIAL__
        } else {
            globalThis.__SAFE_AREA_INITIAL__ = previousSafeArea
        }
    }

    const deferredRouteKey = getDeferredRouteKey(req, allMatches)
    const buildDir = getBuildDir()
    const integrityManifest = getIntegrityManifest()
    const state = store.getState()
    const requestCache = createLazyPPRRequestCache()
    const status = errorCode || routeStatus(allMatches)
    const leafRouteKey = allMatches?.length ? allMatches[allMatches.length - 1]?.route : null
    const useSyncFastPath =
        process.env.NODE_ENV !== "development" &&
        (streamingRouteFailures.get(leafRouteKey) || 0) < MAX_SYNC_SUSPENSE_FALLBACKS &&
        !customDocErrAtLoad

    if (useSyncFastPath) {
        const criticalAssets = chunkExtractor
            ? chunkExtractor.getCriticalAssets()
            : { js: EMPTY_STRINGS, scripts: EMPTY_STRINGS, css: EMPTY_STRINGS }
        const deferredVersion = getDeferredRouteVersion(deferredRouteKey)
        const deferredCssPaths =
            deferredVersion > 0 ? getCachedDeferredCssPathsForRoute(deferredRouteKey) : EMPTY_STRINGS
        const deferredPreloadUrls =
            deferredVersion > 0
                ? getDeferredPreloadScriptUrls(deferredRouteKey, criticalAssets.js)
                : EMPTY_STRINGS
        const publicAssetPath = getPublicAssetPath()

        const jsx = getComponent(
            store,
            context,
            req,
            fetcherData,
            isBot,
            chunkExtractor,
            requestCache,
            metaTags,
            allMatches,
            matchIndexPath,
            routeDataKey
        )

        const sendFastPathA = async (fastDoc: NonNullable<ReturnType<typeof inspectFastDocument>>) => {
            const appHtml = ReactDOMServer.renderToString(jsx)
            // If any Suspense boundary fell back to client rendering, fall back to streaming
            if (appHtml.includes("<!--$!-->")) {
                if (leafRouteKey) {
                    streamingRouteFailures.set(leafRouteKey, (streamingRouteFailures.get(leafRouteKey) || 0) + 1)
                }
                return false
            }
            if (leafRouteKey) streamingRouteFailures.delete(leafRouteKey)
            const headShell = getOrBuildHeadShell({
                routeKey: deferredRouteKey || "__noroute__",
                deferredVersion,
                isBot,
                hasNonce: Boolean(nonce),
                htmlOpenTag: fastDoc.htmlOpenTag,
                publicAssetPath,
                criticalCss: criticalAssets.css,
                deferredCssPaths,
                criticalScripts: criticalAssets.scripts,
                criticalJs: criticalAssets.js,
                deferredPreloadUrls,
                buildDir,
                manifest: getManifest(),
                assetManifest: getAssetManifest(),
                integrityManifest,
            })

            const appIdx = appHtml.indexOf('<div id="app">')
            const hoistedHead = appIdx > 0 ? appHtml.slice(0, appIdx) : ""
            const appBody = appIdx > 0 ? appHtml.slice(appIdx) : appHtml

            const nonceAttr = nonce ? ` nonce="${nonce}"` : ""
            let dynamicTail = ""
            if (nonce && !isBot) {
                dynamicTail += generateModulePreloadLinkStrings(
                    criticalAssets.js,
                    nonce,
                    integrityManifest
                )
                dynamicTail += generateModulePreloadLinkStrings(
                    deferredPreloadUrls,
                    nonce,
                    integrityManifest
                )
            }
            dynamicTail += renderTitleTags(metaTags)
            if (hoistedHead) dynamicTail += hoistedHead
            if (fastDoc.headChildren) dynamicTail += renderExtraChildren(fastDoc.headChildren)
            if (nonce && !isBot) {
                dynamicTail += generateScriptStrings(
                    criticalAssets.scripts,
                    nonce,
                    integrityManifest
                )
            }

            const safeAreaJson =
                safeArea === DEFAULT_SAFE_AREA_INSETS
                    ? DEFAULT_SAFE_AREA_JSON
                    : JSON.stringify(safeArea)
            dynamicTail +=
                `</head><body><script${nonceAttr}>window.__SAFE_AREA_INITIAL__ = ${safeAreaJson}; window.__CATALYST_NATIVE_WEBVIEW__ = ${fastDoc.nativeWebView ? "true" : "false"}</script>` +
                appBody +
                `<script${nonceAttr}>window.__INITIAL_STATE__ = ${serializeForScript(state)};window.__STATUS_CODE__ = ${JSON.stringify(status || null)};window.__ROUTER_INITIAL_DATA__ = ${serializeForScript(fetcherData)}</script>`
            if (fastDoc.bodyChildren) dynamicTail += renderExtraChildren(fastDoc.bodyChildren)
            dynamicTail +=
                "</body></html>" +
                buildTrailerHtml(
                    chunkExtractor,
                    requestCache,
                    req,
                    deferredRouteKey,
                    buildDir,
                    isBot,
                    nonce,
                    integrityManifest,
                    routeDataKey
                )

            setHtmlContentType(res)
            res.status(status)
            cleanupSafeArea()
            await sendHeadAndTail(req, res, headShell.headBuf, dynamicTail)
            return true
        }

        const sendFastPathB = async (docEl: any) => {
            const docHtml = ReactDOMServer.renderToString(docEl)
            if (docHtml.includes("<!--$!-->")) {
                if (leafRouteKey) {
                    streamingRouteFailures.set(leafRouteKey, (streamingRouteFailures.get(leafRouteKey) || 0) + 1)
                }
                return false
            }
            if (leafRouteKey) streamingRouteFailures.delete(leafRouteKey)
            const trailer = buildTrailerHtml(
                chunkExtractor,
                requestCache,
                req,
                deferredRouteKey,
                buildDir,
                isBot,
                nonce,
                integrityManifest,
                routeDataKey
            )
            setHtmlContentType(res)
            res.status(status)
            cleanupSafeArea()
            await sendFastHtml(req, res, `<!DOCTYPE html>${docHtml}${trailer}`)
            return true
        }

        try {
            if (!CustomDocument) {
                const fastDoc = inspectFastDocument(null, {
                    metaTags,
                    isBot,
                    publicAssetPath,
                    fetcherData,
                    initialState: state,
                    jsx,
                    req,
                    res,
                    safeArea,
                    statusCode: status,
                    nonce,
                })
                if (fastDoc && (await sendFastPathA(fastDoc))) return
            } else if (customDocFastMode === "fast-a") {
                const shellProps: any = {
                    inlineCss: readCssFromDisk(criticalAssets.css, buildDir),
                    deferredRouteInlineCss: readCssFromDisk(deferredCssPaths, buildDir),
                    jsScripts: null,
                    criticalPreloadLinks: null,
                    deferredPreloadLinks: null,
                    metaTags,
                    isBot,
                    publicAssetPath,
                    fetcherData,
                    initialState: state,
                    firstFoldCss: "",
                    firstFoldJS: "",
                    jsx,
                    errorCode,
                    req,
                    res,
                    safeArea,
                    statusCode: status,
                    nonce,
                }
                const docEl = CustomDocument(shellProps)
                const fastDoc = inspectFastDocumentElement(docEl, shellProps)
                if (fastDoc) {
                    if (await sendFastPathA(fastDoc)) return
                } else {
                    // Request returned a non-fast-path document shape; fall back cleanly to Fast Path B
                    customDocFastMode = "fast-b"
                    const { shellStart } = buildShellStart(
                        req,
                        allMatches,
                        chunkExtractor,
                        metaTags,
                        isBot,
                        fetcherData,
                        nonce
                    )
                    const shellEnd = renderEnd(state, res, jsx, errorCode, fetcherData)
                    const fullProps: any = {
                        ...shellStart,
                        ...shellEnd,
                        jsx,
                        req,
                        res,
                        safeArea,
                        statusCode: status,
                        nonce,
                    }
                    if (await sendFastPathB(CustomDocument(fullProps))) return
                }
            } else if (customDocFastMode === "unknown") {
                // Evaluate CustomDocument exactly once on the probe request so exotic documents
                // (e.g. 1mg_web/mweb) never execute CustomDocument or readCssFromDisk twice.
                const { shellStart } = buildShellStart(
                    req,
                    allMatches,
                    chunkExtractor,
                    metaTags,
                    isBot,
                    fetcherData,
                    nonce
                )
                const shellEnd = renderEnd(state, res, jsx, errorCode, fetcherData)
                const fullProps: any = {
                    ...shellStart,
                    ...shellEnd,
                    jsx,
                    req,
                    res,
                    safeArea,
                    statusCode: status,
                    nonce,
                }
                const docEl = CustomDocument(fullProps)
                const fastDoc = inspectFastDocumentElement(docEl, fullProps)
                if (fastDoc) {
                    customDocFastMode = "fast-a"
                    if (await sendFastPathA(fastDoc)) return
                } else {
                    customDocFastMode = "fast-b"
                    if (await sendFastPathB(docEl)) return
                }
            } else {
                // Fast Path B: exotic CustomDocument — render whole document synchronously with renderToString
                const { shellStart } = buildShellStart(
                    req,
                    allMatches,
                    chunkExtractor,
                    metaTags,
                    isBot,
                    fetcherData,
                    nonce
                )
                const shellEnd = renderEnd(state, res, jsx, errorCode, fetcherData)
                const fullProps: any = {
                    ...shellStart,
                    ...shellEnd,
                    jsx,
                    req,
                    res,
                    safeArea,
                    statusCode: status,
                    nonce,
                }
                if (await sendFastPathB(renderDocument(fullProps))) return
            }
        } catch (fastErr: any) {
            if (res.headersSent) {
                cleanupSafeArea()
                logSSRError("RENDER", fastErr, req)
                callHookIfFn(onRenderError, { req, res, store, error: fastErr })
                return Promise.reject(markRenderFailure(fastErr))
            }
            // Fall back to renderToPipeableStream so errors follow the exact streaming contract
        }
        // Reset extractor before streaming fallback so deferred assets aren't double-tracked
        chunkExtractor = collectAssets(req, allMatches)
    }

    const { shellStart } = buildShellStart(
        req,
        allMatches,
        chunkExtractor,
        metaTags,
        isBot,
        fetcherData,
        nonce
    )

    const jsx = getComponent(
        store,
        context,
        req,
        fetcherData,
        isBot,
        chunkExtractor,
        requestCache,
        metaTags,
        allMatches,
        matchIndexPath,
        routeDataKey
    )
    const shellEnd = renderEnd(state, res, jsx, errorCode, fetcherData)

    // The response status also reaches the document as `statusCode`, which Body
    // exposes as window.__STATUS_CODE__. `errorCode` stays for custom documents.
    const finalProps: any = { ...shellStart, ...shellEnd, jsx, req, res, safeArea, statusCode: status, nonce }

    const CompleteDocument = () => renderDocument(finalProps)

    try {
        res.set({ "content-type": "text/html; charset=utf-8" })
        res.status(status)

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
                    this.push(
                        buildTrailerHtml(
                            chunkExtractor,
                            requestCache,
                            req,
                            deferredRouteKey,
                            buildDir,
                            isBot,
                            nonce,
                            integrityManifest,
                            routeDataKey
                        )
                    )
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
                    callHookIfFn(onRenderError, { req, res, store, error })
                    cleanupSafeArea()
                    tail.destroy(error)
                    reject(markRenderFailure(error))
                },
            })
        })
    } catch (error: any) {
        cleanupSafeArea()
        logSSRError("RENDER", error, req)
        callHookIfFn(onRenderError, { req, res, store, error })
        return Promise.reject(markRenderFailure(error))
    }
}

// ── Static (full-page cache) ─────────────────────────────────────────────
// `Component.renderMode = "static"`: rendered once and replayed to every request, bots included.
// Only for pages identical for every visitor. Bounded in entries and bytes.
const staticPageCache = new ShellCache({
    maxEntries: STATIC_PAGE_CACHE_MAX,
    maxBytes: STATIC_PAGE_CACHE_MAX_BYTES,
    sizeOf: (page: any) => page.buffer.byteLength,
    maxAgeMs: STATIC_PAGE_CACHE_TTL_MS,
})
export const clearStaticPageCache = () => staticPageCache.clear()

// Dev-only escape hatch: ?__refresh_static_cache re-renders (and re-caches) one static route.
const isStaticCacheBypassRequested = (req: any) =>
    process.env.NODE_ENV !== "production" && req.query?.__refresh_static_cache !== undefined

// Cookie values long enough to be identifiers (session, visitor id, tokens).
const findRequestValuesInShell = (html: string, req: any) => {
    const leaked: string[] = []
    for (const [name, value] of Object.entries(req.cookies || {})) {
        const v = typeof value === "string" ? value : ""
        // Whole value and its parts: some cookies pack several tokens (e.g. CSRF "token|hash").
        const parts = [v, ...v.split(/[|:.]/)].filter((part) => part.length >= 12)
        if (parts.some((part) => html.includes(part) || html.includes(encodeURIComponent(part))))
            leaked.push(name)
    }
    return leaked
}

const _renderMarkUpStatic = async (
    errorCode: any,
    req: any,
    res: any,
    metaTags: any,
    fetcherData: any,
    store: any,
    allMatches: any,
    context: any,
    chunkExtractor: any
) => {
    const cacheKey = getStaticCacheKey(req)
    // One canonical version for every visitor, so no per-request bot branching.
    const isBot = false
    const safeArea = { ...DEFAULT_SAFE_AREA_INSETS }

    const { deferredRouteKey, buildDir, shellStart, integrityManifest } = buildShellStart(
        req,
        allMatches,
        chunkExtractor,
        metaTags,
        isBot,
        fetcherData
    )

    const status = errorCode || routeStatus(allMatches)
    const state = store.getState()
    const requestCache = createLazyPPRRequestCache()
    const jsx = getComponent(store, context, req, fetcherData, isBot, chunkExtractor, requestCache)
    const shellEnd = renderEnd(state, res, jsx, errorCode, fetcherData)
    const finalProps: any = { ...shellStart, ...shellEnd, jsx, req, res, safeArea, statusCode: status }
    const CompleteDocument = () => renderDocument(finalProps)

    // An error under a Suspense boundary doesn't reject the prerender: React writes the boundary's
    // fallback and the client renders it. That page is sent and reported, but it must not be cached.
    // (An error that rejects the prerender is reported by the catch below.)
    let boundaryError: any = null
    try {
        // No abort signal: waits for the whole tree, so the result is the complete page.
        const result: any = await prerenderToNodeStream(<CompleteDocument />, {
            onError(error: any) {
                boundaryError ??= error
            },
        } as any)
        if (boundaryError) {
            logSSRError("RENDER", boundaryError, req)
            safeCall(onRenderError, { req, res, store, error: boundaryError })
        }
        const preludeBuffer = result.prelude ? await collectStream(result.prelude) : Buffer.from("")

        const deferredAssets = chunkExtractor
            ? chunkExtractor.getDeferredAssets()
            : { js: [], scripts: [], css: [] }
        const trailerParts = [
            `<script>window.__CATALYST_IS_BOT__=false;</script>`,
            routeCacheScript(requestCache, req),
        ]
        if (chunkExtractor) {
            const renderedKeys = chunkExtractor.getRenderedComponentKeys()
            trailerParts.push(
                // nosemgrep: javascript.lang.security.audit.unknown-value-with-script-tag.unknown-value-with-script-tag - renderedKeys are internal bundler component-module keys, never request input, and are serialized for a script.
                `<script>window.__SSR_RENDERED_COMPONENTS__=new Set(${serializeForScript(renderedKeys)})</script>`
            )
        }
        const { newCssPaths } = registerDeferredAssetsForRoute(deferredRouteKey, deferredAssets, isBot)
        if (newCssPaths.length) {
            trailerParts.push(`<style>${readCssFromDisk(newCssPaths, buildDir)}</style>`)
        }
        trailerParts.push(generateScriptStrings(deferredAssets.scripts, undefined, integrityManifest))

        const buffer = Buffer.concat([preludeBuffer, Buffer.from(trailerParts.join(""))])

        // Only cache a clean 200, never a transient error page or a redirect, and never a
        // page that carries this visitor's cookie values (it would be replayed to everyone).
        if (status === 200 && boundaryError) {
            getLogger().error?.(`[Static] ${cacheKey}: part of the page failed to render; not caching`)
        } else if (status === 200) {
            const leaked = findRequestValuesInShell(buffer.toString("utf8"), req)
            if (leaked.length) {
                getLogger().error?.(
                    `[Static] ${cacheKey}: page contains request cookie values (${leaked.join(", ")}); not caching`
                )
            } else {
                const compressed = precompressStaticBuffer(buffer)
                staticPageCache.set(cacheKey, {
                    ...compressed,
                    statusCode: status,
                })
            }
        }

        res.setHeader("x-rendering-mode", "static-cache-miss")
        res.status(status)
        res.set({ "content-type": "text/html; charset=utf-8" })
        res.end(buffer)
    } catch (error: any) {
        logSSRError("RENDER", error, req)
        safeCall(onRenderError, { req, res, store, error })
        throw markRenderFailure(error)
    }
}

// ── PPR (partial prerendering) ───────────────────────────────────────────
// A PPR response is
//   1. the shell: document head plus Component.pprFallback, prerendered once per
//      (pathname, getPPRShellKey) and written right after App.serverSideFunction;
//   2. the app, resumed into the shell once this request's route data is ready;
//   3. a trailer with this request's state, router data and deferred assets.
// The Document must keep per-request values out of the shell (PPRDynamic) or in getPPRShellKey;
// a shell containing a request cookie value is not cached.

const getPPRAppTree = ({ store, req, chunkExtractor, phase, requestCache, fallback, cacheKey }: any) => (
    <div id="app">
        <SsrRequestProviderAny value={{ isBot: false, chunkExtractor }}>
            <PPRDataProvider phase={phase} cacheKey={cacheKey} cache={requestCache}>
                <ProviderAny store={store}>
                    <PPRRouteBoundary fallback={fallback}>
                        {(fetcherData: any) => (
                            <StaticRouterAny context={{}} location={req.originalUrl}>
                                <ServerRouter store={store} intialData={fetcherData} />
                            </StaticRouterAny>
                        )}
                    </PPRRouteBoundary>
                </ProviderAny>
            </PPRDataProvider>
        </SsrRequestProviderAny>
    </div>
)

// Wraps the whole document so <PPRDynamic> in the app's Document is postponed too.
const PPRDocument = ({ phase, routeData, shellStart, store, req, res, tree, nonce }: any) => {
    const shellEnd = renderEnd(store.getState(), res, tree, null, {})
    return (
        <PPRRenderProvider value={{ phase, routeData }}>
            {renderDocument({
                ...shellStart,
                ...shellEnd,
                jsx: tree,
                req,
                res,
                safeArea: { ...DEFAULT_SAFE_AREA_INSETS },
                statusCode: 200,
                pprShell: true,
                nonce,
            })}
        </PPRRenderProvider>
    )
}

const prerenderPPRShell = async ({
    key,
    req,
    res,
    store,
    allMatches,
    chunkExtractor,
    metaTags,
    fallback,
    appNonce,
    signature,
}: any) => {
    // The shared shell gets a nonce placeholder, replaced with each response's nonce.
    const placeholder = appNonce ? createNoncePlaceholder() : null
    const locals = res.locals || {}
    const hadLocalsNonce = Object.prototype.hasOwnProperty.call(locals, "cspNonce")
    const prevLocalsNonce = locals.cspNonce
    if (placeholder) locals.cspNonce = placeholder

    try {
        const { shellStart, deferredCssPaths } = buildShellStart(
            req,
            allMatches,
            chunkExtractor,
            metaTags,
            false,
            {},
            placeholder || undefined
        )
        const tree = getPPRAppTree({
            store,
            req,
            chunkExtractor,
            phase: "prerender",
            fallback,
            cacheKey: getPathname(req),
        })

        // The hole never settles, so the render is cut after the static parts; the rest is postponed.
        const controller = new AbortController()
        let renderError: any = null
        const timer = setTimeout(
            () => controller.abort(new Error("PPR shell complete")),
            PPR_PRERENDER_SETTLE_MS()
        )
        let result: any
        try {
            result = await prerenderToNodeStream(
                <PPRDocument
                    phase="prerender"
                    nonce={placeholder || undefined}
                    shellStart={shellStart}
                    store={store}
                    req={req}
                    res={res}
                    tree={tree}
                />,
                {
                    signal: controller.signal,
                    nonce: placeholder || undefined,
                    progressiveChunkSize: PPR_PROGRESSIVE_CHUNK_SIZE(),
                    onError(error: any) {
                        if (!controller.signal.aborted) renderError = error
                    },
                } as any
            )
        } finally {
            clearTimeout(timer)
        }
        const prelude = result.prelude ? (await collectStream(result.prelude)).toString("utf8") : ""

        if (renderError) throw renderError
        if (!result.postponed) {
            getLogger().warn?.(`[PPR] ${key}: nothing was postponed; not caching a PPR shell`)
            return null
        }
        if (!prelude.includes("</head>") || !prelude.includes('<div id="app">')) {
            getLogger().warn?.(`[PPR] ${key}: shell is incomplete (head or #app missing); not caching`)
            return null
        }
        const leaked = findRequestValuesInShell(prelude, req)
        if (leaked.length) {
            getLogger().error?.(
                `[PPR] ${key}: shell contains request cookie values (${leaked.join(", ")}); not caching. ` +
                    "Wrap per-request markup in <PPRDynamic> or return null from getPPRShellKey."
            )
            return null
        }

        const preludeFinal = prepareReactScripts(prelude, placeholder)
        return {
            prelude: preludeFinal,
            preludeBuffer: placeholder ? null : Buffer.from(preludeFinal, "utf8"),
            preloadOffset: findHeadPreloadOffset(prelude),
            postponed: JSON.stringify(result.postponed),
            placeholder,
            signature,
            deferredVersion: getDeferredRouteVersion(getDeferredRouteKey(req, allMatches)),
            shellStart,
            cssPaths: deferredCssPaths,
            builtAt: Date.now(),
        }
    } catch (error: any) {
        logSSRError("RENDER", error, req)
        safeCall(onRenderError, { req, res, store, error })
        return null
    } finally {
        if (placeholder) {
            if (hadLocalsNonce) locals.cspNonce = prevLocalsNonce
            else delete locals.cspNonce
        }
    }
}

const PPR_FAILED_RETRY_MS = 60 * 1000
const LEARN_PRELOADS_MAX_BYTES = 512 * 1024
const shellFailures = new Map<string, number>()
// Priority image preloads learned from resumed responses (see ppr.ts).
const learnedPreloads = new PreloadLearner()

/** Resolves true when the response was handled, false to use the classic path (never after a write). */
const _renderMarkUpPPR = async ({
    req,
    res,
    store,
    allMatches,
    cachedRoutes,
    waitForParallelWork,
}: any) => {
    let appKey: any = ""
    if (typeof getPPRShellKey === "function") {
        try {
            appKey = getPPRShellKey({ req, res, store, matches: allMatches })
        } catch (error) {
            getLogger().error?.("[PPR] getPPRShellKey failed; using the classic path:", error)
            return false
        }
        if (appKey === null || appKey === false) return false
    }

    // before the prerender too, so the Document sees the same values in both renders
    callHookIfFn(beforePPRFlush, { req, res, store })
    if (res.headersSent) return true

    // An invalid nonce would get no placeholder and leak into the shared shell: serve it classic.
    const appNonce = isValidNonce(res.locals?.cspNonce) ? res.locals.cspNonce : undefined
    if (res.locals?.cspNonce && !appNonce) return false
    const cacheKey = getPathname(req)
    // nonce and no-nonce shells differ (placeholder or not), so they are cached apart
    const key = `${cacheKey}|${appKey ?? ""}${appNonce ? "|nonce" : ""}`
    const chunkExtractor = collectAssets(req, allMatches)
    const fallback = getRouteComponent(allMatches)?.pprFallback ?? null
    const deferredRouteKey = getDeferredRouteKey(req, allMatches)
    const deferredVersion = getDeferredRouteVersion(deferredRouteKey)

    // Development (vite dev server): rebuild the shell on every request so code edits show up.
    if (process.env.NODE_ENV === "development") shellCache.delete(key)
    let shell = shellCache.get(key)
    if (shell && shell.deferredVersion !== deferredVersion) {
        shellCache.delete(key)
        shell = null
    }
    const hit = Boolean(shell)
    let metaTags: any[] = []
    if (!shell) {
        // A split() route gets setMetaData only once its chunk has loaded, and the shell is built before
        // the fetchers (which load it) run: load it first, or the cached shell has no <title>.
        await loadRouteComponents(allMatches)
        // No route data yet; the shell is shared by every query string of this path.
        metaTags = tracedGetMetaData(allMatches, {}, { pathname: cacheKey })
        const signature = cssSignature([
            ...getCachedDeferredCssPathsForRoute(deferredRouteKey),
            ...getDeferredPreloadScriptUrls(deferredRouteKey, []),
        ])
        // a key whose shell failed recently goes classic instead of retrying on every request
        const failedAt = shellFailures.get(key)
        if (failedAt !== undefined && Date.now() - failedAt < PPR_FAILED_RETRY_MS) return false
        // Too many shells being built at once (many distinct keys): serve this one classic.
        if (shellCache.isSaturated(key)) return false
        shell = await shellCache.build(key, () =>
            prerenderPPRShell({
                key,
                req,
                res,
                store,
                allMatches,
                chunkExtractor,
                metaTags,
                fallback,
                appNonce,
                signature,
            })
        )
        if (!shell) {
            if (shellFailures.size > 1000) shellFailures.clear()
            shellFailures.set(key, Date.now())
        }
        if (!shell || res.headersSent) return Boolean(res.headersSent)
        shellFailures.delete(key)
    }

    const buildDir = getBuildDir()
    const integrityManifest = getIntegrityManifest()
    const shellStart = shell.shellStart || buildShellStart(
        req,
        allMatches,
        chunkExtractor,
        metaTags,
        false,
        {},
        appNonce
    ).shellStart

    const guard = guardLateResponseCalls(res, getLogger())
    let statusCode = routeStatus(allMatches)
    let fetcherData: any = {}

    res.status(statusCode)
    res.setHeader("content-type", "text/html; charset=utf-8")
    res.setHeader("x-rendering-mode", hit ? "ppr-hit" : "ppr-miss")

    // Route data runs while the shell is on the wire. The status line is already sent, so a fetcher
    // error's status is exposed as window.__STATUS_CODE__.
    const routeData = (async () => {
        try {
            const fetcherResult = tracedServerDataFetcher(
                { routes: cachedRoutes, req, res, url: req.originalUrl },
                { store }
            )
            // runInParallel work finishes first, so the serialized state holds its results.
            const parallelResult = waitForParallelWork?.() ?? null
            await fetcherResult.catch(() => {})
            const failed = await parallelResult
            if (failed) {
                logSSRError("SERVER_SIDE_FUNCTION", failed.error, req)
                if (failed.error?.status_code) statusCode = failed.error.status_code
                safeCall(onAppServerSideError, { req, res, store, error: failed.error })
                return fetcherData
            }
            const data = await fetcherResult
            fetcherData = data || {}
            const err = fetcherData?.[req.originalUrl]?.error
            if (err) {
                statusCode = err.status_code || 404
                safeCall(onFetcherError, { req, res, store, error: err })
            } else {
                safeCall(onFetcherSuccess, { req, res, store })
            }
        } catch (error: any) {
            logSSRError("FETCHER", error, req)
            statusCode = 404
            safeCall(onFetcherError, { req, res, store, error })
        }
        return fetcherData
    })()
    // late cookie/redirect calls stay guarded until route data settles
    const restoreGuard = () => routeData.finally(() => guard.restore())

    // A fetcher may have redirected or ended the response before its first await.
    if (res.headersSent || res.writableEnded) {
        restoreGuard()
        return true
    }

    // Only routes that opt in: their priority image must be the same for every visitor (one visitor
    // reloading a page with their own image would otherwise put it in everyone's head).
    let preloadKey: string | null = null
    if (isPreloadLearningEnabled() && getRouteComponent(allMatches)?.pprLearnPreloads === true) {
        try {
            const extra = typeof getPPRPreloadKey === "function" ? getPPRPreloadKey({ req, res, store }) : ""
            preloadKey = `${key}|${extra ?? ""}`
        } catch (error) {
            getLogger().error?.("[PPR] getPPRPreloadKey failed; no learned preloads for this request:", error)
        }
    }
    const learnPreloads = preloadKey !== null
    const preloads = learnPreloads ? learnedPreloads.get(preloadKey as string).join("") : ""
    if (!preloads && !shell.placeholder && shell.preludeBuffer) {
        res.write(shell.preludeBuffer)
    } else {
        res.write(applyNonce(insertAt(shell.prelude, shell.preloadOffset, preloads), shell.placeholder, appNonce))
    }
    if (typeof res.flush === "function") res.flush()

    const requestCache = createLazyPPRRequestCache()
    const tree = getPPRAppTree({
        store,
        req,
        chunkExtractor,
        phase: "resume",
        requestCache,
        fallback,
        cacheKey: getRequestRouteDataKey(req),
    })
    const nonceAttr = appNonce ? ` nonce="${appNonce}"` : ""
    const shellCss = new Set(shell.cssPaths)

    await new Promise<void>((resolve) => {
        let timeout: any
        let abort: any
        let closed = false
        let timedOut = false
        // Start of the resumed output, where React writes the priority image preloads.
        const resumed: any[] = []
        let resumedBytes = 0
        const done = () => {
            clearTimeout(timeout)
            restoreGuard()
            resolve()
        }
        res.once("finish", done)
        res.once("close", () => {
            // Client went away: stop rendering and fetching for it.
            closed = true
            if (!res.writableFinished) abort?.(new Error("PPR client disconnected"))
            done()
        })

        const tail = new Transform({
            transform(chunk: any, _enc: any, cb: any) {
                if (learnPreloads && resumedBytes < LEARN_PRELOADS_MAX_BYTES) {
                    resumed.push(chunk)
                    resumedBytes += chunk.length
                }
                cb(null, chunk)
            },
            flush(cb: any) {
                try {
                    const deferredAssets = chunkExtractor.getDeferredAssets()
                    const renderedKeys = chunkExtractor.getRenderedComponentKeys()
                    // this request's state, after the app so it holds the fetched data
                    this.push(
                        `<script${nonceAttr}>window.__CATALYST_PPR__=true;window.__CATALYST_IS_BOT__=false;` +
                            `window.__INITIAL_STATE__=${serializeForScript(store.getState())};` +
                            `window.__STATUS_CODE__=${Number(statusCode) || 200};` +
                            `window.__ROUTER_INITIAL_DATA__=${serializeForScript(fetcherData)};` +
                            // nosemgrep: javascript.lang.security.audit.unknown-value-with-script-tag.unknown-value-with-script-tag - renderedKeys are internal bundler component-module keys tracked by ChunkExtractor, never request input, and are serialized for a script.
                            `window.__SSR_RENDERED_COMPONENTS__=new Set(${serializeForScript(renderedKeys)});</script>`
                    )
                    this.push(routeCacheScript(requestCache, req, nonceAttr))
                    if (learnPreloads) {
                        const seen = extractPriorityImagePreloads(
                            Buffer.concat(resumed.map((c) => Buffer.from(c))).toString("utf8")
                        )
                        learnedPreloads.record(preloadKey as string, seen)
                    }
                    registerDeferredAssetsForRoute(deferredRouteKey, deferredAssets, false)
                    // CSS the shell does not already inline.
                    const missingCss = deferredAssets.css.filter(
                        (cssPath: string) => cssPath && !shellCss.has(cssPath)
                    )
                    if (missingCss.length) {
                        this.push(`<style>${readCssFromDisk(missingCss, buildDir)}</style>`)
                    }
                    this.push(guard.scripts(appNonce))
                    this.push(generateScriptStrings(deferredAssets.scripts, appNonce, integrityManifest))
                } catch (error) {
                    logSSRError("RENDER", error, req)
                }
                cb()
            },
        })
        tail.on("error", () => {})
        tail.pipe(res)

        // On timeout React marks what is still pending for client rendering and ends. If route data
        // hasn't settled yet, the resume starts now and is aborted at once: nothing is rendered with
        // the missing data, and the client renders the app.
        timeout = setTimeout(() => {
            getLogger().warn?.(`[PPR] Resume of ${req.originalUrl} timed out; the rest renders on the client`)
            timedOut = true
            if (abort) abort(new Error("PPR resume timed out"))
            else startResume()
        }, PPR_RESUME_TIMEOUT_MS())

        // Resume once route data has settled (it never rejects), so <PPRDynamic> holes in the
        // Document see the same results as on the classic path.
        let resumeStarted = false
        const startResume = () => {
            if (resumeStarted || closed || res.writableEnded) return
            resumeStarted = true
            let stream: any
            try {
                stream = resumeToPipeableStream(
                    <PPRDocument
                        phase="resume"
                        nonce={appNonce}
                        routeData={routeData}
                        shellStart={shellStart}
                        store={store}
                        req={req}
                        res={res}
                        tree={tree}
                    />,
                    JSON.parse(shell.postponed),
                    {
                        nonce: appNonce,
                        onShellReady() {
                            pipe(tail)
                        },
                        onShellError(error: any) {
                            logSSRError("RENDER", error, req)
                            safeCall(onRenderError, { req, res, store, error })
                            tail.end()
                        },
                        onError(error: any) {
                            // our own aborts (timeout, disconnect) are reported where they happen
                            if (/^PPR (resume timed out|client disconnected)/.test(error?.message || ""))
                                return
                            logSSRError("RENDER", error, req)
                            safeCall(onRenderError, { req, res, store, error })
                        },
                    } as any
                )
            } catch (error: any) {
                // e.g. a postponed state this React can't resume: end the page after the shell
                logSSRError("RENDER", error, req)
                safeCall(onRenderError, { req, res, store, error })
                tail.end()
                return
            }
            const { pipe } = stream
            abort = stream.abort
            if (timedOut) abort(new Error("PPR resume timed out"))
        }
        routeData.then(startResume)
    })
    return true
}

const tracedRenderMarkUp = withObservability(SSR_SERVICE, _renderMarkUp, "renderMarkUp")
const tracedRenderMarkUpStatic = withObservability(SSR_SERVICE, _renderMarkUpStatic, "renderMarkUpStatic")
const tracedRenderMarkUpPPR = withObservability(SSR_SERVICE, _renderMarkUpPPR, "renderMarkUpPPR")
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
 *   1. Match route
 *   2. App.serverSideFunction (app-level server hook; may set cookies or redirect), plus any
 *      work it passed to runInParallel()
 *   3. Static route (renderMode "static") with a cached page: replay it and stop
 *   4a. PPR route (renderMode "ppr", PPR_ENABLE on, not a bot, getPPRShellKey not null):
 *       write the cached shell, then resume the app with this request's serverFetcher data
 *       (the parallel work finishes before the state is serialized)
 *   4b. Otherwise: serverDataFetcher alongside the parallel work, then renderMarkUp →
 *       renderToPipeableStream (or a static prerender that is cached for the next request)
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
        if (configureStoreErrAtLoad) {
            handleError(configureStoreErrAtLoad)
            if (!res.headersSent) res.status(500).send("Internal Server Error")
            return
        }
        const maybeStore = createStore({}, req, res)
        const store =
            maybeStore && typeof (maybeStore as any).then === "function" ? await maybeStore : maybeStore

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
        const matchResult = cachedRoutes ? fastMatchRoutesWithPath(cachedRoutes, req.originalUrl) : null
        const allMatches = matchResult ? matchResult.matches : []
        const matchIndexPath = matchResult ? matchResult.indexPath : undefined
        let allTags: any = []

        callHookIfFn(onRouteMatch, { req, res, matches: allMatches, store })

        if (res.headersSent) return

        if (CLOUDFLARE_EARLY_HINTS_ENABLE) {
            const earlyHintLinks = await getEarlyHintLinks(req, res, allMatches)
            if (res.headersSent) return
            if (earlyHintLinks.length) setEarlyHintLinkHeader(res, earlyHintLinks)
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

        const renderMode = getRenderMode(allMatches)
        const parsedSafeArea = parseSafeAreaFromHeaders(req)
        const hasSafeArea = parsedSafeArea !== null

        try {
            const maybeAppRes = tracedAppServerSideFunction({ store, req, res, runInParallel })
            if (maybeAppRes && typeof maybeAppRes.then === "function") await maybeAppRes
            callHookIfFn(onAppServerSideSuccess, { req, res, store })

            if (res.headersSent) {
                // The response is already out, but registered work still finishes before the handler returns.
                if (parallelWork.length) await waitForParallelWork()
                return
            }

            // Requests with per-request document values (CSP nonce, safe-area insets) skip the static
            // cache. Decided after the app hooks, which usually set the nonce.
            const isStaticRoute = renderMode === "static" && !res.locals?.cspNonce && !hasSafeArea
            const renderMarkUp = isStaticRoute ? tracedRenderMarkUpStatic : tracedRenderMarkUp

            // replayed only after App.serverSideFunction, so its redirects and cookies still apply
            if (isStaticRoute && !isStaticCacheBypassRequested(req)) {
                const cached = staticPageCache.get(getStaticCacheKey(req))
                if (cached) {
                    // parallel work finishes first; a failure takes the catch below
                    const failed = await waitForParallelWork()
                    if (res.headersSent) return
                    if (failed) throw failed.error
                    res.setHeader("x-rendering-mode", "static-cache-hit")
                    res.status(cached.statusCode)
                    sendStaticCachedPage(req, res, cached)
                    return
                }
            }

            if (renderMode === "ppr" && isPPRAvailable() && !isBotRequest(req) && !hasSafeArea) {
                let served = false
                try {
                    served = await tracedRenderMarkUpPPR({
                        req,
                        res,
                        store,
                        allMatches,
                        cachedRoutes,
                        waitForParallelWork,
                    })
                } catch (error: any) {
                    logSSRError("RENDER", error, req)
                    callHookIfFn(onRenderError, { req, res, store, error })
                    if (res.headersSent) {
                        if (!res.writableEnded) res.end()
                        if (parallelWork.length) await waitForParallelWork()
                        return
                    }
                    // Nothing written yet: fall through to the classic path.
                }
                if (served || res.headersSent) {
                    if (parallelWork.length) await waitForParallelWork()
                    return
                }
            }

            // Page fetchers can now run while parallel work is still running.
            const fetcherResult = tracedServerDataFetcher(
                { routes: cachedRoutes, req, res, url: req.originalUrl, matchedRoutes: allMatches },
                { store }
            )
            const parallelResult = waitForParallelWork()

            // Both finish before any fetcher hook runs or store state is serialized.
            // A fetcher rejection is ignored here and rethrown by the await below.
            if (parallelResult) {
                await fetcherResult.catch(() => {})
                const failed = await parallelResult
                // A response a fetcher already sent (e.g. a redirect) wins over a parallel failure.
                // Otherwise it takes the same catch below as a rejected serverSideFunction.
                if (failed && !res.headersSent) throw failed.error
            }

            try {
                fetcherData = await fetcherResult

                if (res.headersSent) return

                // The query string as serverDataFetcher keys it (a bare "?" is no query), so
                // the error lookup and setMetaData find each route's own entry.
                const url: string = req.originalUrl
                const queryStart = url.indexOf("?")
                const search = queryStart === -1 || queryStart === url.length - 1 ? "" : url.slice(queryStart)
                // Look the page's entry up under the key it was stored with (decoded pathname).
                const leafMatch = allMatches[allMatches.length - 1]
                const err = leafMatch ? fetcherData?.[generateRouteKey(leafMatch, search)]?.error : undefined
                allTags = tracedGetMetaData(allMatches, fetcherData, {
                    pathname: queryStart === -1 ? url : url.slice(0, queryStart),
                    search,
                })
                const chunkExtractor = collectAssets(req, allMatches)

                if (err) {
                    callHookIfFn(onFetcherError, { req, res, store, error: err })

                    if (res.headersSent) return

                    const statusCode = err.status_code || 404
                    await renderMarkUp(
                        statusCode,
                        req,
                        res,
                        allTags,
                        fetcherData,
                        store,
                        allMatches,
                        context,
                        chunkExtractor,
                        nonce,
                        matchIndexPath,
                        parsedSafeArea
                    )
                } else {
                    callHookIfFn(onFetcherSuccess, { req, res, store })

                    if (res.headersSent) return

                    await renderMarkUp(
                        null,
                        req,
                        res,
                        allTags,
                        fetcherData,
                        store,
                        allMatches,
                        context,
                        chunkExtractor,
                        nonce,
                        matchIndexPath,
                        parsedSafeArea
                    )
                }
            } catch (error: any) {
                if (isRenderFailure(error)) throw error
                logSSRError("FETCHER", error, req)
                callHookIfFn(onFetcherError, { req, res, store, error })

                if (res.headersSent) return

                const chunkExtractor = collectAssets(req, allMatches)
                await renderMarkUp(
                    404,
                    req,
                    res,
                    allTags,
                    fetcherData,
                    store,
                    allMatches,
                    context,
                    chunkExtractor,
                    nonce,
                    matchIndexPath,
                    parsedSafeArea
                )
            }
        } catch (error: any) {
            if (isRenderFailure(error)) throw error
            logSSRError("SERVER_SIDE_FUNCTION", error, req)
            // serverSideFunction can throw with parallel work still running. A parallel failure is
            // only traced here; the hook below still gets the error this catch received.
            if (parallelWork.length) await waitForParallelWork()
            callHookIfFn(onAppServerSideError, { req, res, store, error })

            if (res.headersSent) return

            // never the static path: an error page must not be cached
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
                nonce,
                matchIndexPath,
                parsedSafeArea
            )
        }
    } catch (error: any) {
        logSSRError("REQUEST_HANDLING", error, req)
        callHookIfFn(onRequestError, { req, res, error })
        sendFailure(res, error)
    }
}

const handler = withObservability(SSR_SERVICE, _handler, "handler")

export default handler
