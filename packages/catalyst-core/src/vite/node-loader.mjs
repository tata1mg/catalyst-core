import { fileURLToPath, pathToFileURL } from "url"
import { dirname, resolve as resolvePath, join, extname } from "path"
import { readFileSync, existsSync, statSync } from "fs"
import { createRequire } from "module"
import { transformSync } from "esbuild"
import { getModuleAliases } from "./moduleAliases.js"
import { isVite8 } from "./toolchain.js"

// Vite 8 is opt-in (see toolchain.js). In that mode the loader transforms with
// Oxc from the Vite 8 toolchain; otherwise with esbuild, as it always has.
const useOxc = isVite8()

// The folder the CLI pinned `vite` to for this process, if any. Every import
// of `vite` or `@vitejs/plugin-react` resolves from there -- including the
// ones inside shared plugins such as vite-plugin-svgr, which runs
// `import("vite")` from its own folder -- so one Vite copy runs per process.
const toolchainParentURL = process.env.CATALYST_VITE_FROM
    ? pathToFileURL(join(process.env.CATALYST_VITE_FROM, "noop.js")).href
    : null
const TOOLCHAIN_SPECIFIER = /^(?:vite|@vitejs\/plugin-react)(?:\/|$)/

// Vite 8's own parseSync/transformWithOxc, loaded on first use. The loader's
// own imports do not pass through its resolve hook, so this resolves from
// the pinned folder explicitly.
let vite8Api = null
async function loadVite8Api() {
    if (!vite8Api) {
        const entry = createRequire(join(process.env.CATALYST_VITE_FROM, "noop.js")).resolve("vite")
        vite8Api = await import(pathToFileURL(entry).href)
    }
    return vite8Api
}

// Cache for loaded aliases
let aliasCache = null

/**
 * Load and resolve module aliases from both the consuming app and catalyst-core
 */
function loadAliases() {
    if (aliasCache) {
        return aliasCache
    }

    const appRoot = process.env.src_path || process.cwd()

    const allAliases = getModuleAliases(appRoot)

    // Convert aliases to resolved paths
    aliasCache = {}
    for (const [alias, aliasPath] of Object.entries(allAliases)) {
        if (aliasPath && typeof aliasPath === "string") {
            try {
                // All aliases resolve relative to consuming project root (src_path)
                const resolvedPath = resolvePath(appRoot, ...aliasPath.split("/"))
                aliasCache[alias] = resolvedPath
            } catch (error) {
                // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring - alias is a key from the developer's own package.json _moduleAliases config, not attacker-controlled; console.warn here does no printf-style substitution.
                console.warn(`Failed to resolve alias ${alias}:`, error.message)
            }
        }
    }

    return aliasCache
}

/**
 * Try to resolve a path by applying common JS/TS/ESM extensions and index fallbacks.
 * This brings resolution closer to webpack-style behavior for extensionless imports.
 */
function resolveWithExtensions(basePath) {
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
        // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - basePath is derived from module import specifiers resolved by the Node loader itself, never from a request.
        const candidate = join(basePath, `index${ext}`)
        if (existsSync(candidate)) {
            return candidate
        }
    }

    return null
}

/**
 * Resolve an import specifier using aliases
 */
function resolveAlias(specifier, parentURL) {
    const aliases = loadAliases()

    // Check if specifier starts with any alias
    for (const [alias, aliasPath] of Object.entries(aliases)) {
        if (specifier.startsWith(alias + "/") || specifier === alias) {
            const remainingPath = specifier === alias ? "" : specifier.slice(alias.length + 1)
            // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - specifier comes from an ES module import statement in the app's own source code, and aliasPath from the developer's package.json config, never from a request.
            const rawResolvedPath = join(aliasPath, remainingPath)
            const finalResolvedPath = resolveWithExtensions(rawResolvedPath)

            if (finalResolvedPath) {
                // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - finalResolvedPath is derived from the same alias/import resolution above, not request input.
                return resolvePath(finalResolvedPath)
            }
        }
    }

    return null
}

/**
 * Try to resolve a relative specifier by computing the absolute path from the
 * parent module and running it through extension / index resolution.
 */
function resolveRelative(specifier, parentURL) {
    if (!parentURL) return null
    try {
        const parentPath = fileURLToPath(parentURL)
        const parentDir = dirname(parentPath)
        // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - specifier comes from an ES module import statement in the app's own source code, parentURL from the module loader itself, never from a request.
        const absolutePath = resolvePath(parentDir, specifier)
        return resolveWithExtensions(absolutePath)
    } catch {
        return null
    }
}

/**
 * Resolve a bare specifier (e.g. "@tata1mg/synapse/utils") using CJS resolution
 * rules via createRequire. CJS require.resolve handles extensionless imports,
 * directory/index resolution, and package.json "main" fields automatically.
 */
function resolveBareSpecifier(specifier, parentURL) {
    if (!parentURL) return null
    try {
        const req = createRequire(parentURL)
        const resolved = req.resolve(specifier)
        return resolved
    } catch {
        return null
    }
}

/**
 * Node.js loader hook for resolving modules
 */
export async function resolve(specifier, context, defaultResolve) {
    if (toolchainParentURL && TOOLCHAIN_SPECIFIER.test(specifier)) {
        return defaultResolve(specifier, { ...context, parentURL: toolchainParentURL })
    }
    try {
        // 1. Try alias resolution first
        const aliasResolved = resolveAlias(specifier, context.parentURL)
        if (aliasResolved) {
            const fileURL = pathToFileURL(aliasResolved).href
            const ext = extname(aliasResolved)
            // Node's default resolver can't handle .jsx/.tsx — shortCircuit directly
            if (ext === ".jsx" || ext === ".tsx") {
                return { url: fileURL, shortCircuit: true }
            }
            return await defaultResolve(fileURL, context)
        }

        // 2. For relative imports, try extension / directory index resolution
        //    before handing off to Node's strict ESM resolver.
        if (specifier.startsWith("./") || specifier.startsWith("../")) {
            const resolved = resolveRelative(specifier, context.parentURL)
            if (resolved) {
                return {
                    url: pathToFileURL(resolved).href,
                    shortCircuit: true,
                }
            }
        }

        // 3. Default resolver
        return await defaultResolve(specifier, context)
    } catch (error) {
        if (error.code === "ERR_UNSUPPORTED_DIR_IMPORT" || error.code === "ERR_MODULE_NOT_FOUND") {
            // 4a. For relative imports, retry with extension / directory resolution
            if (specifier.startsWith("./") || specifier.startsWith("../")) {
                const resolved = resolveRelative(specifier, context.parentURL)
                if (resolved) {
                    return {
                        url: pathToFileURL(resolved).href,
                        shortCircuit: true,
                    }
                }
            }

            // 4b. For bare specifiers (node_modules), fall back to CJS require.resolve
            const cjsResolved = resolveBareSpecifier(specifier, context.parentURL)
            if (cjsResolved) {
                return {
                    url: pathToFileURL(cjsResolved).href,
                    shortCircuit: true,
                }
            }
        }
        throw error
    }
}

/**
 * Walk up from a directory to find the nearest package.json and return its parsed content.
 */
function findNearestPackageType(dir) {
    while (dir !== dirname(dir)) {
        // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - dir is walked up from the module's own filesystem location via dirname(), never from a request; "package.json" is a hardcoded literal.
        const pkgPath = join(dir, "package.json")
        if (existsSync(pkgPath)) {
            try {
                const pkg = JSON.parse(readFileSync(pkgPath, "utf8"))
                return pkg.type || "commonjs"
            } catch {
                return "commonjs"
            }
        }
        dir = dirname(dir)
    }
    return "commonjs"
}

/**
 * Check if a file is a CJS module based on extension and nearest package.json.
 */
function isCjsModule(filePath) {
    const ext = extname(filePath)
    if (ext === ".mjs") return false
    if (ext === ".cjs") return true
    return findNearestPackageType(dirname(filePath)) !== "module"
}

const VALID_IDENTIFIER_RE = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/
const JS_RESERVED = new Set([
    "break",
    "case",
    "catch",
    "continue",
    "debugger",
    "default",
    "delete",
    "do",
    "else",
    "finally",
    "for",
    "function",
    "if",
    "in",
    "instanceof",
    "new",
    "return",
    "switch",
    "this",
    "throw",
    "try",
    "typeof",
    "var",
    "void",
    "while",
    "with",
    "class",
    "const",
    "enum",
    "export",
    "extends",
    "import",
    "super",
    "implements",
    "interface",
    "let",
    "package",
    "private",
    "protected",
    "public",
    "static",
    "yield",
])

function isValidExportName(name) {
    return VALID_IDENTIFIER_RE.test(name) && !JS_RESERVED.has(name) && name !== "default"
}

// Loader-scoped require for discovering CJS exports
const loaderRequire = createRequire(import.meta.url)

const REQUIRE_CALL_PATTERN = /\brequire\s*\(/

/**
 * Decide whether a source file is really CommonJS by parsing it, not by
 * regex-matching the raw text.
 *
 * A regex like /module\.exports\b/ cannot tell code from text, so any file that
 * merely *mentions* module.exports inside a string, comment or template literal
 * was misclassified as CJS. When such a file was real ESM with its own
 * `export default`, the CJS shim appended a second one and Node failed the
 * module with "Duplicate export of 'default'". Docs sites hit this constantly:
 * a Markdown page documenting a CJS config compiles into a string literal in
 * the bundled ESM output. Do not reintroduce source-regex detection.
 *
 * esbuild parses properly and lowers CJS itself, so a file it wraps in its
 * __commonJS helper had no ESM syntax of its own — that is the CJS signal.
 *
 * Vite 8 (opt-in, `oxc` passed): the same rule read from Oxc's parse -- the
 * file has no ESM syntax of its own, and its code (not its comments or
 * strings) reads `module` or `exports` as a free identifier.
 */
function isCjsSource(source, filePath, oxc) {
    if (!oxc) {
        try {
            const { code } = transformSync(source, {
                loader: "jsx",
                format: "esm",
                sourcefile: filePath,
                target: "node20",
            })
            return /\bvar __commonJS =/.test(code)
        } catch {
            return false
        }
    }
    try {
        const { program, module, errors } = oxc.parseSync(filePath, source, { lang: "jsx" })
        if (errors.length || module.hasModuleSyntax) return false
        return readsCjsGlobal(program, null, null)
    } catch {
        return false
    }
}

const CJS_GLOBALS = new Set(["module", "exports"])

// `foo.module` and `{ exports: 1 }` name a property, not the CJS global.
function readsCjsGlobal(node, parent, key) {
    if (!node || typeof node !== "object") return false
    if (Array.isArray(node)) return node.some((child) => readsCjsGlobal(child, parent, key))
    if (node.type === "Identifier" && CJS_GLOBALS.has(node.name)) {
        const isPropertyName =
            parent &&
            !parent.computed &&
            ((parent.type === "MemberExpression" && key === "property") ||
                (parent.type === "Property" && key === "key"))
        if (!isPropertyName) return true
    }
    for (const childKey in node) {
        if (childKey === "type") continue
        const child = node[childKey]
        if (child && typeof child === "object" && readsCjsGlobal(child, node, childKey)) return true
    }
    return false
}

// JSX (classic React.createElement calls) to ESM Node can run: esbuild by
// default, Oxc with the same output shape under Vite 8.
async function toNodeEsm(code, filePath) {
    if (useOxc) {
        const { transformWithOxc } = await loadVite8Api()
        return transformWithOxc(code, filePath, {
            lang: "jsx",
            jsx: { runtime: "classic" },
            target: "node20",
        })
    }
    return transformSync(code, {
        loader: "jsx",
        format: "esm",
        sourcefile: filePath,
        target: "node20",
    })
}

// Shim __dirname and __filename for ESM app files (these globals only exist in CJS)
const createDirnameShim = (source) => {
    const hasFilename = /\b(?:const|let|var)\s+__filename\b/.test(source)
    const hasDirname = /\b(?:const|let|var)\s+__dirname\b/.test(source)
    if (hasFilename && hasDirname) return ""

    return [
        !hasFilename && `import { fileURLToPath as __node_loader_fileURLToPath } from "url";`,
        !hasDirname && `import { dirname as __node_loader_dirname } from "path";`,
        !hasFilename && `const __filename = __node_loader_fileURLToPath(import.meta.url);`,
        !hasDirname && `const __dirname = __node_loader_dirname(__filename);`,
    ]
        .filter(Boolean)
        .join("\n")
}

// Shim require for ESM app files that still import legacy CJS dependencies.
const createRequireShim = (source) => {
    if (!REQUIRE_CALL_PATTERN.test(source)) return ""
    if (/\b(?:const|let|var)\s+require\b/.test(source) || /\bfunction\s+require\b/.test(source)) return ""

    return [
        `import { createRequire as __node_loader_createRequire } from "module";`,
        `const require = __node_loader_createRequire(import.meta.url);`,
    ].join("\n")
}

/**
 * Generate an ESM wrapper for a CJS file using createRequire.
 * Discovers named exports by executing the module via require().
 */
function generateCjsWrapper(filePath, url) {
    const mod = loaderRequire(filePath)
    const exportNames = Object.keys(mod).filter(isValidExportName)

    return [
        `import { createRequire as __createRequire } from "module";`,
        `const __require = __createRequire(${JSON.stringify(url)});`,
        `const __mod = __require(${JSON.stringify(filePath)});`,
        `export default __mod;`,
        ...exportNames.map((name) => `export const ${name} = __mod[${JSON.stringify(name)}];`),
    ].join("\n")
}

/**
 * Node.js loader hook for transforming source code.
 * - Wraps CJS modules (node_modules and app files) as ESM so named imports work.
 * - Transpiles JSX in .js/.js app files so Node can execute them.
 */
export async function load(url, context, defaultLoad) {
    // Only transform file:// URLs (skip node: builtins, data: urls, etc.)
    if (!url.startsWith("file://")) {
        return defaultLoad(url, context)
    }

    const filePath = fileURLToPath(url)
    const ext = extname(filePath)

    if (ext !== ".js" && ext !== ".jsx" && ext !== ".cjs") {
        return defaultLoad(url, context)
    }

    const isNodeModule = filePath.includes("/node_modules/")

    // --- CJS detection and wrapping ---
    // For node_modules: check via package.json "type" field
    // For app files: check source content (because package.json may say "module"
    //                but the file may still use CJS syntax during migration)
    if (ext === ".cjs" || (isNodeModule && isCjsModule(filePath))) {
        try {
            const source = generateCjsWrapper(filePath, url)
            return { format: "module", source, shortCircuit: true }
        } catch {
            return defaultLoad(url, context)
        }
    }

    // For non-node_modules .js/.js files, read source to detect CJS or JSX
    if (!isNodeModule) {
        const source = readFileSync(filePath, "utf8")

        // If source uses CJS module.exports/exports, wrap it in an ESM shim.
        // We can't use createRequire here because the file lives in a "type":"module"
        // package — Node's CJS require refuses to load it. Instead, we wrap the
        // source inline so that `module.exports` becomes the default export.
        if (isCjsSource(source, filePath, useOxc ? await loadVite8Api() : null)) {
            const shimmed = [
                createRequireShim(source),
                createDirnameShim(source),
                `var module = { exports: {} };`,
                `var exports = module.exports;`,
                source,
                `export default module.exports;`,
            ].join("\n")

            // Transform in case the CJS file also has JSX
            try {
                const result = await toNodeEsm(shimmed, filePath)
                return { format: "module", source: result.code, shortCircuit: true }
            } catch {
                // If the transform fails, return the shimmed source as-is
                return { format: "module", source: shimmed, shortCircuit: true }
            }
        }

        // ESM app files: prepend __dirname/__filename shim + JSX transform
        {
            const transformed = `${createRequireShim(source)}\n${createDirnameShim(source)}\n${source}`
            try {
                const result = await toNodeEsm(transformed, filePath)
                return {
                    format: "module",
                    source: result.code,
                    shortCircuit: true,
                }
            } catch {
                // If the transform fails, return with just the shim
                return { format: "module", source: transformed, shortCircuit: true }
            }
        }
    }

    // .jsx files in node_modules still need a JSX transform
    // since Node.js cannot natively handle the .jsx extension
    if (ext === ".jsx") {
        const source = readFileSync(filePath, "utf8")
        try {
            const result = await toNodeEsm(source, filePath)
            return { format: "module", source: result.code, shortCircuit: true }
        } catch {
            return { format: "module", source, shortCircuit: true }
        }
    }

    return defaultLoad(url, context)
}
