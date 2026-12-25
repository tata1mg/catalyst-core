"use strict"

const fs = require("fs")
const path = require("path")

/**
 * WEBVIEW_CONFIG.android.removePermissions: the permissions this app has no use for.
 * The shell's manifest declares what any of its features can need, and Google Play
 * lists every one of them on the store page. The names go into a manifest for the
 * build type, which Gradle merges over the main one; with none, there is no such file.
 */
function processRemovedPermissions({ pwd }, androidConfig, { release = false } = {}) {
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - pwd is catalyst-core's own dist/native folder.
    const manifestOf = (buildType) =>
        path.join(pwd, "androidProject", "app", "src", buildType, "AndroidManifest.xml")
    for (const buildType of ["debug", "release"]) fs.rmSync(manifestOf(buildType), { force: true })

    const names = [androidConfig.removePermissions ?? []].flat()
    if (names.length === 0) return
    const lines = names.map((name) => {
        const permission = name.includes(".") ? name : `android.permission.${name}`
        return `    <uses-permission android:name="${permission}" tools:node="remove" />`
    })
    const file = manifestOf(release ? "release" : "debug")
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(
        file,
        `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:tools="http://schemas.android.com/tools">
${lines.join("\n")}
</manifest>
`
    )
}

module.exports = { processRemovedPermissions }
