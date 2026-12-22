import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { createRequire } from "node:module"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { loaderImportArg } from "../../src/scripts/scriptUtils.js"

const srcDir = path.resolve(__dirname, "../../src")
const react = "const React = { createElement: (tag, props) => ({ tag, props }) }\n"
const sum = "0" + " + 1".repeat(60000)

// Scripts with no exports report their value through globalThis.fixtureValue.
type Fixture = [source: string, expected: number | Record<string, unknown>]

const fixtures: Record<string, Fixture> = {
    "const-module.js": ["const module = { exports: 1 }\nglobalThis.fixtureValue = module.exports", 1],
    "let-module.js": [
        "await Promise.resolve()\nlet module = { exports: 2 }\nexport default module.exports",
        { default: 2 },
    ],
    "var-module.js": ["var module = { exports: 3 }\nglobalThis.fixtureValue = module.exports", 3],
    "const-exports.js": ["const exports = { x: 4 }\nexport default exports.x", { default: 4 }],
    "let-exports.js": ["let exports = { x: 5 }\nexport const x = exports.x", { x: 5 }],
    "var-exports.js": ["var exports = { x: 6 }\nglobalThis.fixtureValue = exports.x", 6],
    "jsx.jsx": [
        react + 'export default <div id="plain" />',
        { default: { tag: "div", props: { id: "plain" } } },
    ],
    "jsx-with-module.js": [
        react + 'const module = { id: "own" }\nglobalThis.fixtureValue = <span id={module.id} />',
        { tag: "span", props: { id: "own" } },
    ],
    "module-exports.js": ["module.exports = { x: 7 }", { default: { x: 7 } }],
    "exports-property.js": ["exports.x = 8", { default: { x: 8 } }],
    "es-module-marker.js": [
        'Object.defineProperty(exports, "__esModule", { value: true, enumerable: true })',
        { default: { __esModule: true } },
    ],
    "server-chunk.js": [
        'import{foo as f}from"./dep.js";var probeBase=String(Math.floor(+Math.random()))+`x`,' +
            "probeParts=[probeBase,`y`],__dirname=(import.meta.url?String(import.meta.url):`/`).replace(/[^/]*$/,``)," +
            "evalResult=eval(`1 + 1`);export{evalResult,f};",
        { evalResult: 2, f: 42 },
    ],
    "own-commonjs-helper.js": [
        `var __commonJS = (cb, mod) => function __require() {
    return mod || (0, cb[Object.keys(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports
}
var require_x = __commonJS({ "x.js"(exports, module) { module.exports = 41 } })
const value = require_x() + 1
export default value
console.log("RESULT own-commonjs-helper", value)
`,
        { default: 42 },
    ],
    "long-sum-esm.js": [`export default ${sum}`, { default: 60000 }],
    "long-sum-cjs.js": [`module.exports = { v: ${sum} }`, { default: { v: 60000 } }],
}

const files = Object.keys(fixtures)
// Vite 6 keeps the loader it had before Vite 8 support, which fails these two;
// telling esbuild's own CommonJS wrapper apart is a Vite 8 fix.
const vite8Only = new Set(["server-chunk.js", "own-commonjs-helper.js"])

// The hook reads the Vite major from the installed Vite, as it does in an app.
// This repo installs Vite 6, so the Vite 8 run uses a copy of the loader whose
// node_modules has a Vite 8 package.json (the loader reads only its version)
// and catalyst-core's own esbuild.
function vite8LoaderCopy(root: string) {
    for (const file of [
        "vite/node-loader.mjs",
        "vite/dependencyPath.mjs",
        "vite/resolveWithExtensions.mjs",
        "vite/toolchain.js",
        "vite/moduleAliases.js",
        "errors/registry.js",
    ]) {
        fs.mkdirSync(path.join(root, "src", path.dirname(file)), { recursive: true })
        fs.copyFileSync(path.join(srcDir, file), path.join(root, "src", file))
    }
    fs.writeFileSync(path.join(root, "package.json"), '{"type":"module"}')
    fs.mkdirSync(path.join(root, "node_modules/vite"), { recursive: true })
    fs.writeFileSync(path.join(root, "node_modules/vite/package.json"), '{"name":"vite","version":"8.4.3"}')
    const esbuild = path.dirname(createRequire(path.join(srcDir, "noop.js")).resolve("esbuild/package.json"))
    fs.symlinkSync(esbuild, path.join(root, "node_modules/esbuild"), "dir")
    return path.join(root, "src/vite/node-loader.mjs")
}

function runFixtures(loaderPath: string) {
    const results = new Map<string, unknown>()
    {
        const app = fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-node-loader-runtime-"))
        try {
            fs.writeFileSync(path.join(app, "package.json"), '{"type":"module"}')
            fs.writeFileSync(path.join(app, "dep.js"), "export const foo = 42\n")
            for (const file of files) {
                fs.writeFileSync(path.join(app, file), fixtures[file][0])
            }
            // One Node process registers the real hook, and an import error in
            // one fixture doesn't prevent the rest from running.
            fs.writeFileSync(
                path.join(app, "run.mjs"),
                `for (const file of ${JSON.stringify(files)}) {
    globalThis.fixtureValue = undefined
    try {
        const namespace = await import("./" + file)
        console.log(JSON.stringify({ file, value: globalThis.fixtureValue ?? namespace }))
    } catch (error) {
        console.log(JSON.stringify({ file, error: error.stack ?? String(error) }))
    }
}
`
            )
            const args = ["--import", loaderImportArg(loaderPath), "run.mjs"]
            const output = execFileSync(process.execPath, args, {
                cwd: app,
                encoding: "utf8",
                // Deliberately don't inherit Node flags.
                env: { PATH: process.env.PATH, HOME: process.env.HOME, src_path: app },
                timeout: 10_000,
            })
            for (const line of output.split("\n")) {
                if (!line.startsWith("{")) continue // Ignore the fixture's own console output.
                const { file, ...result } = JSON.parse(line)
                results.set(file, result)
            }
        } finally {
            fs.rmSync(app, { recursive: true, force: true })
        }
    }
    return results
}

describe("node-loader registered in Node on Vite 6", () => {
    let results: Map<string, unknown>
    beforeAll(() => {
        results = runFixtures(path.join(srcDir, "vite/node-loader.mjs"))
    })

    it.each(files.filter((file) => !vite8Only.has(file)))("loads %s", (file) => {
        const [, value] = fixtures[file]
        expect(results.get(file)).toEqual({ value })
    })
})

describe("node-loader registered in Node on Vite 8", () => {
    const core = fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-node-loader-vite8-"))
    let results: Map<string, unknown>
    beforeAll(() => {
        results = runFixtures(vite8LoaderCopy(core))
    })
    afterAll(() => fs.rmSync(core, { recursive: true, force: true }))

    it.each(files)("loads %s", (file) => {
        const [, value] = fixtures[file]
        expect(results.get(file)).toEqual({ value })
    })
})
