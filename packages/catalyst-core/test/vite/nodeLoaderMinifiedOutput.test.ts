import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { isVite8, requireFromVite } from "../../src/vite/toolchain.js"

vi.mock("../../src/vite/toolchain.js", () => ({
    isVite8: vi.fn(),
    requireFromVite: vi.fn(),
}))

const esbuild = createRequire(import.meta.url)("esbuild") as typeof import("esbuild")
const DIRNAME_SHIM = "const __dirname = __node_loader_dirname(__filename)"
const FILENAME_SHIM = "const __filename = __node_loader_fileURLToPath(import.meta.url)"
// esbuild may rename the require binding, but keeps its initializer.
const REQUIRE_SHIM = "__node_loader_createRequire(import.meta.url)"

// Rolldown merged __dirname into the same var list as the server build's eval probe.
const rolldownChunk =
    'import"react";var probeBase=String(Math.floor(+Math.random()))+`x`,probeParts=[probeBase,`y`],' +
    "__dirname=(import.meta.url?String(import.meta.url):`/`).replace(/[^/]*$/,``),evalResult=eval(`1 + 1`);" +
    "console.log(`EVAL_PROBE_RAN`,evalResult,probeParts.join(``),typeof __dirname);export{evalResult};"

let appRoot: string

async function loadSource(source: string) {
    const file = path.join(appRoot, "entry.js")
    writeFileSync(file, source)
    const { load } = await import("../../src/vite/node-loader.mjs")
    const next = vi.fn()
    const result = await load(pathToFileURL(file).href, {}, next)
    expect(isVite8).toHaveBeenCalledTimes(1)
    expect(requireFromVite).toHaveBeenCalledExactlyOnceWith("esbuild")
    expect(next).not.toHaveBeenCalled()
    expect(result).toMatchObject({ format: "module", shortCircuit: true })
    return result.source
}

function expectValidEsm(source: string) {
    expect(() => esbuild.transformSync(source, { loader: "js", format: "esm" })).not.toThrow()
}

describe.each(["Vite absent", "Vite 6 installed"])("%s", (toolchain) => {
    beforeEach(() => {
        appRoot = realpathSync(mkdtempSync(path.join(tmpdir(), "catalyst-node-loader-minified-")))
        vi.stubEnv("src_path", appRoot)
        vi.resetModules()
        if (toolchain === "Vite absent") {
            const missingVite = () => {
                throw new Error("Vite is not installed.")
            }
            vi.mocked(isVite8).mockImplementation(missingVite)
            vi.mocked(requireFromVite).mockImplementation(missingVite)
        } else {
            vi.mocked(isVite8).mockReturnValue(false)
            vi.mocked(requireFromVite).mockReturnValue(esbuild)
        }
    })

    afterEach(() => {
        vi.unstubAllEnvs()
        vi.resetAllMocks()
        rmSync(appRoot, { recursive: true, force: true })
    })

    it.each([
        ["__dirname in a minified Rolldown var list", rolldownChunk, DIRNAME_SHIM],
        [
            "__filename in a declaration list",
            'const __dirname="/own";var a=1,__filename="/own/app.js",b=2;export default __filename;',
            FILENAME_SHIM,
        ],
        ["a __dirname function", "function __dirname(){};export default __dirname;", DIRNAME_SHIM],
        [
            "a destructured __dirname",
            'const { __dirname } = { __dirname: "/own" };export default __dirname;',
            DIRNAME_SHIM,
        ],
        [
            "require in a declaration list",
            'var a=1,require=(id)=>"own:"+id,b=2;export default require("dep");',
            REQUIRE_SHIM,
        ],
    ])("does not redeclare %s", async (_label, source, shim) => {
        const output = await loadSource(source)

        expect.soft(output).not.toContain(shim)
        expectValidEsm(output)
    })

    it("keeps own names when wrapping app CommonJS", async () => {
        const output = await loadSource(
            'var a=1,__dirname="/own",require=(id)=>"own:"+id;module.exports=__dirname+require("dep");'
        )

        expect(output).toContain("var module = { exports: {} }")
        expect.soft(output).not.toContain(DIRNAME_SHIM)
        expect.soft(output).not.toContain(REQUIRE_SHIM)
        expectValidEsm(output)
    })

    it.each([
        ["a function parameter", "export default function f(__dirname) { return __dirname }"],
        ["a string", 'export default "__dirname"'],
        ["a comment", "// __dirname is supplied by the loader\nexport default 1"],
        ["no binding or reference", "export default 1"],
    ])("keeps the legacy dirname and filename shims for %s", async (_label, source) => {
        const output = await loadSource(source)

        expect(output).toContain(FILENAME_SHIM)
        expect(output).toContain(DIRNAME_SHIM)
        expectValidEsm(output)
    })

    it("still skips the legacy shim for a plain const __dirname", async () => {
        const output = await loadSource('const __dirname = "/own";export default __dirname;')

        expect(output).not.toContain(DIRNAME_SHIM)
        expect(output).toContain(FILENAME_SHIM)
        expectValidEsm(output)
    })

    it("still shims undeclared require calls", async () => {
        const output = await loadSource('export default require("node:path")')

        expect(output).toContain(REQUIRE_SHIM)
        expectValidEsm(output)
    })

    it("keeps the legacy shims when the declaration probe cannot parse the source", async () => {
        const source = "export default __dirname +\n"
        const output = await loadSource(source)

        expect(output).toContain(FILENAME_SHIM)
        expect(output).toContain(DIRNAME_SHIM)
        expect(output.endsWith(source)).toBe(true)
    })
})
