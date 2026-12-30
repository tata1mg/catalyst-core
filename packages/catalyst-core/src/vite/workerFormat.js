import fs from "node:fs"
import path from "node:path"

/** The folder that the server serves in production. Everything the browser loads has to be in it. */
const output = {
    entryFileNames: "client/assets/[name]-[hash].js",
    chunkFileNames: "client/assets/[name]-[hash].js",
    assetFileNames: "client/assets/[name]-[hash][extname]",
}

/**
 * Where a build puts web workers, and in which format. Vite builds each worker on its own and doesn't
 * use the names from `build.rollupOptions` for it, so without this a worker ends up in `build/assets`,
 * which nobody serves. The device image engine uses module workers with split imports.
 * @param {string} appRoot
 * @returns {{ worker: { format?: "es", rollupOptions: { output: typeof output } } }}
 */
export function resolveWorkerOptions(appRoot) {
    const worker = { rollupOptions: { output } }
    try {
        const manifest = JSON.parse(fs.readFileSync(path.join(appRoot, "package.json"), "utf8"))
        const hasDeviceImageEngine = ["dependencies", "devDependencies", "optionalDependencies"].some((field) =>
            Object.hasOwn(manifest[field] ?? {}, "web-txt2img")
        )
        if (hasDeviceImageEngine) return { worker: { ...worker, format: "es" } }
    } catch {
        // A missing or unreadable manifest leaves Vite's default intact.
    }
    return { worker }
}
