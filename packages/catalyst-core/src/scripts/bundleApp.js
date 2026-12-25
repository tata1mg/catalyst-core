import fs from "fs"
import path from "path"
import { createRequire, register } from "module"
import { fileURLToPath } from "url"
import { runStaticPreflightOrExit } from "./preflight.js"
import { isVite8, resolveViteToolchainOrExit } from "../vite/toolchain.js"

// `node bundleApp.js <outDir>`, run from the app root by native/buildAndroid/bundle.js.
//
// Builds an app with WEBVIEW_CONFIG.bundled into a folder that needs no server:
// index.html, the client bundle under assets/ and the files in public/. The page
// starts empty and renders on the phone, the way it does after a client navigation.

const catalystRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const { appRoot } = createRequire(import.meta.url)("../cli/platform.js")

/** The exit code for pages that cannot work without a server; the last line names them as JSON. */
const EXIT_NEEDS_SERVER = 3

/** Files in public/ that are for the native project, not for the web app. */
const NATIVE_PUBLIC_FILES = new Set(["android", "ios", "offline.html", "splashscreen.html"])

const CLIENT = "\0catalyst-bundled-react-dom-client"

/**
 * The app's client/index.js hydrates the page a server rendered. Here the page is
 * empty, which React reports as a mismatch, so hydrateRoot renders from scratch
 * when there is nothing to hydrate. The app's code stays as it is.
 */
const mountPlugin = {
    name: "catalyst-bundled-mount",
    enforce: "pre",
    resolveId(id, importer) {
        const fromApp = importer && importer !== CLIENT && !/[\\/]node_modules[\\/]/.test(importer)
        return id === "react-dom/client" && fromApp ? CLIENT : null
    },
    load(id) {
        if (id !== CLIENT) return null
        return `import { createRoot, hydrateRoot as hydrate } from "react-dom/client"
export { createRoot }
export function hydrateRoot(container, children, options) {
    if (container.hasChildNodes()) return hydrate(container, children, options)
    const root = createRoot(container, options)
    root.render(children)
    return root
}`
    },
}

/** The environment `catalyst build` gives its client bundle, with every file at the app's own address. */
function setEnvironment(appDir, outDir) {
    const { name } = JSON.parse(fs.readFileSync(path.join(appDir, "package.json"), "utf8"))
    const env = {
        src_path: appDir,
        NODE_ENV: "production",
        VITE_BUILD_MODE: "true",
        APPLICATION: name || "catalyst_app",
        PUBLIC_STATIC_ASSET_URL: "",
        PUBLIC_STATIC_ASSET_PATH: "/assets/",
        BUILD_OUTPUT_PATH: path.relative(appDir, path.join(outDir, "assets")),
        // The snapshots are copies of pages from a server.
        OFFLINE_SNAPSHOTS_ENABLE: "false",
    }
    Object.assign(process.env, env, {
        // These win over config/config.json.
        filterKeys: JSON.stringify(Object.keys(env)),
        CATALYST_VITE_CACHE_ID: "client",
        CATALYST_NO_HMR: "true",
    })
}

/** Paths of the pages whose data only a server can load: a serverFetcher with no clientFetcher. */
async function pagesThatNeedServer(routes, base = "") {
    const found = []
    for (const route of Array.isArray(routes) ? routes : []) {
        const at = `/${base}/${route.path ?? ""}`.replace(/\/+/g, "/").replace(/(.)\/$/, "$1")
        const page = (await route.component?.load?.())?.default
        if (page?.serverFetcher && !page.clientFetcher) found.push(at)
        found.push(...(await pagesThatNeedServer(route.children, at)))
    }
    return found
}

/** The entry's stylesheets and scripts from the client build, as <head> elements. */
function entryElements(manifest, h) {
    const entry = Object.values(manifest).find((chunk) => chunk.isEntry)
    const styles = new Set()
    const imports = new Set()
    const visit = (chunk) => {
        for (const file of chunk.css ?? []) styles.add(file)
        for (const key of chunk.imports ?? []) {
            if (imports.has(manifest[key].file)) continue
            imports.add(manifest[key].file)
            visit(manifest[key])
        }
    }
    visit(entry)
    const url = (file) => `/assets/${file}`
    return [
        ...[...styles].map((file) => h("link", { key: file, rel: "stylesheet", href: url(file) })),
        ...[...imports].map((file) => h("link", { key: file, rel: "modulepreload", href: url(file) })),
        h("script", { key: entry.file, type: "module", src: url(entry.file) }),
    ]
}

/** index.html from the app's own server/document.js, with an empty page in it. */
async function renderIndexHtml(Document, manifest, appDir) {
    // The app's React: the copy its document.js and catalyst-core's Head and Body use.
    const appRequire = createRequire(path.join(appDir, "package.json"))
    const { createElement: h } = appRequire("react")
    const { renderToStaticMarkup } = appRequire("react-dom/server")
    const props = {
        jsScripts: entryElements(manifest, h),
        metaTags: [],
        isBot: false,
        jsx: h("div", { id: "app" }),
        initialState: {},
        fetcherData: {},
        statusCode: 200,
        nativeWebView: true,
        lang: "en",
    }
    if (Document) return `<!DOCTYPE html>${renderToStaticMarkup(h(Document, props))}`
    // The default export is optional; this is what the server renders without one.
    const { Head, Body } = await import("../index.jsx")
    const page = h("html", { lang: props.lang }, h(Head, props), h(Body, props))
    return `<!DOCTYPE html>${renderToStaticMarkup(page)}`
}

async function bundleApp(appDir, outDir) {
    setEnvironment(appDir, outDir)
    // dist/ has .jsx files, which Node loads only with this.
    register(new URL("../vite/node-loader.mjs", import.meta.url))
    // Where `catalyst build` runs Vite, so both builds resolve files the same way.
    process.chdir(catalystRoot)
    const { build, createServer } = await import("vite")

    const server = await createServer({
        configFile: path.join(catalystRoot, "dist/vite/vite.config.js"),
        root: appDir,
        appType: "custom",
        logLevel: "error",
        server: { middlewareMode: true, hmr: false, ws: false },
        optimizeDeps: { noDiscovery: true },
    })
    try {
        const routes = await server.ssrLoadModule(path.join(appDir, "src/js/routes/utils.js"))
        const needServer = await pagesThatNeedServer(routes.getRoutes?.())
        if (needServer.length) {
            console.log(JSON.stringify(needServer))
            return EXIT_NEEDS_SERVER
        }
        const document = await server.ssrLoadModule(path.join(appDir, "server/document.js"))

        fs.rmSync(outDir, { recursive: true, force: true })
        await build({
            configFile: path.join(catalystRoot, "dist/vite/vite.config.client.js"),
            plugins: [mountPlugin],
            logLevel: "warn",
        })
        const assetsDir = path.join(outDir, "assets")
        const manifest = JSON.parse(fs.readFileSync(path.join(assetsDir, ".vite/manifest.json"), "utf8"))
        // What is left beside client/ describes the build to a server.
        for (const name of fs.readdirSync(assetsDir)) {
            if (name !== "client") fs.rmSync(path.join(assetsDir, name), { recursive: true, force: true })
        }

        const publicDir = path.join(appDir, "public")
        for (const name of fs.existsSync(publicDir) ? fs.readdirSync(publicDir) : []) {
            if (NATIVE_PUBLIC_FILES.has(name)) continue
            fs.cpSync(path.join(publicDir, name), path.join(outDir, name), { recursive: true })
        }
        const html = await renderIndexHtml(document.default, manifest, appDir)
        fs.writeFileSync(path.join(outDir, "index.html"), html)
        return 0
    } finally {
        await server.close()
    }
}

runStaticPreflightOrExit()
resolveViteToolchainOrExit()
// Vite 8 keys its manifest by real path.
const appDir = isVite8() ? fs.realpathSync(appRoot()) : appRoot()
bundleApp(appDir, path.resolve(appDir, process.argv[2])).then(
    (code) => process.exit(code),
    (error) => {
        // Vite's own words for a failed build, which cli/buildErrors.js reads.
        console.error(`error during build:\n${error?.stack || error}`)
        process.exit(1)
    }
)
