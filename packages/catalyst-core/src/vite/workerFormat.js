import fs from "node:fs"
import path from "node:path"

/**
 * The device image engine uses module workers with split imports.
 * @param {string} appRoot
 * @returns {{ worker?: { format: "es" } }}
 */
export function resolveWorkerOptions(appRoot) {
    try {
        const manifest = JSON.parse(fs.readFileSync(path.join(appRoot, "package.json"), "utf8"))
        const hasDeviceImageEngine = ["dependencies", "devDependencies", "optionalDependencies"].some((field) =>
            Object.hasOwn(manifest[field] ?? {}, "web-txt2img")
        )
        if (hasDeviceImageEngine) return { worker: { format: "es" } }
    } catch {
        // A missing or unreadable manifest leaves Vite's default intact.
    }
    return {}
}
