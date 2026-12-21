import fs from "fs"
import path from "path"
import { createRequire } from "module"
import { fileURLToPath } from "url"
import { ERROR_CODES, getDefinition, getDocUrl } from "../errors/registry.js"

/**
 * catalyst-core runs on the Vite the app installs. `vite` is a peer dependency
 * (see package.json), so an app normally has one Vite, 6 or 8, and `import "vite"`
 * from catalyst-core, from its Vite configs and from its Vite plugins reaches that
 * copy. There is nothing to select, alias or redirect: the major is read from the
 * installed copy. assertSameVite catches the one case it can see, an app resolving
 * another version than catalyst-core.
 *
 * A peer range cannot make Vite 6 the default. When an app does not declare
 * `vite`, npm installs the peer itself and takes the newest match, Vite 8. So
 * build and start also check the app's own package.json (assertViteDeclared).
 *
 * `@vitejs/plugin-react` is a peer too, and it has one major per Vite. Only two
 * pairs work (TOOLCHAINS): Vite ^6.4.6 with plugin ^4.4.1, and Vite ^8.4.2 with
 * plugin ^6.3.1. npm refuses any other pair when it installs, but `--force` or
 * `--legacy-peer-deps` can still produce one, so build and start check the
 * installed pair as well (assertReactPluginMatches).
 *
 * Lives here, not in scripts/scriptUtils.js: server code imports scriptUtils,
 * so anything it imports ends up in the app's server bundle.
 */

const VITE_6 = "^6.4.6"
const VITE_8 = "^8.4.2"
const REACT_PLUGIN_6 = "^4.4.1"
const REACT_PLUGIN_8 = "^6.3.1"
/** The only pairs catalyst-core runs on: a Vite and the @vitejs/plugin-react that goes with it. */
const TOOLCHAINS = [
    { vite: VITE_6, reactPlugin: REACT_PLUGIN_6 },
    { vite: VITE_8, reactPlugin: REACT_PLUGIN_8 },
]
/** Must stay equal to the `vite` entry of peerDependencies in package.json. */
export const SUPPORTED_VITE_RANGE = `${VITE_6} || ${VITE_8}`
/** Must stay equal to the `@vitejs/plugin-react` entry of peerDependencies in package.json. */
export const SUPPORTED_REACT_PLUGIN_RANGE = `${REACT_PLUGIN_6} || ${REACT_PLUGIN_8}`
const SUPPORTED_PAIRS = `vite@${VITE_6} with @vitejs/plugin-react@${REACT_PLUGIN_6}, or vite@${VITE_8} with @vitejs/plugin-react@${REACT_PLUGIN_8}`
const INSTALL_TOOLCHAIN = `npm install -D vite@${VITE_6} @vitejs/plugin-react@${REACT_PLUGIN_6} (Vite 6) or npm install -D vite@${VITE_8} @vitejs/plugin-react@${REACT_PLUGIN_8} (Vite 8)`

const PREFLIGHT_CODES = {
    CATALYST_VITE_UNDECLARED: ERROR_CODES.PREFLIGHT_VITE_UNDECLARED,
    CATALYST_VITE_MISSING: ERROR_CODES.PREFLIGHT_VITE_MISSING,
    CATALYST_VITE_UNSUPPORTED: ERROR_CODES.PREFLIGHT_VITE_UNSUPPORTED,
    CATALYST_VITE_PLUGIN_MISSING: ERROR_CODES.PREFLIGHT_VITE_PLUGIN_MISSING,
    CATALYST_VITE_PLUGIN_MISMATCH: ERROR_CODES.PREFLIGHT_VITE_PLUGIN_MISMATCH,
    CATALYST_VITE_MISMATCH: ERROR_CODES.PREFLIGHT_VITE_MISMATCH,
}

const DEPENDENCY_FIELDS = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]

const catalystRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")

const defaultAppRoot = () => createRequire(import.meta.url)("../cli/platform.js").appRoot()

/** True when `version`, a stable release, is inside `range`, which has the form `^X.Y.Z`. */
function inCaretRange(version, range) {
    const wanted = /^\^(\d+)\.(\d+)\.(\d+)$/.exec(range).slice(1).map(Number)
    const found = /^(\d+)\.(\d+)\.(\d+)$/.exec(version)?.slice(1).map(Number)
    if (!found || found[0] !== wanted[0]) return false
    return found[1] > wanted[1] || (found[1] === wanted[1] && found[2] >= wanted[2])
}

/** The supported pair whose Vite range contains `viteVersion`, if any. */
const toolchainFor = (viteVersion) => TOOLCHAINS.find(({ vite }) => inCaretRange(viteVersion, vite))

function toolchainError(code, message, { hint, details } = {}) {
    return Object.assign(new Error(message), { code, hint, details })
}

/**
 * The Vite catalyst-core's own `import "vite"` resolves to: found the way Node
 * finds a package, from catalyst-core's folder (`from`). For an app that is
 * <app>/node_modules/vite; pnpm links the peer beside the real catalyst-core
 * folder. The app's working directory is not consulted, so a command started
 * from another app's folder still gets the Vite catalyst-core itself will load.
 *
 * @param {string} [from]
 * @returns {{ packageJson: string, version: string, major: number }}
 */
export function findInstalledVite(from = catalystRoot) {
    let packageJson
    try {
        // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - from is catalyst-core's own folder by default, or the app folder that catalyst migrate check runs in (process.cwd()); the file name is a fixed literal.
        packageJson = createRequire(path.join(from, "noop.js")).resolve("vite/package.json")
    } catch (error) {
        if (error.code !== "MODULE_NOT_FOUND") throw error
        throw toolchainError("CATALYST_VITE_MISSING", "Vite is not installed.", {
            hint: `Run npm install --include=dev. The app needs ${SUPPORTED_PAIRS}.`,
        })
    }
    const { version } = JSON.parse(fs.readFileSync(packageJson, "utf8"))
    return { packageJson, version, major: Number.parseInt(version, 10) }
}

/**
 * The installed Vite, checked against the ranges catalyst-core supports.
 * Throws CATALYST_VITE_MISSING or CATALYST_VITE_UNSUPPORTED.
 */
export function resolveInstalledVite(from = catalystRoot) {
    const installed = findInstalledVite(from)
    if (!toolchainFor(installed.version)) {
        throw toolchainError(
            "CATALYST_VITE_UNSUPPORTED",
            `Vite ${installed.version} is installed, which catalyst-core does not support.`,
            {
                details: `Supported: ${SUPPORTED_PAIRS}.`,
                hint: `Install a supported pair: ${INSTALL_TOOLCHAIN}.`,
            }
        )
    }
    return installed
}

/**
 * The @vitejs/plugin-react catalyst-core's Vite config imports, found the way Node
 * finds a package folder: in the node_modules folders above catalyst-core (`from`).
 * The folder is read directly because the plugin does not export its package.json.
 * null when none is installed.
 *
 * @param {string} [from]
 * @returns {{ packageJson: string, version: string } | null}
 */
export function findInstalledReactPlugin(from = catalystRoot) {
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - from is catalyst-core's own folder (build and start pass none); the file name is a fixed literal.
    const lookup = createRequire(path.join(from, "noop.js")).resolve.paths("@vitejs/plugin-react") ?? []
    for (const directory of lookup) {
        // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - directory is one of the module lookup folders Node lists for from (node_modules folders up the tree, plus NODE_PATH and the global folders); the rest is fixed literals.
        const packageJson = path.join(directory, "@vitejs", "plugin-react", "package.json")
        if (fs.existsSync(packageJson)) {
            return { packageJson, version: JSON.parse(fs.readFileSync(packageJson, "utf8")).version }
        }
    }
    return null
}

/**
 * Throws CATALYST_VITE_PLUGIN_MISSING or CATALYST_VITE_PLUGIN_MISMATCH unless the
 * installed @vitejs/plugin-react is the one that goes with the installed Vite: it
 * has one major per Vite, and no other version, 5.x included, is supported.
 *
 * @param {{ version: string, major: number }} installedVite a supported Vite
 * @param {string} [from]
 */
export function assertReactPluginMatches(installedVite, from = catalystRoot) {
    const { reactPlugin } = toolchainFor(installedVite.version)
    const plugin = findInstalledReactPlugin(from)
    if (!plugin) {
        throw toolchainError("CATALYST_VITE_PLUGIN_MISSING", "@vitejs/plugin-react is not installed.", {
            details: `Vite ${installedVite.version} needs @vitejs/plugin-react@${reactPlugin}.`,
            hint: `Add it: npm install -D @vitejs/plugin-react@${reactPlugin}.`,
        })
    }
    if (inCaretRange(plugin.version, reactPlugin)) return plugin
    throw toolchainError(
        "CATALYST_VITE_PLUGIN_MISMATCH",
        `@vitejs/plugin-react ${plugin.version} is installed, which does not go with Vite ${installedVite.version}.`,
        {
            details: `Supported: ${SUPPORTED_PAIRS}.`,
            hint: `For Vite ${installedVite.major}: npm install -D @vitejs/plugin-react@${reactPlugin}.`,
        }
    )
}

/**
 * Where the app declares `vite`: its own package.json, else the nearest package.json
 * above it that does, up to the folder that installed catalyst-core (the root of an
 * npm workspace, where it is hoisted). Nothing above that folder belongs to the app:
 * npm installs the peer for an app that did not declare it whatever an unrelated
 * project further up says. null when none does.
 *
 * @param {string} [appRoot]
 * @returns {{ file: string, field: string } | null}
 */
export function findViteDeclaration(appRoot = defaultAppRoot()) {
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - appRoot is the app folder the CLI runs in (PWD or process.cwd()); the loop only walks up its parent folders.
    for (let directory = path.resolve(appRoot); ; directory = path.dirname(directory)) {
        // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - directory is the app folder or one of its parents; the file name is a fixed literal.
        const file = path.join(directory, "package.json")
        let manifest = null
        try {
            manifest = JSON.parse(fs.readFileSync(file, "utf8"))
        } catch {
            // No package.json here, or an unreadable one: keep looking upwards.
        }
        const field = manifest && DEPENDENCY_FIELDS.find((name) => manifest[name]?.vite !== undefined)
        if (field) return { file, field }
        // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - directory is the app folder or one of its parents; the rest is fixed literals, and the path is only checked with existsSync.
        if (fs.existsSync(path.join(directory, "node_modules", "catalyst-core"))) return null
        if (path.dirname(directory) === directory) return null
    }
}

/** Throws CATALYST_VITE_UNDECLARED unless the app declares `vite`. */
export function assertViteDeclared(appRoot) {
    const declaration = findViteDeclaration(appRoot)
    if (declaration) return declaration
    throw toolchainError("CATALYST_VITE_UNDECLARED", "This app does not declare Vite in package.json.", {
        details: "catalyst-core runs on the Vite your app installs, so the app has to choose one.",
        hint: `Add one pair: ${INSTALL_TOOLCHAIN}.`,
    })
}

/**
 * Throws CATALYST_VITE_MISMATCH when the app's own `import "vite"` lands on another
 * version than catalyst-core's. In an npm workspace catalyst-core is hoisted to the
 * root and resolves the root's Vite, while an app with a Vite of its own loads that
 * one in its plugins: two Vites in one run, and npm sees nothing wrong. Nothing to
 * compare when the app's folder reaches no vite.
 */
function assertSameVite(installedVite, appRoot = defaultAppRoot()) {
    let appPackageJson
    try {
        // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - appRoot is the app folder the CLI runs in (PWD or process.cwd()); the file name is a fixed literal.
        appPackageJson = createRequire(path.join(appRoot, "noop.js")).resolve("vite/package.json")
    } catch (error) {
        if (error.code !== "MODULE_NOT_FOUND") throw error
        return
    }
    const { version } = JSON.parse(fs.readFileSync(appPackageJson, "utf8"))
    if (version === installedVite.version) return
    throw toolchainError(
        "CATALYST_VITE_MISMATCH",
        `The app's own Vite is ${version}, but catalyst-core would run on Vite ${installedVite.version}.`,
        {
            details: `app: ${path.dirname(appPackageJson)}\ncatalyst-core: ${path.dirname(installedVite.packageJson)}`,
        }
    )
}

let installed

/** True when the Vite catalyst-core resolves is Vite 8 (the Vite configs and the dev server branch on this). */
export function isVite8() {
    installed ??= resolveInstalledVite()
    return installed.major === 8
}

/**
 * A per-module plugin hook written as `{ filter, handler }`. Vite 8 gets the
 * filter, so Rolldown skips the JS call for modules it rejects. Vite 6 gets the
 * bare handler, the hook it ran before Vite 8 support.
 */
export const filteredHook = (hook) => (isVite8() ? hook : hook.handler)

/**
 * The checks `build` and `start` make before they clean or spawn anything: the app
 * declares `vite`, the installed one is supported, the installed @vitejs/plugin-react
 * is the one that goes with it, and it is the Vite the app itself loads. Returns the
 * Vite; on a failure prints a diagnostic and exits 1.
 */
export function resolveViteToolchainOrExit(from, appRoot) {
    try {
        assertViteDeclared(appRoot)
        const installedVite = resolveInstalledVite(from)
        assertReactPluginMatches(installedVite, from)
        assertSameVite(installedVite, appRoot)
        return installedVite
    } catch (error) {
        if (!Object.hasOwn(PREFLIGHT_CODES, error?.code)) throw error
        const code = PREFLIGHT_CODES[error.code]
        const { diagnostic } = createRequire(import.meta.url)("../cli/diagnostic.js")
        process.stderr.write(
            diagnostic({
                code,
                message: error.message,
                details: error.details,
                // Version-specific commands are authored at the check that knows the pair.
                hint: error.hint || getDefinition(code).suggestedAction,
                docs: getDocUrl(code),
                scope: "vite",
            })
        )
        process.exit(1)
    }
}

/** Path to the `vite` CLI the build spawns: the installed Vite's own. */
export function viteBinPath(from = catalystRoot) {
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - the base is the folder of the Vite install that Node resolved from catalyst-core's own folder; the rest is fixed literals.
    return path.join(path.dirname(resolveInstalledVite(from).packageJson), "bin", "vite.js")
}

/**
 * Loads one of Vite's own dependencies (e.g. `lightningcss`) from beside the
 * installed Vite, so options built from it match what Vite itself uses. Under
 * pnpm that is the store folder the app's node_modules/vite links to, which
 * catalyst-core cannot see.
 */
export function requireFromVite(id, from = catalystRoot) {
    return createRequire(resolveInstalledVite(from).packageJson)(id)
}
