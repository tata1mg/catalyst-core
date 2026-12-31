import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeAll, expect, it, vi } from "vitest"

import { isVite8 } from "../../src/vite/toolchain.js"
import { resolveWorkerOptions } from "../../src/vite/workerFormat.js"

// tsconfig.json `paths` (#660). Vite 8 turns on resolve.tsconfigPaths so dev
// SSR and the offline manifest resolve the same aliases as the bundles. Vite 6
// has no such option: its resolve block must stay exactly what it was.

vi.mock("../../src/vite/toolchain.js", () => {
    const isVite8 = vi.fn()
    return {
        isVite8,
        filteredHook: (hook: { handler: unknown }) => (isVite8() ? hook : hook.handler),
        requireFromVite: () => ({ Features: { MediaQueries: 1 } }),
    }
})

// vite.config.js imports the route fetcher HMR plugin, but this test only reads
// the resolve block. Loading the real plugin here would count its 162 lines in
// vitest coverage while it is only exercised by its own node:test file, which
// the coverage run does not execute.
vi.mock("../../src/vite/routeFetcherHmrPlugin.js", () => ({
    routeFetcherHmrPlugin: () => ({ name: "route-fetcher-hmr-stub" }),
}))

let app = ""
const previousSrcPath = process.env.src_path

beforeAll(() => {
    app = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-vite-config-resolve-")))
    fs.writeFileSync(
        path.join(app, "package.json"),
        JSON.stringify({ name: "app", _moduleAliases: { "@ui": "src/ui-alt" } })
    )
    process.env.src_path = app
})

afterAll(() => {
    if (previousSrcPath === undefined) delete process.env.src_path
    else process.env.src_path = previousSrcPath
    fs.rmSync(app, { recursive: true, force: true })
})

async function sharedConfig(vite8: boolean) {
    vi.mocked(isVite8).mockReturnValue(vite8)
    vi.resetModules()
    return (await import("../../src/vite/vite.config.js")).sharedViteConfig
}

const sharedResolve = async (vite8: boolean) => (await sharedConfig(vite8)).resolve

it("turns on tsconfig paths on Vite 8, after the _moduleAliases alias", async () => {
    const resolve = await sharedResolve(true)

    expect(resolve.tsconfigPaths).toBe(true)
    expect(resolve.alias["@ui"]).toBe(path.join(app, "src", "ui-alt"))
})

it("leaves the Vite 6 resolve block without tsconfigPaths", async () => {
    const resolve = await sharedResolve(false)

    expect(Object.keys(resolve)).toEqual(["alias", "dedupe"])
    expect(resolve.alias["@ui"]).toBe(path.join(app, "src", "ui-alt"))
})

// stableChunkNamesBuild.test.ts builds a worker with these options. This checks that apps get them.
it.each([
    ["Vite 6", false],
    ["Vite 8", true],
])("builds web workers with the worker options, on %s", async (_, vite8) => {
    expect((await sharedConfig(vite8)).worker).toEqual(resolveWorkerOptions(app).worker)
})
