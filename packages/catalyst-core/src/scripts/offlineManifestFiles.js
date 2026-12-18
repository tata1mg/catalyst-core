import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

const __dirname = path.dirname(fileURLToPath(import.meta.url))

export function resolveBuildOutputDir({ appRoot, env, appConfig }) {
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - appRoot is the app's own folder (PWD or process.cwd(), or the src_path that catalyst build passes down); the output folder name is the developer's own BUILD_OUTPUT_PATH from env, CLI argument or config.json, not request input.
    return path.join(appRoot, env.BUILD_OUTPUT_PATH || appConfig.BUILD_OUTPUT_PATH || "build")
}

export function writeOfflineManifestFiles({ appRoot, buildDir, routes }) {
    fs.mkdirSync(buildDir, { recursive: true })
    fs.writeFileSync(
        // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - buildDir is the app's own build output folder (resolveBuildOutputDir); the file name is a fixed literal.
        path.join(buildDir, "catalyst-offline-manifest.json"),
        `${JSON.stringify(
            {
                schemaVersion: 1,
                buildId: Date.now().toString(36),
                routes,
            },
            null,
            2
        )}\n`
    )

    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - appRoot is the app's own folder; the rest is a fixed literal.
    const offlinePage = path.join(appRoot, "public/offline.html")
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - buildDir is the app's own build output folder; the file name is a fixed literal.
    if (fs.existsSync(offlinePage)) fs.copyFileSync(offlinePage, path.join(buildDir, "offline.html"))
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - __dirname is catalyst-core's own scripts folder and buildDir is the app's own build output folder; the rest are fixed literals.
    fs.copyFileSync(path.join(__dirname, "../offline/catalyst-sw.js"), path.join(buildDir, "catalyst-sw.js"))
}
