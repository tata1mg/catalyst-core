/* global Bun */
// Bun's counterpart to node-loader.mjs, loaded with `bun --preload`.
//
// Bun accepts Node's module.register() but never calls the hooks, so
// node-loader.mjs does nothing there. Bun already does most of that loader's
// work natively (JSX in .js files, extensionless and directory imports,
// CommonJS/ESM interop), so this plugin covers only the two gaps:
//
//   1. `_moduleAliases` from the app's and catalyst-core's package.json.
//   2. A relative `./x.js` import whose file is really `./x.jsx` (or .mjs/.cjs),
//      the webpack-style extension swap that node-loader.mjs also does.
//
// The relative hook acts only when Bun's own resolver cannot find the file,
// so it never changes what an import Bun resolves means. Both hooks keep a
// `?query` (e.g. `?raw`). A `#` is part of the file name, as it is for Bun.

import { dirname, join, resolve as resolvePath } from "path"
import { statSync } from "fs"
import { getModuleAliases } from "./moduleAliases.js"
import { isDependencyPath } from "./dependencyPath.mjs"
import { resolveWithExtensions } from "./resolveWithExtensions.mjs"

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
const isFile = (path) => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false

/**
 * Splits `./x.js?raw` into `["./x.js", "?raw"]`: only the path part is a file.
 * Not at `#`: Bun reads it as part of the file name (`./file#1.js`), and an
 * alias may start with it (`#internal`).
 */
function splitQuery(specifier) {
    const at = specifier.indexOf("?")
    return at === -1 ? [specifier, ""] : [specifier.slice(0, at), specifier.slice(at)]
}

/** What a missing relative `.js` import may really be, in node-loader.mjs's order. */
const JS_STAND_INS = [".jsx", ".mjs", ".cjs"]

/**
 * The alias map resolved to absolute paths, in the same order and with the
 * same app-relative resolution as node-loader.mjs.
 *
 * @param {string} appRoot
 * @returns {[string, string][]} alias name -> absolute path
 */
export function resolvedAliases(appRoot) {
    return Object.entries(getModuleAliases(appRoot))
        .filter(([, aliasPath]) => aliasPath && typeof aliasPath === "string")
        .map(([alias, aliasPath]) => [alias, resolvePath(appRoot, ...aliasPath.split("/"))])
}

/**
 * The file an aliased specifier points at, or null when no alias matches or
 * the target does not exist. The first matching alias that resolves wins,
 * as in node-loader.mjs.
 *
 * @param {string} specifier
 * @param {[string, string][]} aliases
 */
export function resolveAliasedSpecifier(specifier, aliases) {
    const [request, suffix] = splitQuery(specifier)
    for (const [alias, aliasPath] of aliases) {
        if (request !== alias && !request.startsWith(alias + "/")) continue
        const rest = request === alias ? "" : request.slice(alias.length + 1)
        // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - specifier comes from an import in the app's own source and aliasPath from its package.json, never from a request.
        const resolved = resolveWithExtensions(join(aliasPath, rest))
        if (resolved) return resolvePath(resolved) + suffix
    }
    return null
}

/**
 * The file a relative `.js` specifier points at when Bun cannot find it,
 * e.g. `./Button.js` written for `./Button.jsx`. Null for anything Bun
 * resolves itself (extensionless and directory imports, other extensions, an
 * existing file, .js mapped to .ts/.tsx or to `x.js.ts`), and for imports
 * from dependencies.
 *
 * @param {string} specifier
 * @param {string | undefined} importer - absolute path of the importing file
 * @param {(request: string, importer: string) => boolean} [resolvesNatively] - whether Bun's own resolver finds it; may throw
 */
export function resolveRelativeFallback(specifier, importer, resolvesNatively = () => false) {
    if (!importer || isDependencyPath(importer)) return null
    const [request, suffix] = splitQuery(specifier)
    if (!request.endsWith(".js")) return null
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - specifier comes from an import in the app's own source, importer from Bun's resolver, never from a request.
    const target = resolvePath(dirname(importer), request)
    // A directory named x.js may still resolve (x.js/index.js); Bun decides.
    if (isFile(target) || resolvesNatively(request, importer)) return null
    const base = target.slice(0, -".js".length)
    const standIn = JS_STAND_INS.map((ext) => base + ext).find(isFile)
    return standIn ? standIn + suffix : null
}

/**
 * Asks Bun's own resolver, from inside the plugin. Bun runs the plugin's hooks
 * again for that lookup, with the directory as the importer; `probing` makes
 * only that inner call stand aside. Only "not found" for this exact specifier
 * counts as missing: any other error (e.g. from another plugin) is rethrown.
 */
const probing = new Set()
const probeKey = (request, directory) => `${directory}\0${request}`
function bunResolvesNatively(request, importer) {
    const directory = dirname(importer)
    const key = probeKey(request, directory)
    probing.add(key)
    try {
        Bun.resolveSync(request, directory)
        return true
    } catch (error) {
        if (error?.code === "ERR_MODULE_NOT_FOUND" && error.specifier === request) return false
        throw error
    } finally {
        probing.delete(key)
    }
}

if (typeof Bun !== "undefined") {
    const aliases = resolvedAliases(process.env.src_path || process.cwd())

    Bun.plugin({
        name: "catalyst-module-resolution",
        setup(build) {
            if (aliases.length > 0) {
                const filter = new RegExp(
                    `^(?:${aliases.map(([alias]) => escapeRegExp(alias)).join("|")})(?:[/?]|$)`
                )
                build.onResolve({ filter }, (args) => {
                    const path = resolveAliasedSpecifier(args.path, aliases)
                    return path ? { path } : undefined
                })
            }
            build.onResolve({ filter: /^\.\.?\// }, (args) => {
                if (probing.has(probeKey(args.path, args.importer))) return undefined
                const path = resolveRelativeFallback(args.path, args.importer, bunResolvesNatively)
                return path ? { path } : undefined
            })
        },
    })
}
