import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { resolveBuildOutputDir, writeOfflineManifestFiles } from "../../src/scripts/offlineManifestFiles.js"

let appRoot: string

beforeEach(() => {
    appRoot = mkdtempSync(path.join(tmpdir(), "catalyst-manifest-files-"))
})

afterEach(() => {
    vi.restoreAllMocks()
    rmSync(appRoot, { recursive: true, force: true })
})

it.each([
    { env: { BUILD_OUTPUT_PATH: "env" }, appConfig: { BUILD_OUTPUT_PATH: "config" }, expected: "env" },
    { env: { BUILD_OUTPUT_PATH: "" }, appConfig: { BUILD_OUTPUT_PATH: "config" }, expected: "config" },
    { env: {}, appConfig: {}, expected: "build" },
])("resolves output under the app root to $expected", ({ env, appConfig, expected }) => {
    expect(resolveBuildOutputDir({ appRoot, env, appConfig })).toBe(path.join(appRoot, expected))
})

it("writes exactly the previous manifest JSON and copies the offline assets byte for byte", () => {
    const buildDir = path.join(appRoot, "build")
    const routes = [{ pattern: "/about", regex: "^/about(?:/.*)?$" }]
    const page = Buffer.from("<!doctype html>\r\n<p>Off-line ©</p>\r\n", "utf8")
    mkdirSync(path.join(appRoot, "public"))
    writeFileSync(path.join(appRoot, "public/offline.html"), page)
    vi.spyOn(Date, "now").mockReturnValue(36)

    writeOfflineManifestFiles({ appRoot, buildDir, routes })

    expect(readFileSync(path.join(buildDir, "catalyst-offline-manifest.json"), "utf8")).toBe(
        [
            "{",
            '  "schemaVersion": 1,',
            '  "buildId": "10",',
            '  "routes": [',
            "    {",
            '      "pattern": "/about",',
            '      "regex": "^/about(?:/.*)?$"',
            "    }",
            "  ]",
            "}",
            "",
        ].join("\n")
    )
    expect(readFileSync(path.join(buildDir, "offline.html"))).toEqual(page)
    expect(readFileSync(path.join(buildDir, "catalyst-sw.js"))).toEqual(
        readFileSync(new URL("../../src/offline/catalyst-sw.js", import.meta.url))
    )
})

it("does not write offline.html when the app does not have one", () => {
    const buildDir = path.join(appRoot, "build")
    writeOfflineManifestFiles({ appRoot, buildDir, routes: [] })
    expect(readdirSync(buildDir).sort()).toEqual(["catalyst-offline-manifest.json", "catalyst-sw.js"])
})
