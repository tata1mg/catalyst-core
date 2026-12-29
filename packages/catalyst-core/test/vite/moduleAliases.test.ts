import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { getModuleAliases } from "../../src/vite/moduleAliases.js"

const { _moduleAliases: frameworkAliases } = JSON.parse(
    readFileSync(new URL("../../package.json", import.meta.url), "utf8")
) as { _moduleAliases: Record<string, string> }

let appRoot: string

beforeEach(() => {
    appRoot = realpathSync(mkdtempSync(path.join(tmpdir(), "catalyst-module-aliases-")))
})

afterEach(() => {
    vi.restoreAllMocks()
    rmSync(appRoot, { recursive: true, force: true })
})

it("gives an app alias precedence over a framework alias with the same key", () => {
    const [collision] = Object.keys(frameworkAliases)
    expect(collision).toBeDefined()
    const appAliases = { [collision]: `${frameworkAliases[collision]}/app-override`, "@app/test": "src/test" }
    writeFileSync(path.join(appRoot, "package.json"), JSON.stringify({ _moduleAliases: appAliases }))

    expect(getModuleAliases(appRoot)).toStrictEqual({ ...frameworkAliases, ...appAliases })
})

it.each([
    ["no package.json", undefined],
    ["malformed package.json", "{ invalid"],
    ["no _moduleAliases", '{"type":"module"}'],
])("keeps the framework aliases when the app has %s", (_label, manifest) => {
    if (manifest !== undefined) writeFileSync(path.join(appRoot, "package.json"), manifest)

    expect(getModuleAliases(appRoot)).toStrictEqual(frameworkAliases)
})

it("reads aliases from process.cwd() when the app root is omitted", () => {
    const appAliases = { "@app/from-cwd": "src/cwd" }
    writeFileSync(path.join(appRoot, "package.json"), JSON.stringify({ _moduleAliases: appAliases }))
    vi.spyOn(process, "cwd").mockReturnValue(appRoot)

    expect(getModuleAliases()).toStrictEqual({ ...frameworkAliases, ...appAliases })
})
