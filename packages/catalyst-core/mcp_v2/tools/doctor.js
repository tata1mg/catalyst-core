"use strict"
const fs = require("fs")
const path = require("path")
const { createRequire } = require("module")
const { pathToFileURL } = require("url")

let _projectInfo

function init(projectInfo) {
    _projectInfo = projectInfo
}

function installedVersion(appRequire) {
    try {
        return JSON.parse(fs.readFileSync(appRequire.resolve("catalyst-core/package.json"), "utf8")).version
    } catch {
        return null
    }
}

/**
 * Resolve catalyst-core/doctor from the app, not from this server: the app's
 * own catalyst-core decides which checks exist. Returns null when it has none.
 */
function resolveDoctor(appRequire) {
    try {
        return appRequire.resolve("catalyst-core/doctor")
    } catch (e) {
        if (e.code === "ERR_PACKAGE_PATH_NOT_EXPORTED" || e.code === "MODULE_NOT_FOUND") return null
        throw e
    }
}

async function handle_doctor({ project_path, deep } = {}) {
    const root = path.resolve(project_path || _projectInfo.dir)
    const appRequire = createRequire(path.join(root, "package.json"))
    const resolved = resolveDoctor(appRequire)
    if (!resolved) {
        const version = installedVersion(appRequire)
        return {
            error: version
                ? `catalyst-core ${version} in ${root} predates catalyst doctor. Upgrade catalyst-core to a release that has the doctor command, then call doctor again.`
                : `catalyst-core is not installed in ${root}. Run npm install there, then call doctor again.`,
        }
    }
    const { runDoctor } = await import(pathToFileURL(resolved).href)
    return runDoctor(root, { deep: deep === true })
}

module.exports = { init, handle_doctor }
