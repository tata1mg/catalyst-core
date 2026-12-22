import fs from "fs"
import path from "path"
import { createServer as createViteServer } from "vite"
import { fileURLToPath } from "url"
import { resolveBuildOutputDir, writeOfflineManifestFiles } from "./offlineManifestFiles.js"
import { isVite8 } from "../vite/toolchain.js"

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

function toRoutePath(basePath, routePath, isIndex) {
    if (isIndex || routePath === undefined || routePath === null || routePath === "") {
        return basePath || "/"
    }

    const nextPath = String(routePath).startsWith("/") ? routePath : `${basePath}/${routePath}`
    return `/${nextPath}`.replace(/\/+/g, "/").replace(/\/$/, "") || "/"
}

function routeRegex(pattern, exact = false) {
    if (pattern === "*" || pattern === "/*") return "^/.*$"
    if (pattern === "/") return exact ? "^/$" : "^/.*$"

    const parts = pattern.split("/").filter(Boolean)
    const regex = parts
        .map((part) => {
            if (part === "*") return ".*"
            if (part.startsWith(":")) return "[^/]+"
            return part.replace(/[|\\{}()[\]^$+?.]/g, "\\$&")
        })
        .join("/")

    return exact ? `^/${regex}$` : `^/${regex}(?:/.*)?$`
}

export function collectOfflineRoutes(routes, basePath = "", parentOffline = false, result = []) {
    for (const route of Array.isArray(routes) ? routes : []) {
        if (!route || typeof route !== "object") continue

        const offline = Object.prototype.hasOwnProperty.call(route, "offline")
            ? route.offline === true
            : parentOffline
        const isIndexRoute = route.index === true || route.path === ""
        const pattern = toRoutePath(basePath, route.path, isIndexRoute)
        const regex = routeRegex(pattern, isIndexRoute)

        if (offline && !result.some((item) => item.pattern === pattern && item.regex === regex)) {
            result.push({ pattern, regex })
        }

        collectOfflineRoutes(route.children, pattern, offline, result)
    }

    return result
}

async function loadAppRoutes(appRoot) {
    // Tell the shared dev config to disable HMR too. Middleware mode skips
    // the HTTP listener and hmr:false disables HMR. Only Vite 8 also skips
    // the separate WebSocket listener, preserving the Vite 6 server options.
    const vite8 = isVite8()
    const previousNoHmr = process.env.CATALYST_NO_HMR
    process.env.CATALYST_NO_HMR = "true"

    let vite
    try {
        vite = await createViteServer({
            configFile: path.resolve(__dirname, "../vite/vite.config.js"),
            root: appRoot,
            appType: "custom",
            logLevel: "error",
            server: {
                middlewareMode: true,
                hmr: false,
                ...(vite8 ? { ws: false } : {}),
            },
            optimizeDeps: {
                noDiscovery: true,
            },
        })
        // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - appRoot is the app's own build root and the remainder is a hardcoded literal path, not request input.
        const routesModule = await vite.ssrLoadModule(path.join(appRoot, "src/js/routes/utils.js"))
        return typeof routesModule.getRoutes === "function" ? routesModule.getRoutes() : []
    } catch (error) {
        // Evaluated modules can have shifted stack positions. On Vite 8, remap
        // while the module graph is live, but never replace the original
        // failure. Vite 6 keeps printing the stack it printed before.
        try {
            if (vite8 && error instanceof Error) vite?.ssrFixStacktrace(error)
        } catch {
            // A missing or invalid source map cannot hide the cause.
        }
        throw error
    } finally {
        let closed = false
        try {
            if (vite) {
                await vite.close()
                closed = true
            }
        } finally {
            // Vite 6 restores this flag only if closing the server succeeded.
            if (vite8 || closed) {
                if (previousNoHmr === undefined) delete process.env.CATALYST_NO_HMR
                else process.env.CATALYST_NO_HMR = previousNoHmr
            }
        }
    }
}

function manifestBuildDir(appRoot) {
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - appRoot is the app's own build root and the remainder is a hardcoded literal path, not request input.
    const appConfig = JSON.parse(fs.readFileSync(path.join(appRoot, "config/config.json"), "utf8"))
    return resolveBuildOutputDir({ appRoot, env: process.env, appConfig })
}

export async function generateOfflineManifest() {
    const appRoot = process.env.src_path
    const buildDir = manifestBuildDir(appRoot)
    const routes = collectOfflineRoutes(await loadAppRoutes(appRoot))
    writeOfflineManifestFiles({ appRoot, buildDir, routes })
}

async function main() {
    if (!process.send || !isVite8()) return generateOfflineManifest()

    // The parent is the only publisher. Don't keep evaluating the app if it
    // goes away before receiving the result.
    const exitOnDisconnect = () => process.exit(1)
    process.once("disconnect", exitOnDisconnect)
    if (!process.connected) exitOnDisconnect()

    const appRoot = process.env.src_path
    const buildDir = manifestBuildDir(appRoot)
    const routes = collectOfflineRoutes(await loadAppRoutes(appRoot))
    await new Promise((resolve, reject) => {
        process.send({ type: "offline-manifest", routes, buildDir }, (error) =>
            error ? reject(error) : resolve()
        )
    })
    process.off("disconnect", exitOnDisconnect)
    if (process.connected) process.disconnect()
    process.exit(0)
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
    main().catch((error) => {
        console.error("Failed to generate Catalyst offline manifest:", error)
        process.exit(1)
    })
}
