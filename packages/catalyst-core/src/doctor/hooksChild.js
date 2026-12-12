// Loads the app's hook files the way the dev server does, in a process of its
// own because it runs the app's module code. Started by checks/hooksDeep.js
// with node-loader registered. Imports only: no hook is ever called.
// argv[2]: JSON [{id, file, exportName, loadedBy}] in HOOKS order.
// Replies over IPC with {id: {kind} | {error}}.
import path from "path"
import { fileURLToPath, pathToFileURL } from "url"

const here = path.dirname(fileURLToPath(import.meta.url))
const hooks = JSON.parse(process.argv[2])

for (const method of ["log", "info", "warn", "error", "debug"]) console[method] = () => {}

const kindOf = (value) => {
    if (typeof value === "function")
        return /^class\b/.test(Function.prototype.toString.call(value)) ? "class" : "function"
    if (value === undefined) return "undefined"
    return value ? "truthy" : "falsy"
}

const results = {}
async function load(hook, importer) {
    try {
        results[hook.id] = { kind: kindOf((await importer(hook.file))[hook.exportName]) }
    } catch (error) {
        results[hook.id] = { error: String(error?.message ?? error).split("\n")[0] }
    }
}
const loadedBy = (stage) => hooks.filter((hook) => hook.loadedBy === stage)
const nodeImport = (file) => import(pathToFileURL(file).href)

for (const hook of loadedBy("preServerInit")) await load(hook, nodeImport)

try {
    const { default: loadEnvironmentVariables } = await import("../scripts/loadEnvironmentVariables.js")
    await loadEnvironmentVariables()
} catch {
    // The config check reports a broken config.json; the hooks still load.
}

for (const hook of loadedBy("expressServer")) await load(hook, nodeImport)

const viteHooks = loadedBy("vite")
if (viteHooks.length) {
    const { createServer } = await import("vite")
    process.env.CATALYST_NO_HMR = "true"
    const vite = await createServer({
        configFile: path.join(here, "../vite/vite.config.js"),
        root: process.env.src_path,
        appType: "custom",
        logLevel: "silent",
        server: { middlewareMode: true, hmr: false },
        optimizeDeps: { noDiscovery: true },
    })
    try {
        for (const hook of viteHooks) await load(hook, (file) => vite.ssrLoadModule(file))
    } finally {
        await vite.close()
    }
}

process.send(results, () => process.exit(0))
