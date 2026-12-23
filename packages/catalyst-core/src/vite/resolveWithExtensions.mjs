// Extension and index-file resolution shared by node-loader.mjs (Node) and
// bun-loader.mjs (Bun), so both runtimes resolve app imports the same way.

import { join, extname } from "path"
import { existsSync, statSync } from "fs"

/**
 * Try to resolve a path by applying common JS/TS/ESM extensions and index fallbacks.
 * This brings resolution closer to webpack-style behavior for extensionless imports.
 */
export function resolveWithExtensions(basePath) {
    // Exact match — but only if it's a file, not a directory
    if (existsSync(basePath) && statSync(basePath).isFile()) {
        return basePath
    }

    const extensions = [".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".scss"]

    // Try with common extensions (for extensionless imports)
    for (const ext of extensions) {
        const candidate = `${basePath}${ext}`
        if (existsSync(candidate)) {
            return candidate
        }
    }

    // Try replacing the existing extension (e.g. .js → .jsx, .ts → .tsx)
    // This handles webpack-style resolution where .js imports can resolve to .jsx files
    const currentExt = extname(basePath)
    if (currentExt) {
        const withoutExt = basePath.slice(0, -currentExt.length)
        for (const ext of extensions) {
            if (ext === currentExt) continue
            const candidate = `${withoutExt}${ext}`
            if (existsSync(candidate)) {
                return candidate
            }
        }
    }

    // Try index files inside a directory
    for (const ext of extensions) {
        // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - basePath is derived from module import specifiers resolved by the module loader itself, never from a request.
        const candidate = join(basePath, `index${ext}`)
        if (existsSync(candidate)) {
            return candidate
        }
    }

    return null
}
