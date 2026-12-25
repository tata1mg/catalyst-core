"use strict"

const path = require("path")
const { nativeError, runInteractiveCommand } = require("../utils.js")
const { BUILD_OUTPUT_DIR, ensureBuildOutputIgnore } = require("../releaseOutput.js")

const SCRIPT = path.join(__dirname, "../../scripts/bundleApp.js")

/** bundleApp.js's exit code for pages that need a server; its last line names them as JSON. */
const EXIT_NEEDS_SERVER = 3

/**
 * Build the web app into <app>/build-output/bundled, the folder a bundled app
 * carries inside it (see scripts/bundleApp.js), and return that folder. In a
 * process of its own: Vite and catalyst-core's config read the environment.
 *
 * @param {{ appRoot: string }} options
 * @returns {Promise<string>}
 */
async function buildWebBundle({ appRoot }) {
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - appRoot is the app being built.
    const outDir = path.join(appRoot, BUILD_OUTPUT_DIR, "bundled")
    ensureBuildOutputIgnore(outDir, appRoot)
    try {
        await runInteractiveCommand(process.execPath, [SCRIPT, outDir], {}, { cwd: appRoot })
    } catch (error) {
        if (error.code === EXIT_NEEDS_SERVER) {
            const pages = JSON.parse(error.output.trim().split("\n").pop())
            throw nativeError("NATIVE-012", `only a server can load the data for ${pages.join(", ")}`, {
                hint: "Give each of these pages a clientFetcher. It runs on the phone, where a serverFetcher cannot.",
            })
        }
        throw Object.assign(error, { stage: "Bundling the web app", toolchain: "vite" })
    }
    return outDir
}

module.exports = { buildWebBundle }
