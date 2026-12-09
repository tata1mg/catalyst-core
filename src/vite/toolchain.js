import fs from "fs"
import path from "path"
import Module, { createRequire } from "module"
import { fileURLToPath } from "url"

/**
 * Vite 8 is opt-in. By default every catalyst command runs on the Vite 6
 * toolchain catalyst-core depends on. `--vite8` switches a command to Vite 8 and
 * its React plugin, and nothing else does, so taking the flag out always brings
 * Vite 6 back. catalyst-core installs both next to Vite 6, as optional
 * dependencies under the alias names below (see package.json), so an app
 * installs nothing extra.
 *
 * The CLI resolves the choice once, from the command line, and hands it to every
 * child process as CATALYST_VITE. That variable is the CLI's message to its
 * children, not a setting: one exported in the shell, or passed as a
 * CATALYST_VITE=8 argument, picks nothing. In a Vite 8 process every `import`
 * (the node loader, node-loader.mjs) and every `require` (installCjsViteRedirect
 * below) of `vite` and `@vitejs/plugin-react` goes to the aliases, plugins'
 * included, so a single Vite copy runs per process.
 *
 * Why aliases and not the real names: `vite` stays Vite 6 for every app, and the
 * React plugin for Vite 8 is @vitejs/plugin-react 5.2, whose peer range takes
 * Vite 6 and 8. Version 6 of the plugin peers on `vite@^8` only, which makes npm
 * move Vite 8 into the app's top-level node_modules/vite.
 */
export const VITE8_ALIASES = Object.freeze({
    vite: "catalyst-vite8",
    "@vitejs/plugin-react": "catalyst-vite8-plugin-react",
})

/**
 * The variable the CLI owns. The children list it in filterKeys so a key of
 * the same name in config/config.json cannot switch them to another Vite.
 */
export const TOOLCHAIN_ENV_KEYS = ["CATALYST_VITE"]

// `vite` and `vite/*`, `@vitejs/plugin-react` and `@vitejs/plugin-react/*`: the
// requests the Vite 8 aliases stand in for. Lookalikes such as vite-plugin-svgr
// or @vitejs/plugin-react-swc are other packages and stay as they are.
const TOOLCHAIN_REQUEST = /^(vite|@vitejs\/plugin-react)(\/.*)?$/

/**
 * The alias a Vite 8 process loads in place of a `vite` or
 * `@vitejs/plugin-react` request, subpath kept, or null for any other request.
 * The loader's import hook and the CommonJS redirect below both ask here, so
 * `import` and `require` cannot disagree about what a plugin gets.
 *
 * @param {string} request
 * @returns {string | null}
 */
export function viteAliasRequest(request) {
    const match = typeof request === "string" ? TOOLCHAIN_REQUEST.exec(request) : null
    return match ? `${VITE8_ALIASES[match[1]]}${match[2] ?? ""}` : null
}

const catalystRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")

/**
 * Vite 8 when the command line has `--vite8`, Vite 6 otherwise. The environment
 * and `KEY=value` arguments are not looked at: the flag is the only switch.
 *
 * @param {string[]} [argv]
 * @returns {6 | 8}
 */
export function resolveViteMajor(argv = process.argv) {
    return argv.includes("--vite8") ? 8 : 6
}

/** True inside a process the CLI started in Vite 8 mode (Vite configs, loader). */
export function isVite8(env = process.env) {
    return String(env.CATALYST_VITE) === "8"
}

/**
 * Real folder of an installed package, found the way Node's ESM resolution
 * finds it: the node_modules folder of `from` and of each folder above it, and
 * nowhere else. NODE_PATH and Node's global folders are not searched, because
 * the node loader loads the aliases with ESM resolution, which never looks
 * there: a package found only there would pass this check and then fail to load.
 *
 * It does not resolve through the package's `exports`, because a package need
 * not export its package.json (@vitejs/plugin-react does not). The real path
 * matters with pnpm, where the package is a symlink and its own dependencies sit
 * beside the real folder, not beside the link.
 */
function findPackageDir(name, from) {
    for (let directory = path.resolve(from); ; directory = path.dirname(directory)) {
        const candidate = path.join(directory, "node_modules", name)
        if (fs.existsSync(path.join(candidate, "package.json"))) return fs.realpathSync(candidate)
        if (path.dirname(directory) === directory) return null
    }
}

/**
 * Folders of the Vite 8 toolchain catalyst-core installed (Vite 8 and its React
 * plugin), or null when either is missing. Looked up from catalyst-core's own
 * folder, since they are its dependencies.
 */
export function findVite8Toolchain(from = catalystRoot) {
    const vite = findPackageDir(VITE8_ALIASES.vite, from)
    const pluginReact = findPackageDir(VITE8_ALIASES["@vitejs/plugin-react"], from)
    return vite && pluginReact ? { vite, pluginReact } : null
}

function vite8Error(message) {
    const error = new Error(message)
    error.code = "CATALYST_VITE8_MISSING"
    return error
}

function missingToolchainError() {
    return vite8Error(
        `--vite8 needs the Vite 8 toolchain that catalyst-core installs as optional dependencies ` +
            `(${Object.values(VITE8_ALIASES).join(", ")}), and it is not installed. ` +
            `Reinstall catalyst-core with optional dependencies enabled (no --omit=optional).`
    )
}

/**
 * What the installed CommonJS redirect leaves on Module._resolveFilename. It
 * marks the redirect as there, so it is never installed twice.
 */
export const CJS_REDIRECT_MARK = Symbol.for("catalyst-core.vite8.cjsRedirect")

/**
 * Makes `require("vite")` agree with `import "vite"` in a Vite 8 process: both
 * get the aliases.
 *
 * The loader's resolve hook (node-loader.mjs) only sees `import`. A CommonJS
 * plugin that calls `require("vite")`, or `require.resolve`, or reaches it
 * through createRequire, never goes through it and would get catalyst-core's own
 * Vite 6, a second Vite in the same build. Node's CommonJS resolver has no
 * public hook that exists on every Node catalyst-core supports
 * (module.registerHooks needs 22.15), so this wraps Module._resolveFilename,
 * which require and require.resolve both go through.
 *
 * The wrapper looks the alias up from catalyst-core's own folder, where the
 * install put it, whatever the requesting file or its `paths` option say.
 *
 * It does nothing, and touches nothing, unless CATALYST_VITE=8. Safe to call
 * more than once. Every thread that runs a plugin needs it: the process itself,
 * and the loader's own thread, which loads a CommonJS package once to learn its
 * exports.
 *
 * What it cannot reach: a preload from the user's own NODE_OPTIONS runs before
 * the command's `--import`, so one that loads vite keeps what it loaded (for
 * `require`, Node caches the result per requesting folder); a process or worker
 * that does not start with the loader, such as a child process an app starts
 * itself, is not part of the run; and a lookup that skips Node's module
 * resolution (module.findPackageJSON, a hard-coded path into node_modules/vite)
 * never asks for "vite" at all.
 *
 * @param {Record<string, string | undefined>} [env]
 * @returns {boolean} whether the redirect is in place
 */
export function installCjsViteRedirect(env = process.env) {
    if (!isVite8(env)) return false
    const resolveFilename = Module._resolveFilename
    if (resolveFilename[CJS_REDIRECT_MARK]) return true
    const redirected = function (request, parent, isMain, options) {
        const alias = viteAliasRequest(request)
        return alias === null
            ? resolveFilename.call(this, request, parent, isMain, options)
            : resolveFilename.call(this, alias, parent, isMain, { ...options, paths: [catalystRoot] })
    }
    redirected[CJS_REDIRECT_MARK] = true
    Module._resolveFilename = redirected
    return true
}

/**
 * Environment for the child processes of a catalyst command.
 *
 * Vite 8: CATALYST_VITE=8. The node loader finds the toolchain itself.
 * Vite 6: CATALYST_VITE explicitly undefined. Spread over the environment it
 * removes a CATALYST_VITE=8 argument that was spread there before it, and
 * spawn leaves an undefined value out of the child's environment. The children
 * of a default run get exactly the environment they had before the opt-in
 * existed.
 *
 * Throws (with code CATALYST_VITE8_MISSING) when Vite 8 is asked for but the
 * toolchain is not installed, or does not resolve Vite 8. `toolchain` is what
 * findVite8Toolchain() returned, looked up here when omitted.
 */
export function viteToolchainEnv(major, toolchain) {
    if (major === 8) {
        // Looked up only for Vite 8: a Vite 6 run does no work for the opt-in.
        const installed = toolchain === undefined ? findVite8Toolchain() : toolchain
        if (!installed) throw missingToolchainError()
        const { version } = JSON.parse(fs.readFileSync(path.join(installed.vite, "package.json"), "utf8"))
        if (!String(version).startsWith("8.")) {
            throw vite8Error(
                `${VITE8_ALIASES.vite} resolves vite ${version}, not Vite 8. Reinstall catalyst-core.`
            )
        }
        return { CATALYST_VITE: "8" }
    }
    return { CATALYST_VITE: undefined }
}

/**
 * The Vite toolchain for this command: Vite 6 by default, Vite 8 with
 * `--vite8`. Returns the major version and the env the command's children
 * need. Exits with a diagnostic when Vite 8 is asked for but cannot run.
 *
 * Lives here, not in scripts/scriptUtils.js: server code imports scriptUtils,
 * so anything it imports ends up in the app's server bundle.
 */
export function resolveViteToolchainOrExit(argv = process.argv) {
    const major = resolveViteMajor(argv)
    try {
        return { major, env: viteToolchainEnv(major) }
    } catch (error) {
        if (error.code !== "CATALYST_VITE8_MISSING") throw error
        const { diagnostic } = createRequire(import.meta.url)("../cli/diagnostic.js")
        process.stderr.write(diagnostic({ message: error.message, scope: "vite 8" }))
        process.exit(1)
    }
}

/**
 * Vite 8 loads the config files with Node's own import (`configLoader:
 * "native"`). Vite's default loader bundles a config first and rewrites its
 * bare imports to absolute paths resolved from catalyst-core's folder, which
 * skips the node loader's redirect: the config would then get catalyst-core's
 * Vite 6 and plugin-react instead of the Vite 8 ones.
 * Vite 6 keeps its default loader.
 *
 * @returns {{ configLoader?: "native" }}
 */
export function viteConfigLoaderOptions(env = process.env) {
    return isVite8(env) ? { configLoader: "native" } : {}
}

/** package.json of the Vite this command runs: catalyst-core's own, or the Vite 8 alias. */
function vitePackageJson(env) {
    if (isVite8(env)) {
        const toolchain = findVite8Toolchain()
        if (!toolchain) throw missingToolchainError()
        return path.join(toolchain.vite, "package.json")
    }
    return createRequire(path.join(catalystRoot, "noop.js")).resolve("vite/package.json")
}

/** Path to the `vite` CLI the build should spawn. */
export function viteBinPath(env = process.env) {
    return path.join(path.dirname(vitePackageJson(env)), "bin", "vite.js")
}

/**
 * Loads one of Vite's own dependencies (e.g. `lightningcss`) from the Vite copy
 * this command runs, so options built from it match what Vite itself uses.
 */
export function requireFromVite(id, env = process.env) {
    return createRequire(vitePackageJson(env))(id)
}
