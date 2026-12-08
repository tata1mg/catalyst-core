import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// node-loader.mjs lets Node run app code that Vite never sees (the production
// server bundle, catalyst-core's own .jsx files). It transforms with esbuild on
// both toolchains. These cases pin the same behaviour for both: which files
// count as CommonJS, the __dirname shim, and classic-runtime JSX.

// The opt-in Vite 8 toolchain package in this monorepo.
const vite8Dir = path.resolve(__dirname, "../../../catalyst-core-vite8")

let dir: string
let load: (url: string, context: object, next: unknown) => Promise<{ source: unknown }>

beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-node-loader-"))
})

afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
})

const defaultLoad = async () => ({ format: "module", source: "", shortCircuit: true })

async function loadFile(relativePath: string, source: string) {
    const filePath = path.join(dir, relativePath)
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, source)
    const result = await load(pathToFileURL(filePath).href, {}, defaultLoad)
    return String(result.source)
}

// Both transforms keep the shim's own module object (esbuild rewrites its export line).
const CJS_SHIM = "var module = { exports: {} }"

describe.each([
    ["esbuild (default)", {}],
    ["--vite8", { CATALYST_VITE: "8", CATALYST_VITE_FROM: vite8Dir }],
])("node-loader with %s", (_label, env: Record<string, string>) => {
    beforeEach(async () => {
        vi.resetModules()
        for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value)
        ;({ load } = await import("../../src/vite/node-loader.mjs"))
    })

    afterEach(() => {
        vi.unstubAllEnvs()
    })

    describe("toolchain env", () => {
        it("transforms normally when the CLI blanks a stale CATALYST_VITE_FROM", async () => {
            // A shell-exported CATALYST_VITE_FROM=/nonexistent made the loader
            // resolve vite from there. The CLI now hands default runs "", which
            // the loader must treat as unset.
            if (env.CATALYST_VITE === "8") return
            vi.resetModules()
            vi.stubEnv("CATALYST_VITE", "")
            vi.stubEnv("CATALYST_VITE_FROM", "")
            ;({ load } = await import("../../src/vite/node-loader.mjs"))
            expect(await loadFile("blank.js", "export default <div />\n")).toContain("React.createElement")
        })
    })

    describe("CommonJS detection", () => {
        it("wraps a file that assigns module.exports", async () => {
            expect(await loadFile("cjs.js", "const x = 1\nmodule.exports = { x }\n")).toContain(CJS_SHIM)
        })

        it("wraps a file that assigns to exports", async () => {
            expect(await loadFile("exports.js", "exports.a = 1\n")).toContain(CJS_SHIM)
        })

        it("wraps a file that reads module behind a typeof guard", async () => {
            const source = 'if (typeof module !== "undefined") module.exports = 1\n'
            expect(await loadFile("guarded.js", source)).toContain(CJS_SHIM)
        })

        it("leaves ESM alone even when a string mentions module.exports", async () => {
            const source = 'const doc = "module.exports = {}"\nexport default doc\n'
            expect(await loadFile("esm.js", source)).not.toContain(CJS_SHIM)
        })

        it("leaves a script alone when module or exports only appear in a comment or string", async () => {
            const source = '// this module is loaded early\nglobalThis.msg = "see exports docs"\n'
            expect(await loadFile("script.js", source)).not.toContain(CJS_SHIM)
        })

        it("leaves a script alone when module and exports are only property names", async () => {
            const source = "globalThis.config.module = 1\nglobalThis.o = { exports: 1, module: 2 }\n"
            expect(await loadFile("props.js", source)).not.toContain(CJS_SHIM)
        })
    })

    describe("own declarations of CommonJS names", () => {
        // The shim prepends `var module`/`var exports`; wrapping a file that
        // declares them itself fails with "Identifier 'module' has already been declared".
        it.each(["module", "exports"])("leaves a script that declares const %s alone", async (name) => {
            const source = `const ${name} = { a: 1 }\nglobalThis.out = ${name}.a\n`
            expect(await loadFile(`own-${name}.js`, source)).not.toContain(CJS_SHIM)
        })
    })

    describe("__dirname shim", () => {
        it("adds no second __dirname when a minified declaration list has one", async () => {
            const source = 'var{gray:g}=globalThis,__dirname="/app"\nexport default __dirname\n'
            const code = await loadFile("minified.js", source)
            expect(code).not.toContain("__node_loader_dirname")
            expect(code).toContain("__node_loader_fileURLToPath")
        })

        it("shims __dirname for a file that only reads it", async () => {
            const code = await loadFile("reads.js", "export default __dirname\n")
            expect(code).toContain("__node_loader_dirname")
        })

        // Runs the loader's output in a plain Node process, not through
        // vitest's import(), which supplies __dirname to every module itself.
        // A shim that redeclares the file's own binding fails in Node with
        // "Identifier has already been declared".
        async function run(name: string, source: string) {
            fs.writeFileSync(path.join(dir, "dep.js"), 'export default "dep"\n')
            const outFile = path.join(dir, `${name}.out.mjs`)
            fs.writeFileSync(outFile, await loadFile(`${name}.js`, source))
            const url = JSON.stringify(pathToFileURL(outFile).href)
            const script = `process.stdout.write(String((await import(${url})).default))`
            return execFileSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8" })
        }

        it.each([
            ["destructured", 'const { __dirname } = { __dirname: "own" }', "__dirname"],
            ["a function", "function __dirname() {}", "typeof __dirname"],
            ["a class", "class __dirname {}", "typeof __dirname"],
            ["an import", 'import __dirname from "./dep.js"', "__dirname"],
            ["a block-level var", '{ var __dirname = "own" }', "__dirname"],
        ])("keeps a top-level __dirname declared as %s", async (label, declaration, read) => {
            const value = await run(
                `own-${label.replace(/\W/g, "")}`,
                `${declaration}\nexport default ${read}\n`
            )
            expect(["own", "dep", "function"]).toContain(value)
        })

        it.each([
            ["a nested scope", "function f() { const __dirname = 1; return __dirname }"],
            ["a parameter default", "function f(a, __dirname = 1) { return __dirname }"],
            ["a string", 'const s = "const __dirname = 1"'],
        ])("still shims __dirname when only %s declares it", async (label, other) => {
            const value = await run(
                `shim-${label.replace(/\W/g, "")}`,
                `${other}\nexport default __dirname\n`
            )
            expect(value).toBe(fs.realpathSync(dir))
        })

        it("derives __dirname from the module URL when the file declares its own __filename", async () => {
            const value = await run("own-filename", "class __filename {}\nexport default __dirname\n")
            expect(value).toBe(fs.realpathSync(dir))
        })

        it("adds no require shim when the file destructures its own require", async () => {
            const source = 'const { require } = { require: (x) => "own:" + x }\nexport default require("q")\n'
            expect(await run("own-require", source)).toBe("own:q")
        })
    })

    describe("JSX transform", () => {
        it("compiles JSX in an app .js file to classic React.createElement calls", async () => {
            const source =
                'import React from "react"\nexport const A = () => <div className="x"><Foo bar /></div>\n'
            const code = await loadFile("component.js", source)
            expect(code).toContain('React.createElement("div", { className: "x" }')
            expect(code).toContain("React.createElement(Foo, { bar: true })")
            expect(code).not.toContain("<div")
        })

        it("compiles JSX in a CommonJS file and still wraps it", async () => {
            const source = 'const React = require("react")\nmodule.exports = () => <div />\n'
            const code = await loadFile("cjs-jsx.js", source)
            expect(code).toContain(CJS_SHIM)
            expect(code).toContain('React.createElement("div"')
        })

        it("compiles a .jsx file inside an ESM package in node_modules", async () => {
            // Like catalyst-core itself: "type": "module", shipping raw .jsx.
            fs.mkdirSync(path.join(dir, "node_modules/pkg"), { recursive: true })
            fs.writeFileSync(path.join(dir, "node_modules/pkg/package.json"), '{"type":"module"}')
            const source = 'import React from "react"\nexport const B = () => <span />\n'
            const code = await loadFile("node_modules/pkg/b.jsx", source)
            expect(code).toContain('React.createElement("span"')
        })
    })
})
