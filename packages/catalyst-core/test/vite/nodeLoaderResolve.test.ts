import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// node-loader.mjs beyond the transform grid in nodeLoader.test.ts: how its
// resolve hook finds app files (aliases, extensionless and directory imports,
// the CJS fallback for bare specifiers) and how its load hook wraps CommonJS
// and shims __dirname / require for ESM app files. Runs on the repo's Vite (6)
// unless a case sets toolchain.vite8.

const toolchain = vi.hoisted(() => ({ vite8: false }))
vi.mock("../../src/vite/toolchain.js", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/vite/toolchain.js")>()),
    isVite8: () => toolchain.vite8,
}))

// The __dirname each major's shim derives: Vite 6 keeps the form it had before
// Vite 8 support; Vite 8 reads the module URL, since __filename may be the file's own.
const dirnameShim = {
    6: "__node_loader_dirname(__filename)",
    8: "__node_loader_dirname(__node_loader_fileURLToPath(import.meta.url))",
}

async function loadOn(major: 6 | 8, relativePath: string, next: unknown) {
    toolchain.vite8 = major === 8
    vi.resetModules()
    const loader = await import("../../src/vite/node-loader.mjs")
    return loader.load(url(relativePath), {}, next)
}

type Hook = (specifier: string, context: object, next: unknown) => Promise<any>

let dir: string
let resolve: Hook
let load: Hook

function write(relativePath: string, content = "") {
    const file = path.join(dir, relativePath)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content)
    return file
}

const url = (relativePath: string) => pathToFileURL(path.join(dir, relativePath)).href

beforeEach(async () => {
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-node-loader-")))
    write(
        "package.json",
        JSON.stringify({ type: "module", _moduleAliases: { "@app": "src", "@cfg": "src/config.js" } })
    )
    vi.resetModules()
    vi.stubEnv("src_path", dir)
    ;({ resolve, load } = await import("../../src/vite/node-loader.mjs"))
})

afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    toolchain.vite8 = false
    fs.rmSync(dir, { recursive: true, force: true })
})

describe("resolve", () => {
    const parent = () => ({ parentURL: url("src/index.js") })
    const passThrough = vi.fn(async (specifier: string) => ({ url: specifier, passedThrough: true }))
    const notFound = (code = "ERR_MODULE_NOT_FOUND") =>
        vi.fn(async () => {
            throw Object.assign(new Error("not found"), { code })
        })

    it("resolves an alias to a .jsx file directly, since Node's resolver cannot", async () => {
        write("src/components/Button.jsx")
        expect(await resolve("@app/components/Button", parent(), passThrough)).toEqual({
            url: url("src/components/Button.jsx"),
            shortCircuit: true,
        })
    })

    it("hands an alias that resolves to a .js file to the next resolver as a file URL", async () => {
        write("src/config.js")
        expect(await resolve("@cfg", parent(), passThrough)).toEqual({
            url: url("src/config.js"),
            passedThrough: true,
        })
    })

    it("resolves an alias to a directory's index file", async () => {
        write("src/utils/index.ts")
        expect((await resolve("@app/utils", parent(), passThrough)).url).toBe(url("src/utils/index.ts"))
    })

    it("resolves extensionless relative imports and .js imports of .jsx files", async () => {
        write("src/a.mjs")
        write("src/Page.jsx")
        expect(await resolve("./a", parent(), passThrough)).toEqual({
            url: url("src/a.mjs"),
            shortCircuit: true,
        })
        expect((await resolve("./Page.js", parent(), passThrough)).url).toBe(url("src/Page.jsx"))
    })

    it("passes through a relative import it cannot find, and an unknown alias path", async () => {
        expect((await resolve("./nope", parent(), passThrough)).passedThrough).toBe(true)
        expect((await resolve("@app/nope", parent(), passThrough)).passedThrough).toBe(true)
    })

    it("passes through a relative import whose parent is missing or not a file URL", async () => {
        expect((await resolve("./a", {}, passThrough)).passedThrough).toBe(true)
        const dataParent = { parentURL: "data:text/javascript,export default 1" }
        expect((await resolve("./a", dataParent, passThrough)).passedThrough).toBe(true)
    })

    it("falls back to CommonJS resolution for a bare specifier Node's ESM resolver rejects", async () => {
        write("node_modules/legacy/package.json", JSON.stringify({ name: "legacy", main: "lib/main" }))
        write("node_modules/legacy/lib/main.js", "module.exports = 1")
        expect(await resolve("legacy", parent(), notFound())).toEqual({
            url: url("node_modules/legacy/lib/main.js"),
            shortCircuit: true,
        })
    })

    it("retries a relative directory import after ERR_UNSUPPORTED_DIR_IMPORT", async () => {
        // The first relative attempt misses (no index yet) and the next resolver
        // throws; by the retry the index exists, as when a sibling build step
        // writes it in between.
        const next = vi.fn(async () => {
            write("src/late/index.js")
            throw Object.assign(new Error("dir import"), { code: "ERR_UNSUPPORTED_DIR_IMPORT" })
        })
        expect(await resolve("./late", parent(), next)).toEqual({
            url: url("src/late/index.js"),
            shortCircuit: true,
        })
    })

    it("rethrows when no fallback finds the module, and for any other error", async () => {
        await expect(resolve("missing-pkg", parent(), notFound())).rejects.toThrow("not found")
        await expect(resolve("missing-pkg", {}, notFound())).rejects.toThrow("not found")
        await expect(resolve("./gone", parent(), notFound())).rejects.toThrow("not found")
        await expect(resolve("x", parent(), notFound("ERR_OTHER"))).rejects.toThrow("not found")
    })
})

describe("load", () => {
    const defaultLoad = vi.fn(async (u: string) => ({ url: u, fromDefault: true }))

    it("leaves non-file URLs and non-JS files to the default loader", async () => {
        expect((await load("node:fs", {}, defaultLoad)).fromDefault).toBe(true)
        write("src/data.json", "{}")
        expect((await load(url("src/data.json"), {}, defaultLoad)).fromDefault).toBe(true)
    })

    it("wraps a .cjs file as ESM with its valid named exports", async () => {
        write("src/lib.cjs", "module.exports = { a: 1, default: 2, class: 3, 'b-c': 4, _ok: 5 }")
        const { source, format } = await load(url("src/lib.cjs"), {}, defaultLoad)
        expect(format).toBe("module")
        expect(source).toContain("export default __mod;")
        expect(source).toContain('export const a = __mod["a"];')
        expect(source).toContain('export const _ok = __mod["_ok"];')
        expect(source).not.toMatch(/export const (default|class|b-c) /)
    })

    it("falls back to the default loader when a CJS file throws while loading", async () => {
        write("src/bad.cjs", "throw new Error('nope')")
        expect((await load(url("src/bad.cjs"), {}, defaultLoad)).fromDefault).toBe(true)
    })

    it("wraps CommonJS packages in node_modules", async () => {
        write("node_modules/plain/package.json", JSON.stringify({ name: "plain" }))
        write("node_modules/plain/index.js", "exports.x = 1")
        expect((await load(url("node_modules/plain/index.js"), {}, defaultLoad)).source).toContain(
            'export const x = __mod["x"];'
        )
    })

    it("treats a package with an unreadable package.json as CommonJS, then defers to Node's error", async () => {
        // Node's own require rejects the invalid package.json, so the wrapper
        // cannot be built and the default loader reports the real problem.
        write("node_modules/broken/package.json", "{ nope")
        write("node_modules/broken/index.js", "exports.y = 1")
        expect((await load(url("node_modules/broken/index.js"), {}, defaultLoad)).fromDefault).toBe(true)
    })

    it("treats a node_modules file with no package.json above it as CommonJS", async () => {
        // A tree outside `dir`, whose package.json would otherwise be found.
        const bare = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-node-loader-bare-")))
        try {
            const file = path.join(bare, "node_modules", "nopkg", "index.js")
            fs.mkdirSync(path.dirname(file), { recursive: true })
            fs.writeFileSync(file, "exports.w = 1")
            expect((await load(pathToFileURL(file).href, {}, defaultLoad)).source).toContain(
                'export const w = __mod["w"];'
            )
        } finally {
            fs.rmSync(bare, { recursive: true, force: true })
        }
    })

    it("leaves ESM .js files in node_modules to the default loader", async () => {
        write("node_modules/esm/package.json", JSON.stringify({ type: "module" }))
        write("node_modules/esm/index.js", "export const z = 1")
        expect((await load(url("node_modules/esm/index.js"), {}, defaultLoad)).fromDefault).toBe(true)
    })

    it("returns a node_modules .jsx file untouched when it does not compile", async () => {
        write("node_modules/esm/package.json", JSON.stringify({ type: "module" }))
        const source = "export const C = () => <div"
        write("node_modules/esm/C.jsx", source)
        expect((await load(url("node_modules/esm/C.jsx"), {}, defaultLoad)).source).toBe(source)
    })

    it.each([6, 8] as const)(
        "shims __dirname, __filename and require for ESM app files that use them on Vite %i",
        async (major) => {
            write("src/esm.js", 'export const p = __dirname + require("./x")\n')
            const { source } = await loadOn(major, "src/esm.js", defaultLoad)
            expect(source).toContain("__node_loader_fileURLToPath(import.meta.url)")
            expect(source).toContain(dirnameShim[major])
            expect(source).toContain("__node_loader_createRequire(import.meta.url)")
        }
    )

    it("does not shim what the file already declares", async () => {
        const declared = [
            'import { createRequire } from "module"',
            "const __filename = 'f'",
            "const __dirname = 'd'",
            "const require = createRequire(import.meta.url)",
            'export const x = require("./x")',
        ].join("\n")
        write("src/declared.js", declared)
        const { source } = await load(url("src/declared.js"), {}, defaultLoad)
        expect(source).not.toContain("__node_loader_")

        write("src/fnreq.js", 'function require(id) { return id }\nexport const y = require("y")\n')
        expect((await load(url("src/fnreq.js"), {}, defaultLoad)).source).not.toContain(
            "__node_loader_createRequire"
        )
    })

    it.each([6, 8] as const)(
        "shims require and __dirname in a CommonJS app file on Vite %i",
        async (major) => {
            write("src/cjs.js", 'const dep = require("./dep")\nmodule.exports = __dirname + dep\n')
            const { source } = await loadOn(major, "src/cjs.js", defaultLoad)
            expect(source).toContain("var module = { exports: {} }")
            expect(source).toContain("__node_loader_createRequire(import.meta.url)")
            expect(source).toContain(dirnameShim[major])
        }
    )

    it("returns the shimmed source as-is when a CommonJS app file does not compile after shimming", async () => {
        // `let exports` is fine on its own but clashes with the shim's `var exports`.
        write("src/clash.js", "let exports = {}\nmodule.exports = exports\n")
        const { source } = await load(url("src/clash.js"), {}, defaultLoad)
        expect(source).toContain("var exports = module.exports;\nlet exports = {}")
    })

    it("returns an ESM app file with only the shims when it does not compile", async () => {
        write("src/broken.js", "export const a = <div\n")
        const { source } = await load(url("src/broken.js"), {}, defaultLoad)
        expect(source).toContain("export const a = <div")
        expect(source).toContain("__node_loader_fileURLToPath")
    })
})
