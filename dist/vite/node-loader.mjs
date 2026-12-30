import { fileURLToPath, pathToFileURL } from "url"
import { dirname, resolve as resolvePath, join, extname } from "path"
import { readFileSync, existsSync, statSync } from "fs"
import { createRequire } from "module"
import { randomUUID } from "crypto"
import { getModuleAliases } from "./moduleAliases.js"
import { isVite8, requireFromVite } from "./toolchain.js"
import { isDependencyPath } from "./dependencyPath.mjs"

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

// The loader uses esbuild on both toolchains, not Vite 8's Oxc:
// - Oxc's parse has no scope information. `const module = {}` read as
//   CommonJS and the shim then redeclared `module` (#654).
// - Oxc can crash the whole process on a very long expression (#665), and
//   this loader also runs in `serve`.
//
// Vite 6 keeps the loader it had before Vite 8 support: the esbuild Vite 6
// itself depends on and the *Vite6 functions below. Vite 8 brings no esbuild,
// so it runs on catalyst-core's own (a dependency for that reason, #539).
// `serve` on a host that skipped devDependencies has no Vite to ask, so it
// takes the Vite 6 rules on catalyst-core's esbuild.
const VITE8 = (() => {
    try {
        return isVite8()
    } catch {
        return false
    }
})()
const { transformSync } = (() => {
    if (!VITE8) {
        try {
            return requireFromVite("esbuild")
        } catch {
            // No Vite installed: fall through to catalyst-core's esbuild.
        }
    }
    return loaderRequire("esbuild")
})()

// Vite 6: esbuild wraps a CJS file in its __commonJS helper.
function isCjsSourceVite6(source, filePath) {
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

// Probe only names present in the source that the legacy regexes missed.
function hasOwnTopLevelName(source, filePath, name) {
    return source.includes(name) && ownTopLevelNames(source, filePath, [name]).has(name)
}

// Vite 6: shim __dirname and __filename unless the source declares them.
const createDirnameShimVite6 = (source, filePath) => {
    const hasFilename =
        /\b(?:const|let|var)\s+__filename\b/.test(source) ||
        hasOwnTopLevelName(source, filePath, "__filename")
    const hasDirname =
        /\b(?:const|let|var)\s+__dirname\b/.test(source) || hasOwnTopLevelName(source, filePath, "__dirname")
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

// Vite 6: shim require unless the source declares it.
const createRequireShimVite6 = (source, filePath) => {
    if (!REQUIRE_CALL_PATTERN.test(source)) return ""
    if (/\b(?:const|let|var)\s+require\b/.test(source) || /\bfunction\s+require\b/.test(source)) return ""
    if (hasOwnTopLevelName(source, filePath, "require")) return ""

    return [
        `import { createRequire as __node_loader_createRequire } from "module";`,
        `const require = __node_loader_createRequire(import.meta.url);`,
    ].join("\n")
}

const CJS_PROBE_FILE = `node-loader-cjs-probe-${randomUUID()}.js`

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
 * When esbuild wraps a file as CommonJS, it uses the sourcefile as the quoted
 * key in the wrapper. A private name generated at startup tells us esbuild
 * added the wrapper; an ESM file's own bundled __commonJS helper can't match it.
 */
function isCjsSource(source) {
    try {
        const { code } = transformSync(source, {
            loader: "jsx",
            format: "esm",
            sourcefile: CJS_PROBE_FILE,
            target: "node20",
        })
        return code.includes(`"${CJS_PROBE_FILE}"`)
    } catch {
        return false
    }
}

// The shim names a file declares itself at its top level, by any kind of
// declaration: var/let/const (also later in a list or destructured), function,
// class or import. esbuild reports each one as a clash with a trial `let`. A
// name used only in a nested scope, a parameter, a string or a comment does
// not clash, so that file still gets the shim. Source regexes got both wrong:
// they missed `function __dirname` or `const { __dirname }` (the shim then
// redeclared it and the module failed) and matched `f(a, __dirname = 1)`.
function ownTopLevelNames(source, filePath, names) {
    const candidates = names.filter((name) => source.includes(name))
    if (!candidates.length) return new Set()
    try {
        transformSync(`${candidates.map((name) => `let ${name};`).join("\n")}\n${source}`, {
            loader: "jsx",
            format: "esm",
            sourcefile: filePath,
            target: "node20",
        })
        return new Set()
    } catch (error) {
        const texts = (error.errors || []).map((message) => message.text)
        return new Set(
            candidates.filter((name) => texts.includes(`The symbol "${name}" has already been declared`))
        )
    }
}

// Shim __dirname and __filename for ESM app files (these globals only exist in CJS).
// The shim uses `var`, so if esbuild cannot parse the file at all (the loader
// then hands Node the untransformed source) a `var` of the file's own still
// redeclares it instead of failing the module.
const createDirnameShim = (own) => {
    const hasFilename = own.has("__filename")
    const hasDirname = own.has("__dirname")
    if (hasFilename && hasDirname) return ""

    // __dirname reads import.meta.url, not __filename: that may be the file's own.
    return [
        `import { fileURLToPath as __node_loader_fileURLToPath } from "url";`,
        !hasDirname && `import { dirname as __node_loader_dirname } from "path";`,
        !hasFilename && `var __filename = __node_loader_fileURLToPath(import.meta.url);`,
        !hasDirname && `var __dirname = __node_loader_dirname(__node_loader_fileURLToPath(import.meta.url));`,
    ]
        .filter(Boolean)
        .join("\n")
}

// Shim require for ESM app files that still import legacy CJS dependencies.
const createRequireShim = (source, own) => {
    if (!REQUIRE_CALL_PATTERN.test(source)) return ""
    if (own.has("require")) return ""

    return [
        `import { createRequire as __node_loader_createRequire } from "module";`,
        `const require = __node_loader_createRequire(import.meta.url);`,
    ].join("\n")
}

/** Whether an app file is CommonJS, and the shims to prepend to it. */
function analyzeAppSource(source, filePath) {
    if (!VITE8) {
        return {
            cjs: isCjsSourceVite6(source, filePath),
            requireShim: createRequireShimVite6(source, filePath),
            dirnameShim: createDirnameShimVite6(source, filePath),
        }
    }
    const own = ownTopLevelNames(source, filePath, ["__filename", "__dirname", "require"])
    return {
        cjs: isCjsSource(source),
        requireShim: createRequireShim(source, own),
        dirnameShim: createDirnameShim(own),
    }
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

    const isNodeModule = isDependencyPath(filePath)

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
        const { cjs, requireShim, dirnameShim } = analyzeAppSource(source, filePath)

        // If source uses CJS module.exports/exports, wrap it in an ESM shim.
        // We can't use createRequire here because the file lives in a "type":"module"
        // package — Node's CJS require refuses to load it. Instead, we wrap the
        // source inline so that `module.exports` becomes the default export.
        if (cjs) {
            const shimmed = [
                requireShim,
                dirnameShim,
                `var module = { exports: {} };`,
                `var exports = module.exports;`,
                source,
                `export default module.exports;`,
            ].join("\n")

            // Run through esbuild in case the CJS file also has JSX
            try {
                const result = transformSync(shimmed, {
                    loader: "jsx",
                    format: "esm",
                    sourcefile: filePath,
                    target: "node20",
                })
                return { format: "module", source: result.code, shortCircuit: true }
            } catch {
                // If esbuild fails, return the shimmed source as-is
                return { format: "module", source: shimmed, shortCircuit: true }
            }
        }

        // ESM app files: prepend __dirname/__filename shim + JSX transform
        {
            const transformed = `${requireShim}\n${dirnameShim}\n${source}`
            try {
                const result = transformSync(transformed, {
                    loader: "jsx",
                    format: "esm",
                    sourcefile: filePath,
                    target: "node20",
                })
                return {
                    format: "module",
                    source: result.code,
                    shortCircuit: true,
                }
            } catch {
                // If esbuild fails, return with just the shim
                return { format: "module", source: transformed, shortCircuit: true }
            }
        }
    }

    // .jsx files in node_modules still need esbuild transformation
    // since Node.js cannot natively handle the .jsx extension
    if (ext === ".jsx") {
        const source = readFileSync(filePath, "utf8")
        try {
            const result = transformSync(source, {
                loader: "jsx",
                format: "esm",
                sourcefile: filePath,
                target: "node20",
            })
            return { format: "module", source: result.code, shortCircuit: true }
        } catch {
            return { format: "module", source, shortCircuit: true }
        }
    }

    return defaultLoad(url, context)
}
