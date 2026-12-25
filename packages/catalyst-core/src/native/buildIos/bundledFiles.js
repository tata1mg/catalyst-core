"use strict"

const fs = require("fs")
const path = require("path")

const FILE_REF = "B0B0B0B0B0B0B0B0B0B0B001"
const BUILD_FILE = "B0B0B0B0B0B0B0B0B0B0B002"

/**
 * Put a bundled app's web files into the Xcode project, where
 * BundledAppSchemeHandler.swift reads them, or, with no folder given, take out
 * what an earlier bundled build left. Xcode copies the folder as it is, so the
 * files keep their paths.
 *
 * @param {string | null} bundleDir - the web app that catalyst built; it is moved, not copied
 * @param {{ appDir: string, projectFile: string }} project
 */
function placeBundledApp(bundleDir, { appDir, projectFile }) {
    const target = path.join(appDir, "bundled") // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - appDir is in catalyst-core's own dist/native folder.
    fs.rmSync(target, { recursive: true, force: true })
    const before = fs.readFileSync(projectFile, "utf8")
    let project = before
        .split("\n")
        .filter((line) => !line.includes(FILE_REF) && !line.includes(BUILD_FILE))
        .join("\n")
    if (bundleDir) {
        fs.cpSync(bundleDir, target, { recursive: true })
        // Not to be found by the app's `eslint .`, which would read the generated code.
        fs.rmSync(bundleDir, { recursive: true, force: true })
        project = project
            .replace(
                "/* End PBXFileReference section */",
                `\t\t${FILE_REF} /* bundled */ = {isa = PBXFileReference; lastKnownFileType = folder; path = bundled; sourceTree = "<group>"; };\n$&`
            )
            .replace(
                "/* End PBXBuildFile section */",
                `\t\t${BUILD_FILE} /* bundled in Resources */ = {isa = PBXBuildFile; fileRef = ${FILE_REF} /* bundled */; };\n$&`
            )
            .replace(
                /\/\* iosnativeWebView \*\/ = \{[^}]*children = \([^)]*(?=\n)/,
                `$&\n\t\t\t\t${FILE_REF} /* bundled */,`
            )
            .replace(
                /\/\* Resources \*\/ = \{[^}]*files = \([^)]*(?=\n)/,
                `$&\n\t\t\t\t${BUILD_FILE} /* bundled in Resources */,`
            )
    }
    if (project !== before) fs.writeFileSync(projectFile, project)
}

module.exports = { placeBundledApp }
