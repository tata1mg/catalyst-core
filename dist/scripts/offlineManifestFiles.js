import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

const __dirname = path.dirname(fileURLToPath(import.meta.url))

export function resolveBuildOutputDir({ appRoot, env, appConfig }) {
    return path.join(appRoot, env.BUILD_OUTPUT_PATH || appConfig.BUILD_OUTPUT_PATH || "build")
}

export function writeOfflineManifestFiles({ appRoot, buildDir, routes }) {
    fs.mkdirSync(buildDir, { recursive: true })
    fs.writeFileSync(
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

    const offlinePage = path.join(appRoot, "public/offline.html")
    if (fs.existsSync(offlinePage)) fs.copyFileSync(offlinePage, path.join(buildDir, "offline.html"))
    fs.copyFileSync(path.join(__dirname, "../offline/catalyst-sw.js"), path.join(buildDir, "catalyst-sw.js"))
}
