import { readFileSync, readdirSync, writeFileSync } from "fs"
import path from "path"
import { createRequire } from "module"
import { validateConfigFile, validatePackageJson, validateModuleAlias } from "../server/utils/validator.js"
import { formatError, createError, ERROR_CODES } from "../errors/index.js"
import { resolveOutputMode, getDebugEnvInfo } from "./scriptUtils.js"

const requireCjs = createRequire(import.meta.url)
const { registryFailure } = requireCjs("../cli/diagnostic.js")
const { GUTTER, glyph, t } = requireCjs("../cli/theme.js")

/**
 * A registry error as the CLI shows it: the diagnostic block by default, the
 * registry's box under --verbose and --debug.
 * @param {import("../errors/index.js").CatalystError} err
 * @param {string} mode - "default" | "verbose" | "debug"
 * @param {{scope?: string}} [options]
 */
export function renderRegistryError(err, mode, { scope } = {}) {
    if (mode === "default") return registryFailure(err, { scope })
    return formatError(err, mode, mode === "debug" ? getDebugEnvInfo() : undefined)
}

// Static preflight — the file-based checks a developer's misconfiguration
// would trip. Runs in the parent CLI process (start.js / serve.js / build.js)
// BEFORE the server is spawned, so a bad config.json / package.json fails
// fast with a coded, doc-linked error instead of a raw ENOENT or SyntaxError
// deep in the boot sequence.
//
// The in-server hook validators (middleware / getRoutes / configureStore /
// preInitServer / reducer / customDocument) are NOT run here — those need the
// app's modules loaded, so they stay at their call sites in expressServer.js
// and handler.jsx, where they log-and-continue.
//
// Behaviour: collect EVERY failure, print them all, then throw so the caller
// exits non-zero. The caller is expected to catch and `process.exit(1)` —
// see runStaticPreflightOrExit below.

function readJson(filePath) {
    try {
        return { value: JSON.parse(readFileSync(filePath, "utf8")), error: null }
    } catch (e) {
        return { value: null, error: e }
    }
}

/**
 * Run the static preflight checks against an app directory.
 * @param {string} [appDir] - the consumer app root. Defaults to the current
 *   working directory. `process.env.PWD` is preferred when set (it survives a
 *   `cd` in the invoking shell script), but it is not exported by every shell
 *   / CI runner, so `process.cwd()` is the fallback — never `undefined`, which
 *   would make the `path.join` calls below throw.
 * @returns {import("../errors/index.js").CatalystError[]} all failures (empty = passed)
 */
export function runStaticPreflight(appDir = process.env.PWD || process.cwd()) {
    const failures = []

    // config/config.json
    const cfgPath = path.join(appDir, "config", "config.json")
    const cfg = readJson(cfgPath)
    if (cfg.error) {
        // A file that exists but does not parse is not "missing": the default
        // message and its "create the file" advice would send people the
        // wrong way.
        const unparsable = cfg.error.code !== "ENOENT"
        failures.push(
            createError(ERROR_CODES.PREFLIGHT_CONFIG_MISSING, {
                details: unparsable
                    ? `config/config.json could not be parsed: ${cfg.error.message}`
                    : `config/config.json not found at ${cfgPath}`,
                ...(unparsable && {
                    message: "config/config.json is not valid JSON",
                    suggestedAction: "Fix the JSON syntax in config/config.json at the position shown.",
                }),
            })
        )
    } else {
        const err = validateConfigFile(cfg.value)
        if (err) failures.push(err)
    }

    // package.json (+ its moduleAliases)
    const pkgPath = path.join(appDir, "package.json")
    const pkg = readJson(pkgPath)
    if (pkg.error) {
        failures.push(
            createError(
                pkg.error.code === "ENOENT"
                    ? ERROR_CODES.PREFLIGHT_PACKAGE_JSON_MISSING
                    : ERROR_CODES.PREFLIGHT_PACKAGE_JSON_INVALID,
                {
                    details:
                        pkg.error.code === "ENOENT"
                            ? `package.json not found at ${pkgPath} — run this command from the project root`
                            : `package.json could not be parsed: ${pkg.error.message}`,
                }
            )
        )
    } else {
        const pkgErr = validatePackageJson(pkg.value)
        if (pkgErr) failures.push(pkgErr)

        const aliases = pkg.value._moduleAliases ?? pkg.value.moduleAliases
        const aliasErr = validateModuleAlias(aliases)
        if (aliasErr) failures.push(aliasErr)
    }

    return failures
}

/**
 * Run static preflight and, if anything failed, print every error in the
 * caller's output mode and exit the process non-zero. Call this at the top
 * of a CLI entry script (start / serve / build).
 * @param {string} [appDir]
 */
export function runStaticPreflightOrExit(appDir = process.env.PWD || process.cwd()) {
    const mode = resolveOutputMode(process.argv)
    const failures = runStaticPreflight(appDir)
    if (failures.length === 0) return

    for (const err of failures) {
        console.error(renderRegistryError(err, mode, { scope: "preflight" }))
    }
    // One block speaks for itself; a count only helps when there are several.
    if (failures.length > 1) {
        console.error(`${GUTTER}${t.dim(`${failures.length} problems found. Fix them and re-run.`)}\n`)
    }
    process.exit(1)
}

// Setup checks — mistakes that leave the app building and running while a
// feature silently does nothing. They read the app's source, cannot be exact
// (the provider could come from a package), and so only warn: the command
// goes on.

const SOURCE_ROOTS = ["src", "client"]
const SOURCE_FILE = /\.(?:[cm]?js|jsx|ts|tsx)$/
const SKIPPED_DIRS = new Set(["node_modules", "build", "dist"])

function sourceFiles(dir, found = []) {
    let entries
    try {
        entries = readdirSync(dir, { withFileTypes: true })
    } catch {
        return found
    }
    for (const entry of entries) {
        if (entry.name.startsWith(".")) continue
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) {
            if (!SKIPPED_DIRS.has(entry.name)) sourceFiles(full, found)
        } else if (SOURCE_FILE.test(entry.name)) {
            found.push(full)
        }
    }
    return found
}

// Comments out, so a commented-out import or a mention in prose is not read
// as code. Strings are left alone: an import path has no comment marker in it.
const stripComments = (code) => code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1")

// `import X, * as ns, { a, b as c } from "<module>"`, for one module.
const importsFrom = (module) =>
    new RegExp(
        `import\\s+(?:([\\w$]+)\\s*,?\\s*)?(?:\\*\\s*as\\s+([\\w$]+)|\\{([^}]*)\\})?\\s*from\\s*["']${module}["']`,
        "g"
    )
const WEBMCP = "catalyst-core/webmcp"
const WEBMCP_SHIM = "catalyst-core/webmcp/shim"

// Which of `names` a file takes from `module`, by any import form.
function importedNames(code, module, names) {
    const used = new Set()
    for (const match of code.matchAll(importsFrom(module))) {
        const [, , namespace, named] = match
        for (const name of names) {
            if (
                named &&
                new RegExp(`(?:^|[\\s,])${name}(?:\\s+as\\s+[\\w$]+)?\\s*(?:,|$)`).test(named.trim())
            ) {
                used.add(name)
            }
            if (namespace && new RegExp(`\\b${namespace}\\.${name}\\b`).test(code)) used.add(name)
        }
    }
    return used
}

/**
 * Run the setup checks against an app directory.
 * @param {string} [appDir]
 * @returns {import("../errors/index.js").CatalystError[]} warnings (empty = nothing to say)
 */
export function runSetupChecks(appDir = process.env.PWD || process.cwd()) {
    const warnings = []
    const toolFiles = []
    let providerMounted = false
    let shimInstalled = false

    for (const root of SOURCE_ROOTS) {
        for (const file of sourceFiles(path.join(appDir, root))) {
            let code
            try {
                code = stripComments(readFileSync(file, "utf8"))
            } catch {
                continue
            }
            if (!code.includes(WEBMCP)) continue
            const used = importedNames(code, WEBMCP, ["useTool", "WebMcpProvider"])
            if (used.has("useTool")) toolFiles.push(file)
            if (used.has("WebMcpProvider")) providerMounted = true
            if (importedNames(code, WEBMCP_SHIM, ["installShim"]).has("installShim")) shimInstalled = true
        }
    }

    if (toolFiles.length && !providerMounted) {
        const shown = toolFiles.map((file) => path.relative(appDir, file))
        warnings.push(
            createError(ERROR_CODES.PREFLIGHT_WEBMCP_PROVIDER_MISSING, {
                details: `useTool is called in ${shown.join(", ")}, and no file under src/ or client/ imports WebMcpProvider. The tools will not be offered to agents.`,
            })
        )
    } else if (toolFiles.length && !shimInstalled) {
        // One warning at a time: the provider's fix already names the shim.
        warnings.push(createError(ERROR_CODES.PREFLIGHT_WEBMCP_SHIM_MISSING))
    }
    return warnings
}

/**
 * Run the setup checks and print what they found as warnings. Never exits.
 * @param {string} [appDir]
 * @returns {number} how many warnings were printed
 */
export function reportSetupChecks(appDir = process.env.PWD || process.cwd()) {
    let warnings
    try {
        warnings = runSetupChecks(appDir)
    } catch {
        // A check that cannot read the app must not stop a build that works.
        return 0
    }
    for (const warning of warnings) {
        process.stderr.write(registryFailure(warning, { scope: "setup", level: "warning", cwd: appDir }))
    }
    return warnings.length
}

// Records the config values a build was made with, so `serve` can refuse a
// build that no longer matches config/config.json (issue #251).
const BUILD_INFO_FILE = ".catalyst-build.json"

/**
 * Config values Vite inlines into the bundles at build time (see
 * getClientEnvVariables in vite.config.js). KEY=value CLI arguments win over
 * config.json, and objects are stored as JSON, as in loadEnvironmentVariables.
 * @param {Record<string, unknown>} config - parsed config/config.json
 * @param {Record<string, string>} [args] - KEY=value CLI arguments
 */
export function getInlinedConfig(config, args = {}) {
    const values = { ...config, ...args }
    let clientVars = values.CLIENT_ENV_VARIABLES ?? []
    if (typeof clientVars === "string") clientVars = JSON.parse(clientVars)
    const keys = ["PUBLIC_STATIC_ASSET_URL", "PUBLIC_STATIC_ASSET_PATH", ...clientVars]
    return Object.fromEntries(
        keys.map((key) => [key, typeof values[key] === "object" ? JSON.stringify(values[key]) : values[key]])
    )
}

function buildInfoPath(appDir, config, args) {
    return path.join(appDir, args.BUILD_OUTPUT_PATH || config.BUILD_OUTPUT_PATH || "build", BUILD_INFO_FILE)
}

/**
 * @param {string} appDir
 * @param {Record<string, unknown>} config
 * @param {Record<string, string>} [args]
 */
export function writeBuildInfo(appDir, config, args = {}) {
    writeFileSync(
        buildInfoPath(appDir, config, args),
        JSON.stringify(getInlinedConfig(config, args), null, 4)
    )
}

/**
 * Compare the values a build was made with against the current config.
 * Anything that stops the comparison (a missing or unreadable build info
 * file, e.g. from an older catalyst-core, an unparseable CLIENT_ENV_VARIABLES)
 * only warns, so the build still serves.
 * @param {string} [appDir]
 * @param {Record<string, string>} [args]
 * @returns {import("../errors/index.js").CatalystError | null}
 */
export function checkBuildMatchesConfig(appDir = process.env.PWD || process.cwd(), args = {}) {
    const skip = (reason) => {
        console.warn(`${GUTTER}${t.warn(glyph.warn)} ${t.dim(`Skipping the build/config check: ${reason}`)}`)
        return null
    }

    // runStaticPreflightOrExit has already checked config.json.
    const config = JSON.parse(readFileSync(path.join(appDir, "config", "config.json"), "utf8"))
    const infoPath = buildInfoPath(appDir, config, args)
    const info = readJson(infoPath)
    if (info.error || !info.value || typeof info.value !== "object" || Array.isArray(info.value)) {
        return skip(`${infoPath} is missing or invalid. Rebuild to enable it.`)
    }

    let current
    try {
        current = getInlinedConfig(config, args)
    } catch (e) {
        return skip(`could not read CLIENT_ENV_VARIABLES: ${e.message}`)
    }

    const keys = new Set([...Object.keys(info.value), ...Object.keys(current)])
    const changed = [...keys].filter((key) => info.value[key] !== current[key])
    if (changed.length === 0) return null

    const show = (value) => (value === undefined ? "unset" : JSON.stringify(value))
    const lines = changed.map(
        (key) => `${key}: built with ${show(info.value[key])}, now ${show(current[key])}`
    )
    return createError(ERROR_CODES.PREFLIGHT_BUILD_STALE, {
        details: `These values were inlined into the build and differ from config/config.json:\n  ${lines.join("\n  ")}`,
    })
}
