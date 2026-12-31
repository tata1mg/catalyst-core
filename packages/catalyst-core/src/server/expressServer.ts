import path from "path"
import express from "express"
import bodyParser from "body-parser"
import compression from "compression"
import cookieParser from "cookie-parser"
import expressStaticGzip from "express-static-gzip"
import os from "node:os"
import fs from "fs"

import { toMountPathPrefix } from "../vite/resolveDevServerConfig.js"
import { isVite8 } from "../vite/toolchain.js"
import { validateMiddleware, handleError, safeCall } from "./utils/validator.js"
import { botDetectionMiddleware } from "./utils/botDetectionMiddleware.js"
import { cspNonceMiddleware, isCspNonceEnabled } from "./utils/cspNonce.js"
import { cjsRequire } from "./utils/cjsRequire.js"
import { isCatalystAIInstalled, mountAIBodyParser, parseAIConfig, resolveAIBasePath } from "./utils/aiBodyParser.js"

const { header, row, glyph, t, GUTTER, duration } = cjsRequire("../../cli/theme.js")
const { diagnostic, runtimeFailure } = cjsRequire("../../cli/diagnostic.js")
const { hintFor } = cjsRequire("../../cli/hints.js")

// "Ready in" should measure what the person waited for: from the moment they
// ran the command, not from when this child process happened to load. The CLI
// stamps that moment; run directly, module load is the best we have.
const serverStartedAt = Number(process.env.CATALYST_STARTED_AT) || Date.now()

const outputMode = process.env.CATALYST_OUTPUT_MODE || "default"
const verbose = outputMode === "verbose" || outputMode === "debug"

// Set in development once Vite is up: maps a stack from Vite's transformed SSR
// modules back to the source lines the user wrote.
let fixStacktrace: ((error: any) => void) | null = null
const stackFixed = new WeakSet<object>()

// Reloading a broken page re-throws the same error on every request. After the
// first full report, a repeat gets one line until something different fails.
let lastReport: string | null = null

/**
 * Report a runtime error in the house style. Exposed on globalThis because the
 * SSR handler is bundled into the app's build and cannot import this module's
 * CLI helpers by path; it calls this when present.
 */
function reportRuntimeError({ error, code, docs, scope }: any) {
    if (fixStacktrace && error && typeof error === "object" && !stackFixed.has(error)) {
        stackFixed.add(error)
        try {
            fixStacktrace(error)
        } catch {
            // A stack we cannot map is still worth printing as-is.
        }
    }
    const fingerprint = `${code}|${error?.message ?? String(error)}|${String(error?.stack || "").split("\n")[1] || ""}`
    if (fingerprint === lastReport && outputMode === "default") {
        process.stderr.write(
            `${GUTTER}${t.bad(glyph.fail)} ${t.dim(`Same error again${scope ? `  ${scope}` : ""}`)}\n`
        )
        return
    }
    lastReport = fingerprint

    process.stderr.write(
        runtimeFailure({
            error,
            code,
            docs,
            scope,
            mode: outputMode,
            env: outputMode === "debug" ? { node: process.version, platform: process.platform } : undefined,
            cwd: process.env.src_path || process.cwd(),
        })
    )
}
;(globalThis as any).__catalystReportRuntimeError = reportRuntimeError

// Invisible fences around the banner block. The wrapper strips these; if the
// server is run directly they are two blank-looking lines.
const { BANNER_START, BANNER_END, NEXT_STEP } = cjsRequire("../../cli/devOutput.js")

/** First non-internal IPv4 address, so the banner can offer a LAN URL. */
function lanAddress() {
    try {
        for (const interfaces of Object.values(os.networkInterfaces())) {
            for (const entry of interfaces || []) {
                if (entry.family === "IPv4" && !entry.internal) return entry.address
            }
        }
    } catch (error) {
        // Not worth failing a server start over.
    }
    return null
}

// import() takes a URL. An absolute path only works by accident on POSIX: on
// Windows C:\ reads as a scheme and throws ERR_UNSUPPORTED_ESM_URL_SCHEME.
const importFile = (file: string) => import(pathToFileURL(file).href)

const { addMiddlewares } = await importFile(path.join(process.env.src_path!, "server/server.js"))

// Mount AI route if catalyst-ai is installed
function mountAIRouter(app: any) {
    let aiPackagePath: string
    try {
        aiPackagePath = cjsRequire.resolve("catalyst-ai/route", {
            paths: [process.env.src_path || process.cwd()],
        })
    } catch (resolveErr: any) {
        if (resolveErr.code !== "MODULE_NOT_FOUND") {
            console.error("[catalyst-core/ai] Unexpected error resolving catalyst-ai:", resolveErr)
        } else if (verbose) {
            // Not installing an optional package is not news on every start.
            console.debug("[catalyst-core/ai] catalyst-ai not installed — AI routes unavailable")
        }
        return
    }

    try {
        const aiRouter = cjsRequire(aiPackagePath)
        let aiConfig: any = {}
        try {
            const parsedConfig = JSON.parse(process.env.AI_CONFIG || "{}")
            if (parsedConfig && typeof parsedConfig === "object" && !Array.isArray(parsedConfig)) {
                aiConfig = parsedConfig
            } else {
                console.warn("[catalyst-core/ai] AI_CONFIG must be a JSON object, ignoring it")
            }
        } catch (e: any) {
            console.warn(`[catalyst-core/ai] Invalid AI_CONFIG JSON, ignoring: ${e.message}`)
        }

        if (aiConfig.enabled === false) {
            console.log("[catalyst-core/ai] AI_CONFIG.enabled is false, skipping AI router")
            return
        }

        const aiBasePath = resolveAIBasePath(aiConfig.basePath)
        app.use(aiBasePath, aiRouter)
    } catch (mountErr) {
        console.error("[catalyst-core/ai] Failed to mount AI router:", mountErr)
    }
}

// OpenTelemetry is opt-in (OTEL_ENABLE) — mirrors server/renderer/handler.jsx.
// Passthrough no-op middleware when disabled or packages aren't installed.
let responseFlushMiddleware: any = () => (_req: any, _res: any, next: any) => next()
// config.json booleans survive the process.env swap in loadEnvironmentVariables(),
// so this is genuinely true at runtime when config sets OTEL_ENABLE: true. The cast
// exists only because TS types process.env values as string | undefined.
if ((process.env.OTEL_ENABLE as any) === true) {
    try {
        const otel = await import("../otel.js")
        responseFlushMiddleware = otel.responseFlushMiddleware
    } catch {
        // otel packages not installed — continue without the flush span
    }
}

const SSR_SERVICE = process.env.SERVICE_NAME || `pwa-${process.env.APPLICATION}-node-server`

// ─── Load app-defined server lifecycle hooks ──────────────────────────────────
let onServerError: any
try {
    const hooks = await importFile(path.join(process.env.src_path!, "server/index.js"))
    onServerError = hooks.onServerError
} catch {
    // No hooks file — onServerError remains undefined
}

// ─── Process-level error handlers ─────────────────────────────────────────────

function safeStringify(err: any) {
    try {
        return JSON.stringify(err)
    } catch (e) {
        console.log("error in safeStringify", e)
        return err
    }
}

process.on("uncaughtException", (err, origin) => {
    // A server that cannot bind its port is dead -- swallowing that left the
    // process alive but useless, so `catalyst start` hung with a blank screen.
    // Report it the way every other failure is reported, then exit.
    const code = (err as NodeJS.ErrnoException)?.code
    if (code === "EADDRINUSE" || code === "EACCES") {
        const known = hintFor(err.message)
        process.stderr.write(
            diagnostic({
                message: err.message,
                scope: "dev server",
                hint: known?.hint,
                docs: known?.docs,
            })
        )
        process.exit(1)
    }

    reportRuntimeError({
        error: err,
        scope: origin === "unhandledRejection" ? "unhandled rejection" : "uncaught exception",
    })
})

process.on("unhandledRejection", (err: any) => {
    // A rejection with a non-Error reason still deserves a readable line.
    const error = err instanceof Error ? err : new Error(safeStringify(err) || String(err))
    reportRuntimeError({ error, scope: "unhandled rejection" })
})

process.on("SIGINT", function () {
    process.exit(0)
})

process.on("message", function (msg: any) {
    if (msg == "shutdown") {
        console.log("Closing all connections...")
        setTimeout(function () {
            console.log("Finished closing connections")
            process.exit(0)
        }, 1500)
    }
})

import { fileURLToPath, pathToFileURL } from "url"
const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const isProduction = process.env.NODE_ENV === "production"

function mountBuildFiles(
    app: any,
    buildPath: string,
    files: { urlPath: string; fileName: string; headers: Record<string, string> }[]
) {
    const fileMap = new Map<string, { filePath: string; headers: Record<string, string> }>()
    for (const entry of files) {
        // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - fileName is always a hardcoded literal passed at each mountBuildFiles call site, never derived from the request.
        const filePath = path.join(buildPath, entry.fileName)
        if (fs.existsSync(filePath)) {
            fileMap.set(entry.urlPath, { filePath, headers: entry.headers })
        }
    }
    if (fileMap.size === 0) return
    app.use((req: any, res: any, next: any) => {
        if (req.method !== "GET" && req.method !== "HEAD") return next()
        const entry = fileMap.get(req.path)
        if (!entry) return next()
        res.set(entry.headers)
        // nosemgrep: javascript.express.security.audit.express-res-sendfile.express-res-sendfile - filePath is buildPath joined with a hardcoded literal fileName, never request-derived.
        res.sendFile(entry.filePath)
    })
}

async function createServer() {
    const port = process.env.NODE_SERVER_PORT ?? 3005
    const host = process.env.NODE_SERVER_HOSTNAME ?? "localhost"
    const app = express()

    // The AI route takes image/audio bodies, far above the default 100 kb. Its larger JSON limit is scoped to the AI
    // base path and must come before the global parser below (which skips bodies that are already parsed).
    mountAIBodyParser(app, parseAIConfig(process.env.AI_CONFIG), { installed: isCatalystAIInstalled() })

    // Skip body parsing on GET/HEAD requests with no payload headers (common SSR hot path)
    const jsonParser = bodyParser.json()
    const rawParser = bodyParser.raw({ type: "application/*" })
    const parseCookies = cookieParser()
    const hasNoBody = (req: any) =>
        (req.method === "GET" || req.method === "HEAD") &&
        !req.headers["content-length"] &&
        !req.headers["transfer-encoding"]

    app.use((req: any, res: any, next: any) => {
        if (hasNoBody(req)) {
            if (req.body === undefined) req.body = {}
            return next()
        }
        return jsonParser(req, res, (err: any) => {
            if (err) return next(err)
            return rawParser(req, res, next)
        })
    })

    // Parse cookies only when a Cookie header is present
    app.use((req: any, res: any, next: any) => {
        if (!req.headers.cookie) {
            req.cookies = Object.create(null)
            req.signedCookies = Object.create(null)
            return next()
        }
        return parseCookies(req, res, next)
    })

    // Before the app's middlewares, so they can read res.locals.cspNonce and
    // set a matching Content-Security-Policy header (only mounted when CSP_NONCE_ENABLE is on).
    if (isCspNonceEnabled()) {
        app.use(cspNonceMiddleware)
    }

    // All the middlewares defined by the user will run here.
    {
        const middlewareErr = validateMiddleware(addMiddlewares)
        if (middlewareErr) handleError(middlewareErr)
        else addMiddlewares(app)
    }

    mountAIRouter(app)

    // response.compress + response.flush spans straddle compression — they
    // attribute the time past the `handler` span (gzip/brotli, then egress).
    // MUST be mounted immediately before compression() so its outer res.end
    // hook reliably wraps compression's patch (only mounted when OTEL on).
    const compressionMw = compression()
    if ((process.env.OTEL_ENABLE as any) === true) {
        app.use(responseFlushMiddleware(SSR_SERVICE, "response.flush", "response.compress"))
        app.use(compressionMw)
    } else {
        // Lazy compression wrapper: if a response calls res.end() directly with
        // Content-Encoding already set (fast-path SSR, static cache hits, expressStaticGzip)
        // or with no Accept-Encoding header, skip compression()/onHeaders/Negotiator entirely.
        app.use((req: any, res: any, next: any) => {
            if (!req.headers["accept-encoding"]) {
                return next()
            }
            const origWrite = res.write
            const origEnd = res.end
            let delegated = false

            const restore = () => {
                res.write = origWrite
                res.end = origEnd
            }

            res.write = function (this: any, ...args: any[]) {
                restore()
                if (this.getHeader?.("content-encoding") || this.headersSent) {
                    return origWrite.apply(this, args)
                }
                delegated = true
                let ret: any
                compressionMw(req, this, () => {
                    ret = this.write.apply(this, args)
                })
                return ret
            }

            res.end = function (this: any, ...args: any[]) {
                restore()
                if (delegated || this.getHeader?.("content-encoding") || this.headersSent) {
                    return origEnd.apply(this, args)
                }
                let ret: any
                compressionMw(req, this, () => {
                    ret = this.end.apply(this, args)
                })
                return ret
            }

            next()
        })
    }

    let vite: any

    if (isProduction) {
        // In production, serve built assets. Build manifests themselves are
        // loaded once at startup by ./manifestCache.js — handler reads from
        // that singleton instead of attaching them to every `req`.
        const buildPath = path.join(process.env.src_path!, process.env.BUILD_OUTPUT_PATH || "build")
        const publicPath = path.join(buildPath, "client", "assets")
        const publicAssetBase = `/${(process.env.PUBLIC_STATIC_ASSET_PATH || "/assets/")
            .replace(/^\/+|\/+$/g, "")
            .replace(/\/+/g, "/")}/client/assets`

        mountBuildFiles(app, buildPath, [
            {
                urlPath: "/catalyst-offline-manifest.json",
                fileName: "catalyst-offline-manifest.json",
                headers: { "cache-control": "no-store" },
            },
            {
                urlPath: "/catalyst-sw.js",
                fileName: "catalyst-sw.js",
                headers: {
                    "cache-control": "no-cache",
                    "service-worker-allowed": "/",
                },
            },
            {
                urlPath: "/offline.html",
                fileName: "offline.html",
                headers: { "cache-control": "no-cache" },
            },
        ])

        // Serve static assets — prefers pre-compressed .br / .gz files generated at build time
        app.use(
            publicAssetBase,
            expressStaticGzip(publicPath, {
                enableBrotli: true,
                orderPreference: ["br", "gz"],
                serveStatic: {
                    maxAge: "1y",
                    etag: true,
                    lastModified: true,
                },
            })
        )
    } else {
        // Only development needs Vite. Production loads the built renderer.
        const { createServer: createViteServer } = await import("vite")
        vite = await createViteServer({
            configFile: "./dist/vite/vite.config.js",
            server: {
                middlewareMode: true,
            },
            appType: "custom",
            root: process.env.src_path,
        })

        fixStacktrace = (error: any) => vite.ssrFixStacktrace(error)

        // Expose Vite's resolved base to the SSR renderer so the URLs it injects
        // (client entry, react-refresh preamble) match the path Vite serves under.
        // Vite normalizes base with a trailing slash; trim it for clean URL joins.
        process.env.APP_MOUNT_PATH = toMountPathPrefix(vite.config.base)

        app.use(vite.middlewares)
    }

    // In production, resolve the render module once at startup so the ESM
    // loader and lazy-chunk cache are not re-entered on every request.
    let productionRender: any
    if (isProduction) {
        const serverPath = path.join(
            process.env.src_path!,
            process.env.BUILD_OUTPUT_PATH || "build",
            "server",
            "server.js"
        )
        if (fs.existsSync(serverPath)) {
            productionRender = await importFile(serverPath)
        } else {
            const rendererPath = path.join(
                process.env.src_path!,
                process.env.BUILD_OUTPUT_PATH || "build",
                "server",
                "index.js"
            )
            productionRender = await importFile(rendererPath)
        }
    }

    app.use(botDetectionMiddleware)

    if (isProduction) {
        const prodHandler = productionRender && productionRender.default
        // Keep "*" so Express sets req.baseUrl to the matched pathname and req.path to "/"
        // (apps such as 1mg_web's Lab Test PDP check req.baseUrl for canonical URL redirects).
        app.use("*", (req: any, res: any, next: any) => {
            if (!prodHandler) {
                console.error("Renderer not found or invalid")
                res.status(500).send("Error loading renderer")
                return
            }
            try {
                const result = prodHandler(req, res, next)
                if (result && typeof result.catch === "function") {
                    result.catch((err: any) => {
                        reportRuntimeError({ error: err, scope: `${req.method} ${req.originalUrl}` })
                        if (!res.headersSent) res.status(500).send("Internal Server Error")
                    })
                }
            } catch (err: any) {
                reportRuntimeError({ error: err, scope: `${req.method} ${req.originalUrl}` })
                if (!res.headersSent) res.status(500).send("Internal Server Error")
            }
        })
    } else {
        app.use("*", async (req: any, res: any, next: any) => {
            try {
                // In development, load through Vite SSR per-request to support HMR
                const rendererPath = path.join(__dirname, "./renderer/index.js")
                const render = await vite.ssrLoadModule(rendererPath)

                // Render your app
                if (render && render.default) {
                    await render.default(req, res, next)
                } else {
                    console.error("Renderer not found or invalid")
                    res.status(500).send("Error loading renderer")
                }
            } catch (err: any) {
                // Reached when the renderer itself fails to load or throws before
                // its own error handling -- e.g. a syntax error in an app module.
                reportRuntimeError({ error: err, scope: `${req.method} ${req.originalUrl}` })
                if (!res.headersSent) res.status(500).send("Internal Server Error")
            }
        })
    }

    // Express 4 never hands a bind failure to the listen callback: the
    // http.Server emits it. Unhandled, an address this machine does not have
    // (EADDRNOTAVAIL) left a raw uncaught exception and a server that never
    // listened. Report it, then exit. Only until the server listens: a later
    // error goes to the uncaughtException handler as before.
    const onListenError = (error: any) => {
        const known = hintFor(error.message)
        process.stderr.write(
            diagnostic({
                message: `Could not start the server: ${error.message}`,
                scope: process.env.NODE_ENV === "development" ? "dev server" : "server",
                hint: known?.hint,
                docs: known?.docs,
            })
        )
        safeCall(onServerError)
        process.exit(1)
    }

    const server = app.listen({ port, host }, () => {
        server.removeListener("error", onListenError)
        const { NODE_SERVER_HOSTNAME, NODE_SERVER_PORT } = process.env

        const isDev = process.env.NODE_ENV === "development"

        // Reached from the listen callback, so this means a port was bound --
        // it says nothing about whether anything compiled. Claiming a
        // successful compile here was an outright lie when the bundle failed.
        const elapsed = Date.now() - serverStartedAt

        // Fence the banner so the wrapper can forward it verbatim instead of
        // guessing from its text -- colour codes made pattern-matching the
        // lines unreliable, and the guesswork mis-filed the rule and the URL.
        const wrapped = process.env.CATALYST_WRAPPED === "1"
        if (wrapped) process.stdout.write(`${BANNER_START}\n`)
        // The dev server runs Vite, so it names the one it runs on. `serve` runs a finished build.
        const mode = isDev ? (isVite8() ? "development, vite 8" : "development") : "production"
        process.stdout.write(header(`catalyst ${isDev ? "start" : "serve"}`, mode))
        console.log(`${GUTTER}${t.ok(glyph.done)} Ready in ${t.bold(duration(elapsed))}\n`)

        // An app can bind to a LAN address rather than localhost, in which case
        // "Local" and "Network" would print the same URL twice. Show the bound
        // address as Local, and only offer a Network line when it differs.
        const boundHost = NODE_SERVER_HOSTNAME || "localhost"
        console.log(row("Local", t.accent(`http://${boundHost}:${NODE_SERVER_PORT}`)))

        const lan = lanAddress()
        const reachableEverywhere = boundHost === "0.0.0.0" || boundHost === "::"
        if (lan && lan !== boundHost && (reachableEverywhere || boundHost === "localhost")) {
            console.log(row("Network", t.dim(`http://${lan}:${NODE_SERVER_PORT}`)))
        }

        // The next-step line is the one thing to act on, so it is handed to the
        // wrapper fenced rather than printed here -- the wrapper prints it after
        // any notices, which would otherwise bury it.
        process.stdout.write(
            `${wrapped ? NEXT_STEP : ""}${GUTTER}${t.dim(isDev ? "Watching for changes. " : "Serving ")}` +
                `${isDev ? "" : t.accent(`${process.env.BUILD_OUTPUT_PATH || "build"}/`)}` +
                `${t.dim(isDev ? "Press Ctrl+C to stop." : ". Press Ctrl+C to stop.")}\n`
        )
        if (wrapped) process.stdout.write(`${BANNER_END}\n`)
    })
    server.once("error", onListenError)
}

createServer().catch((err: any) => {
    console.error(err?.stack || err)
    process.exit(1)
})
