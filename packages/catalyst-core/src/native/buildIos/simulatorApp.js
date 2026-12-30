import { execFileSync } from "child_process"
import fs from "fs"
import path from "path"

/**
 * The folder a simulator build writes the app to. build.js passes it to
 * xcodebuild, and builtSimulatorApp looks in it.
 *
 * @param {string} derivedData
 * @param {string} projectName
 */
function simulatorProductsDir(derivedData, projectName) {
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - derivedData and projectName are internal iOS build paths.
    return path.join(derivedData, `${projectName}-Build/Build/Products/Debug-iphonesimulator`)
}

/**
 * The app a simulator build has just written, or null.
 *
 * @param {string} derivedData
 * @param {string} projectName
 */
function builtSimulatorApp(derivedData, projectName) {
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - derivedData and projectName are internal iOS build paths.
    const app = path.join(simulatorProductsDir(derivedData, projectName), `${projectName}.app`)
    return fs.existsSync(app) ? app : null
}

/**
 * Launches the app until simctl reports its process, as "<bundle id>: <process id>".
 * It prints the same for an app that is already running. Tries ten times, one
 * second apart, because a simulator that is still starting refuses.
 *
 * @param {string} device
 * @param {string} bundleId
 * @param {{ exec?: (file: string, args: string[], options: object) => { toString(): string } }} [options]
 * @returns {Promise<boolean>} whether the app is running
 */
async function launchOnSimulator(device, bundleId, { exec = execFileSync } = {}) {
    for (let tries = 0; tries < 10; tries++) {
        try {
            // nosemgrep: javascript.lang.security.detect-child-process.detect-child-process - simctl with an argv array.
            const output = exec("xcrun", ["simctl", "launch", device, bundleId], {
                stdio: ["ignore", "pipe", "ignore"],
            })
            if (/:\s*\d+\s*$/.test(output.toString())) return true
        } catch {
            // Not ready yet.
        }
        await new Promise((resolve) => setTimeout(resolve, 1000))
    }
    return false
}

export { builtSimulatorApp, launchOnSimulator, simulatorProductsDir }
