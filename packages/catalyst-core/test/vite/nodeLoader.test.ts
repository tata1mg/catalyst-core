import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { createRequire } from "node:module"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// node-loader.mjs lets Node run app code that Vite never sees (the production
// server bundle, catalyst-core's own .jsx files). It transforms with esbuild,
// which catalyst-core depends on itself. These cases pin which files count as
// CommonJS, the __dirname shim, and classic-runtime JSX. Vite 6 keeps the
// loader it had before Vite 8 support; the parse-based fixes below are Vite 8's.

const toolchain = vi.hoisted(() => ({ vite8: true }))
vi.mock("../../src/vite/toolchain.js", async (importOriginal) => {
    const actual = await importOriginal<typeof import("../../src/vite/toolchain.js")>()
    return { ...actual, isVite8: () => toolchain.vite8, requireFromVite: vi.fn(actual.requireFromVite) }
})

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

// Runs the loader's output in a plain Node process, not through vitest's
// import(), which supplies __dirname to every module itself. A shim that
// redeclares the file's own binding fails in Node. Pass an empty read to
// capture just the fixture's stdout.
async function run(name: string, source: string, read = "entry.default") {
    fs.writeFileSync(
        path.join(dir, "dep.js"),
        'export default "dep"\nexport const foo = "named"\nexport const x = (name) => "own:" + name\n'
    )
    const outFile = path.join(dir, `${name}.out.mjs`)
    fs.writeFileSync(outFile, await loadFile(`${name}.js`, source))
    const url = JSON.stringify(pathToFileURL(outFile).href)
    const script = `const entry = await import(${url})\n${read ? `process.stdout.write(String(${read}))` : ""}`
    return execFileSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8" })
}

// Both transforms keep the shim's own module object (esbuild rewrites its export line).
const CJS_SHIM = "var module = { exports: {} }"

async function importLoader(vite8: boolean) {
    toolchain.vite8 = vite8
    vi.resetModules()
    const { requireFromVite } = await import("../../src/vite/toolchain.js")
    vi.mocked(requireFromVite).mockClear()
    ;({ load } = await import("../../src/vite/node-loader.mjs"))
}

describe("node-loader on Vite 6", () => {
    beforeEach(() => importLoader(false))

    it("wraps a file that assigns module.exports", async () => {
        expect(await loadFile("cjs.js", "const x = 1\nmodule.exports = { x }\n")).toContain(CJS_SHIM)
        expect(await run("cjs", "module.exports = 7\n")).toBe("7")
    })

    it("shims __dirname from __filename with const, as before Vite 8 support", async () => {
        const code = await loadFile("reads.js", "export default __dirname\n")
        expect(code).toContain("const __filename = __node_loader_fileURLToPath(import.meta.url)")
        expect(code).toContain("const __dirname = __node_loader_dirname(__filename)")
    })

    // Kept as it was: any `var __commonJS =` in esbuild's output counts as
    // CommonJS. Vite 8 tells esbuild's own wrapper apart (see below).
    it("treats an ESM file with its own var __commonJS as CommonJS", async () => {
        const source = "var __commonJS = 5\nexport const value = __commonJS\n"
        expect(await loadFile("esm-helper.js", source)).toContain(CJS_SHIM)
    })

    it("transforms with the esbuild the installed Vite depends on", async () => {
        const { requireFromVite } = await import("../../src/vite/toolchain.js")
        expect(requireFromVite).toHaveBeenCalledWith("esbuild")
        // This repo has both, so the choice matters: Vite 6 depends on an older esbuild.
        const viteEsbuild = vi.mocked(requireFromVite).mock.results[0].value as { version: string }
        const ownEsbuild = createRequire(import.meta.url)("esbuild") as { version: string }
        expect(viteEsbuild.version).not.toBe(ownEsbuild.version)
    })
})

describe("node-loader on Vite 8", () => {
    beforeEach(() => importLoader(true))

    it("transforms with catalyst-core's own esbuild", async () => {
        const { requireFromVite } = await import("../../src/vite/toolchain.js")
        expect(requireFromVite).not.toHaveBeenCalled()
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

        it("wraps an unbound module even when a nested scope declares module", async () => {
            const source =
                "function f() { const module = {}; return module }\nmodule.exports = { a: typeof f() }\n"
            expect(await loadFile("nested-module.js", source)).toContain(CJS_SHIM)
            expect(await run("nested-module", source, "entry.default.a")).toBe("object")
        })

        it.each([
            ["with a default export", "export default value\n"],
            ["without a default export", ""],
        ])("leaves a bundled __commonJS helper alone %s", async (_label, exportLine) => {
            const source = `var __commonJS = (cb, mod) => function __require() {
    return mod || (0, cb[Object.keys(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports
}
var require_x = __commonJS({ "x.js"(exports, module) { module.exports = 41 } })
const value = require_x() + 1
${exportLine}console.log("RESULT own-commonjs-helper", value)
`
            expect(await loadFile("own-helper.js", source)).not.toContain(CJS_SHIM)
            expect(await run("own-helper", source, "")).toBe("RESULT own-commonjs-helper 42\n")
        })

        it("leaves an ESM file with a named export and its own var __commonJS alone", async () => {
            const source = "var __commonJS = 5\nexport const value = __commonJS\n"
            expect(await loadFile("esm-helper.js", source)).not.toContain(CJS_SHIM)
            expect(await run("esm-helper", source, "entry.value")).toBe("5")
        })

        it.each(["const", "var"])("still wraps CommonJS that declares %s __commonJS", async (kind) => {
            const source = `${kind} __commonJS = 5\nmodule.exports = __commonJS\n`
            expect(await loadFile("cjs-helper.js", source)).toContain(CJS_SHIM)
            expect(await run("cjs-helper", source)).toBe("5")
        })

        it("leaves a script with a direct eval alone and keeps its own __dirname", async () => {
            const source = 'var a=1,__dirname="/own",b=eval("2")\nconsole.log(__dirname, b)\n'
            expect(await loadFile("eval-list.js", source)).not.toContain(CJS_SHIM)
            expect(await run("eval-list", source, "")).toBe("/own 2\n")
        })
    })

    describe("own declarations of CommonJS names", () => {
        // The shim prepends `var module`/`var exports`; wrapping a file that
        // declares them itself fails with "Identifier 'module' has already been declared".
        it.each(["module", "exports"])("leaves a script that declares const %s alone", async (name) => {
            const source = `const ${name} = { a: 1 }\nglobalThis.out = ${name}.a\n`
            expect(await loadFile(`own-${name}.js`, source)).not.toContain(CJS_SHIM)
        })

        describe.each(["module", "exports"])("own %s", (name) => {
            it.each([
                ["const", `const ${name} = { a: 1 }`, `${name}.a`, "1"],
                ["let", `let ${name} = { a: 2 }`, `${name}.a`, "2"],
                ["var", `var ${name} = { a: 3 }`, `${name}.a`, "3"],
                ["a function", `function ${name}() { return 4 }`, `${name}()`, "4"],
                ["a class", `class ${name} { static a = 5 }`, `${name}.a`, "5"],
                ["a default import", `import ${name} from "./dep.js"`, name, "dep"],
                ["a named import", `import { foo as ${name} } from "./dep.js"`, name, "named"],
                ["object destructuring", `const { ${name} } = { ${name}: 6 }`, name, "6"],
                ["array destructuring", `const [${name}] = [7]`, name, "7"],
                ["const after top-level await", `await Promise.resolve()\nconst ${name} = 8`, name, "8"],
            ])("runs a file that binds it with %s", async (_label, declaration, read, value) => {
                const source = `${declaration}\nconsole.log(${read})\n`
                expect(await run(`own-${name}`, source, "")).toBe(`${value}\n`)
            })
        })

        it("runs a script that declares both module and exports", async () => {
            const source = `const module = { exports: {} }
const exports = module.exports
exports.a = 9
console.log(module.exports.a)
`
            expect(await run("own-both", source, "")).toBe("9\n")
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

        it("keeps an uninitialized let __dirname binding", async () => {
            const source = "let __dirname;\nexport default __dirname\n"
            expect(await run("own-let-dirname", source)).toBe("undefined")
        })

        it.each([
            ["destructured", 'const { __dirname } = { __dirname: "own" }', "__dirname"],
            ["a function", "function __dirname() {}", "typeof __dirname"],
            ["a class", "class __dirname {}", "typeof __dirname"],
            ["an import", 'import __dirname from "./dep.js"', "__dirname"],
            ["a block-level var", '{ var __dirname = "own" }', "__dirname"],
            ["the middle of a declaration list", 'const a = 1, __dirname = "own", b = 2', "__dirname"],
            ["an export", 'export const __dirname = "own"', "__dirname"],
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
            ["a catch parameter", "try { throw 1 } catch (__dirname) {}"],
            ["a for-of binding", "for (const __dirname of [1]) {}"],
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

        it.each([
            ["a catch parameter", "try { throw 1 } catch (__filename) {}"],
            ["a for-of binding", "for (const __filename of [1]) {}"],
        ])("still shims __filename when only %s declares it", async (_label, binding) => {
            const value = await run("shim-filename", `${binding}\nexport default __filename\n`)
            expect(value).toBe(path.join(fs.realpathSync(dir), "shim-filename.out.mjs"))
        })

        it("adds no require shim when the file destructures its own require", async () => {
            const source = 'const { require } = { require: (x) => "own:" + x }\nexport default require("q")\n'
            expect(await run("own-require", source)).toBe("own:q")
        })

        it("adds no require shim when the file imports its own require", async () => {
            const source = 'import { x as require } from "./dep.js"\nexport default require("q")\n'
            expect(await run("imported-require", source)).toBe("own:q")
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
