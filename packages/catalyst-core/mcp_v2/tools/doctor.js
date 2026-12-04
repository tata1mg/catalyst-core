"use strict"
const fs = require("fs")
const path = require("path")
const { createRequire } = require("module")
const { pathToFileURL } = require("url")

let _projectInfo

function init(projectInfo) {
    _projectInfo = projectInfo
}

function installedPackage(appRequire) {
    try {
        return JSON.parse(fs.readFileSync(appRequire.resolve("catalyst-core/package.json"), "utf8"))
    } catch {
        return null
    }
}

function unavailable(error, root, appRequire) {
    if (error.code !== "ERR_PACKAGE_PATH_NOT_EXPORTED" && error.code !== "MODULE_NOT_FOUND") throw error
    const pkg = installedPackage(appRequire)
    const name = pkg?.version ? `catalyst-core ${pkg.version}` : "catalyst-core"
    if (pkg?.exports?.["./doctor"]) {
        return `${name} in ${root} exports doctor but its build is missing. Run npm run prepare in that catalyst-core, or reinstall it.`
    }
    if (pkg || error.code === "ERR_PACKAGE_PATH_NOT_EXPORTED") {
        return `${name} in ${root} predates catalyst doctor. Upgrade catalyst-core to a release that has the doctor command, then call doctor again.`
    }
    return `catalyst-core is not installed in ${root}. Run npm install there, then call doctor again.`
}

async function handle_doctor({ project_path, deep } = {}) {
    const root = path.resolve(project_path || _projectInfo.dir)
    // The app's own catalyst-core decides which checks exist, not this server's.
    const appRequire = createRequire(path.join(root, "package.json"))
    let resolved
    try {
        resolved = appRequire.resolve("catalyst-core/doctor")
    } catch (error) {
        return { error: unavailable(error, root, appRequire) }
    }
    const { runDoctor } = await import(pathToFileURL(resolved).href)
    return runDoctor(root, { deep: deep === true })
}

module.exports = { init, handle_doctor }
