import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { isVite8, requireFromVite } from "../../src/vite/toolchain.js"

vi.mock("../../src/vite/toolchain.js", () => ({
    isVite8: vi.fn(),
    requireFromVite: vi.fn(),
}))

let appRoot: string

beforeEach(() => {
    appRoot = realpathSync(mkdtempSync(path.join(tmpdir(), "catalyst-node-loader-gaps-")))
    vi.stubEnv("src_path", appRoot)
    vi.mocked(isVite8).mockReturnValue(true)
    vi.resetModules()
})

afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    vi.resetAllMocks()
    rmSync(appRoot, { recursive: true, force: true })
})

function writeFixture(name: string, source: string) {
    const file = path.join(appRoot, name)
    writeFileSync(file, source)
    return pathToFileURL(file).href
}

it("uses the Vite 6 shims and framework esbuild when Vite is not installed", async () => {
    const missingVite = new Error("Vite is not installed.")
    vi.mocked(isVite8).mockImplementation(() => {
        throw missingVite
    })
    vi.mocked(requireFromVite).mockImplementation(() => {
        throw missingVite
    })
    const { load } = await import("../../src/vite/node-loader.mjs")
    const entry = writeFixture("entry.js", "export default <main data-root={__dirname} />\n")
    const next = vi.fn()

    const result = await load(entry, {}, next)

    expect(result).toMatchObject({ format: "module", shortCircuit: true })
    expect(result.source).toContain("const __dirname = __node_loader_dirname(__filename)")
    expect(result.source).toContain('React.createElement("main", { "data-root": __dirname })')
    expect(requireFromVite).toHaveBeenCalledExactlyOnceWith("esbuild")
    expect(next).not.toHaveBeenCalled()
})

it("returns unparseable app code without a CommonJS wrapper on Vite 8", async () => {
    const { load } = await import("../../src/vite/node-loader.mjs")
    const source = "module.exports = <div\n"
    const entry = writeFixture("broken.js", source)
    const next = vi.fn()

    const result = await load(entry, {}, next)

    expect(result).toMatchObject({ format: "module", shortCircuit: true })
    expect(result.source).toContain("var __dirname = __node_loader_dirname(")
    expect(result.source.endsWith(source)).toBe(true)
    expect(result.source).not.toContain("export default module.exports")
    expect(next).not.toHaveBeenCalled()
})
