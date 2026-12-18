import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { loadCustomViteConfig } from "../../src/vite/loadCustomViteConfig.js"

let appRoot: string

beforeEach(() => {
    // Each case gets its own import URLs, even when the config filenames match.
    appRoot = realpathSync(mkdtempSync(path.join(tmpdir(), "catalyst-custom-vite-config-")))
    writeFileSync(path.join(appRoot, "package.json"), '{"type":"module"}')
    vi.stubEnv("src_path", appRoot)
})

afterEach(() => {
    vi.unstubAllEnvs()
    rmSync(appRoot, { recursive: true, force: true })
})

it("returns the empty config when neither file exists", async () => {
    expect(await loadCustomViteConfig()).toStrictEqual({ ssrPlugins: [], clientPlugins: [], devServer: {} })
})

it("returns the default export of buildConfig.js", async () => {
    writeFileSync(
        path.join(appRoot, "buildConfig.js"),
        'export default { devServer: { base: "/default-config" } }\nexport const extra = true\n'
    )

    expect(await loadCustomViteConfig()).toStrictEqual({ devServer: { base: "/default-config" } })
})

it("returns the module namespace when buildConfig.js has only named exports", async () => {
    const file = path.join(appRoot, "buildConfig.js")
    writeFileSync(file, 'export const devServer = { base: "/named-config" }\nexport const ssrPlugins = []\n')

    const config = await loadCustomViteConfig()
    expect(config).toBe(await import(pathToFileURL(file).href))
    expect(config.devServer).toStrictEqual({ base: "/named-config" })
})

it("loads webpackConfig.js when it is the only config", async () => {
    writeFileSync(
        path.join(appRoot, "webpackConfig.js"),
        'export default { devServer: { base: "/legacy-config" } }'
    )

    expect(await loadCustomViteConfig()).toStrictEqual({ devServer: { base: "/legacy-config" } })
})

it("prefers buildConfig.js when both files exist", async () => {
    writeFileSync(
        path.join(appRoot, "webpackConfig.js"),
        'export default { devServer: { base: "/ignored" } }'
    )
    writeFileSync(
        path.join(appRoot, "buildConfig.js"),
        'export default { devServer: { base: "/preferred" } }'
    )

    expect(await loadCustomViteConfig()).toStrictEqual({ devServer: { base: "/preferred" } })
})
