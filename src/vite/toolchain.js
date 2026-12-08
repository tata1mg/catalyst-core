import path from "path"
import { createRequire } from "module"
import { fileURLToPath } from "url"

/**
 * Vite 8 is opt-in. By default every catalyst command runs on the Vite 6
 * toolchain catalyst-core depends on. `--vite8` (or CATALYST_VITE=8 in the
 * environment) switches a command to Vite 8, which the app installs through
 * this package:
 *
 *     npm install catalyst-core-vite8
 *
 * The CLI resolves the choice once and hands it to every child process as
 * CATALYST_VITE, plus CATALYST_VITE_FROM: the folder the node loader resolves
 * `vite` and `@vitejs/plugin-react` from, so a single Vite copy runs per
 * process (see node-loader.mjs).
 */
export const VITE8_PACKAGE = "catalyst-core-vite8"

/**
 * The variables the CLI owns. The children list them in filterKeys so a key of
 * the same name in config/config.json cannot switch them to another Vite.
 */
export const TOOLCHAIN_ENV_KEYS = ["CATALYST_VITE", "CATALYST_VITE_FROM"]

const catalystRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")

/**
 * `--vite8` wins, then a CATALYST_VITE=<n> CLI argument (the last one, so
 * `CATALYST_VITE=6` on the command line overrides an exported CATALYST_VITE=8),
 * then an inherited CATALYST_VITE environment variable.
 */
export function resolveViteMajor(argv = process.argv, env = process.env) {
    if (argv.includes("--vite8")) return 8
    const fromArgv = argv.findLast((arg) => String(arg).startsWith("CATALYST_VITE="))
    const value = fromArgv === undefined ? env.CATALYST_VITE : fromArgv.slice("CATALYST_VITE=".length)
    return String(value) === "8" ? 8 : 6
}

/** True inside a process the CLI started in Vite 8 mode (Vite configs, loader). */
export function isVite8(env = process.env) {
    return String(env.CATALYST_VITE) === "8"
}

/** Folder of the installed catalyst-core-vite8 package, or null. Looked up from the app first. */
export function findVite8Package(appRoot = process.env.PWD || process.cwd()) {
    for (const from of [appRoot, catalystRoot]) {
        try {
            const pkg = createRequire(path.join(from, "noop.js")).resolve(`${VITE8_PACKAGE}/package.json`)
            return path.dirname(pkg)
        } catch {
            // not installed from here
        }
    }
    return null
}

function vite8Error(message) {
    const error = new Error(message)
    error.code = "CATALYST_VITE8_MISSING"
    return error
}

/**
 * Environment for the child processes of a catalyst command.
 *
 * Vite 8: CATALYST_VITE=8 and CATALYST_VITE_FROM=<catalyst-core-vite8 folder>.
 * Vite 6: CATALYST_VITE and CATALYST_VITE_FROM set to "", so a value exported
 * in the shell or passed as a CLI argument cannot leak into the children (a
 * stale CATALYST_VITE_FROM would point the node loader at a missing or foreign
 * Vite). The children treat "" exactly like an unset variable. If
 * catalyst-core-vite8 is installed too, npm may have hoisted its Vite 8 to
 * where shared plugins (vite-plugin-svgr) resolve `vite` from, so
 * CATALYST_VITE_FROM pins them to catalyst-core's own Vite 6 instead.
 *
 * Throws (with code CATALYST_VITE8_MISSING) when Vite 8 is asked for but the
 * package is not installed, or does not resolve Vite 8.
 */
export function viteToolchainEnv(major, appRoot, vite8Package = findVite8Package(appRoot)) {
    if (major === 8) {
        if (!vite8Package) {
            throw vite8Error(
                `--vite8 needs the ${VITE8_PACKAGE} package. Install it with: npm install ${VITE8_PACKAGE}`
            )
        }
        const { version } = createRequire(path.join(vite8Package, "noop.js"))("vite/package.json")
        if (!String(version).startsWith("8.")) {
            throw vite8Error(
                `${VITE8_PACKAGE} resolves vite ${version}, not Vite 8. Reinstall it with: npm install ${VITE8_PACKAGE}`
            )
        }
        return { CATALYST_VITE: "8", CATALYST_VITE_FROM: vite8Package }
    }
    return { CATALYST_VITE: "", CATALYST_VITE_FROM: vite8Package ? catalystRoot : "" }
}

/**
 * The Vite toolchain for this command: Vite 6 by default, Vite 8 with
 * `--vite8`. Returns the major version and the env the command's children
 * need (both keys blank for a default run without the opt-in package). Exits with a
 * diagnostic when Vite 8 is asked for but cannot run.
 *
 * Lives here, not in scripts/scriptUtils.js: server code imports scriptUtils,
 * so anything it imports ends up in the app's server bundle.
 */
export function resolveViteToolchainOrExit(argv = process.argv, env = process.env) {
    const major = resolveViteMajor(argv, env)
    try {
        return { major, env: viteToolchainEnv(major, env.PWD || process.cwd()) }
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
 * Vite 6 and plugin-react instead of the ones from catalyst-core-vite8.
 * Vite 6 keeps its default loader.
 *
 * @returns {{ configLoader?: "native" }}
 */
export function viteConfigLoaderOptions(env = process.env) {
    return isVite8(env) ? { configLoader: "native" } : {}
}

/** package.json of the Vite this command runs: catalyst-core's own, or the pinned one. */
function vitePackageJson(env) {
    const from = env.CATALYST_VITE_FROM || catalystRoot
    return createRequire(path.join(from, "noop.js")).resolve("vite/package.json")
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
