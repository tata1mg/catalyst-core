import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
    resolveAliasedSpecifier,
    resolveRelativeFallback,
    resolvedAliases,
} from "../../src/vite/bun-loader.mjs"

// Bun accepts Node's module.register() but never calls the hooks, so on Bun
// node-loader.mjs does nothing and bun-loader.mjs (a Bun.plugin installed with
// --preload) resolves `_moduleAliases` and the .js -> .jsx swap instead.

const bunLoader = fileURLToPath(new URL("../../src/vite/bun-loader.mjs", import.meta.url))
// No shell: arguments go to Bun as-is, so paths with spaces stay intact on Windows too.
const hasBun = spawnSync("bun", ["--version"], { stdio: "ignore" }).status === 0

// Extra preloads run after bun-loader.mjs, so their plugins sit behind it.
function runBun(entry: string, extraPreloads: string[] = []) {
    const preloads = [bunLoader, ...extraPreloads].flatMap((file) => ["--preload", file])
    const result = spawnSync("bun", [...preloads, entry], {
        cwd: app,
        env: { ...process.env, src_path: app },
        encoding: "utf8",
    })
    expect(result.error).toBeUndefined()
    expect(result.status, result.stderr).toBe(0)
    return JSON.parse(result.stdout.trim())
}

let app: string

function write(relativePath: string, content: string) {
    const file = path.join(app, relativePath)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content)
}

beforeEach(() => {
    app = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "bun-loader-")))
    write(
        "package.json",
        JSON.stringify({
            type: "module",
            _moduleAliases: { "@api": "api.js", "@containers": "src/js/containers", "#internal": "api.js" },
        })
    )
    write("api.js", "export const api = 'api'\n")
    write("src/js/containers/Home/index.jsx", "export default 'home'\n")
    write("src/js/containers/Card.jsx", "export const card = 'card'\n")
    write("src/js/containers/file#1.js", "export default 'file#1'\n")
})

afterEach(() => {
    fs.rmSync(app, { recursive: true, force: true })
})

describe("resolveAliasedSpecifier", () => {
    it("resolves an alias to a file and an alias subpath to a directory index", () => {
        const aliases = resolvedAliases(app)
        expect(resolveAliasedSpecifier("@api", aliases)).toBe(path.join(app, "api.js"))
        expect(resolveAliasedSpecifier("@containers/Home", aliases)).toBe(
            path.join(app, "src/js/containers/Home/index.jsx")
        )
    })

    it("swaps .js for the .jsx file that exists", () => {
        expect(resolveAliasedSpecifier("@containers/Card.js", resolvedAliases(app))).toBe(
            path.join(app, "src/js/containers/Card.jsx")
        )
    })

    it("keeps a query on the resolved path", () => {
        expect(resolveAliasedSpecifier("@api?raw", resolvedAliases(app))).toBe(
            path.join(app, "api.js") + "?raw"
        )
    })

    // Bun reads `#` as part of a file name, and an alias may start with it.
    it("treats # as part of the name", () => {
        const aliases = resolvedAliases(app)
        expect(resolveAliasedSpecifier("#internal", aliases)).toBe(path.join(app, "api.js"))
        expect(resolveAliasedSpecifier("@containers/file#1.js", aliases)).toBe(
            path.join(app, "src/js/containers/file#1.js")
        )
    })

    it("leaves non-matching and prefix-only specifiers alone", () => {
        const aliases = resolvedAliases(app)
        expect(resolveAliasedSpecifier("react", aliases)).toBeNull()
        // "@apiary" starts with "@api" but is a different package.
        expect(resolveAliasedSpecifier("@apiary/client", aliases)).toBeNull()
        expect(resolveAliasedSpecifier("@containers/Missing", aliases)).toBeNull()
    })
})

describe("resolveRelativeFallback", () => {
    const importer = () => path.join(app, "src/js/containers/Home/index.jsx")

    it("finds ./x.jsx for a missing ./x.js", () => {
        expect(resolveRelativeFallback("../Card.js", importer())).toBe(
            path.join(app, "src/js/containers/Card.jsx")
        )
    })

    it("keeps a query on the stand-in", () => {
        expect(resolveRelativeFallback("../Card.js?raw", importer())).toBe(
            path.join(app, "src/js/containers/Card.jsx") + "?raw"
        )
    })

    // Anything Bun resolves on its own must reach Bun untouched, or the
    // plugin changes what the import means.
    it("defers to Bun for every import it resolves itself", () => {
        write("src/js/containers/Both.js", "")
        // Not a .js import: extensionless, directory, other extensions.
        expect(resolveRelativeFallback("../Card", importer())).toBeNull()
        expect(resolveRelativeFallback("../Home", importer())).toBeNull()
        expect(resolveRelativeFallback("../Card.jsx", importer())).toBeNull()
        // The .js file exists, with or without a query.
        expect(resolveRelativeFallback("../Both.js", importer())).toBeNull()
        expect(resolveRelativeFallback("../Both.js?raw", importer())).toBeNull()
        // Bun's own resolver finds it (.js mapped to .ts, or to x.js.ts).
        const requests: string[] = []
        const nativeFinds = (request: string) => (requests.push(request), true)
        expect(resolveRelativeFallback("../Card.js?raw", importer(), nativeFinds)).toBeNull()
        expect(requests).toEqual(["../Card.js"])
    })

    it("still looks for a stand-in when a directory has the .js name", () => {
        fs.mkdirSync(path.join(app, "src/js/containers/Card.js"))
        expect(resolveRelativeFallback("../Card.js", importer())).toBe(
            path.join(app, "src/js/containers/Card.jsx")
        )
    })

    it("lets errors from Bun's resolver through instead of swapping", () => {
        const blocked = () => {
            throw new Error("blocked")
        }
        expect(() => resolveRelativeFallback("../Card.js", importer(), blocked)).toThrow("blocked")
    })

    it("defers to Bun when the literal path exists or the importer is a dependency", () => {
        expect(resolveRelativeFallback("../Card.jsx", importer())).toBeNull()
        expect(
            resolveRelativeFallback(
                "../Card.js",
                path.join(app, "node_modules/pkg/src/js/containers/Home/index.js")
            )
        ).toBeNull()
        expect(resolveRelativeFallback("./x.js", undefined)).toBeNull()
    })
})

// The hooks as registered, against a stand-in Bun, so this part is also checked
// (and measured) where Bun is not installed. The tests below use a real Bun.
describe("the registered plugin", () => {
    type Hook = (args: { path: string; importer: string }) => { path: string } | undefined

    async function register(resolveSync: (request: string, directory: string) => string) {
        const hooks: { filter: RegExp; hook: Hook }[] = []
        const onResolve = ({ filter }: { filter: RegExp }, hook: Hook) => hooks.push({ filter, hook })
        vi.stubEnv("src_path", app)
        vi.stubGlobal("Bun", {
            resolveSync,
            plugin: ({ setup }: { setup: (build: unknown) => void }) => setup({ onResolve }),
        })
        vi.resetModules()
        await import("../../src/vite/bun-loader.mjs")
        return hooks
    }

    const notFound = (specifier: string) =>
        Object.assign(new Error("not found"), { code: "ERR_MODULE_NOT_FOUND", specifier })

    afterEach(() => {
        vi.unstubAllGlobals()
        vi.unstubAllEnvs()
        vi.resetModules()
    })

    it("sends only alias specifiers to the alias hook", async () => {
        const [{ filter, hook }] = await register(() => "")
        for (const path of ["@api", "@api?raw", "@containers/Card", "#internal"]) expect(path).toMatch(filter)
        for (const path of ["@apis", "@api-client", "react", "./@api"]) expect(path).not.toMatch(filter)
        const importer = path.join(app, "main.js")
        expect(hook({ path: "@containers/Card", importer })).toEqual({
            path: path.join(app, "src/js/containers/Card.jsx"),
        })
        expect(hook({ path: "@containers/Missing", importer })).toBeUndefined()
    })

    it("swaps .js for .jsx only when Bun cannot resolve the import", async () => {
        const importer = path.join(app, "src/js/containers/main.js")
        const request = { path: "./Card.js", importer }

        const missing = await register((specifier) => {
            throw notFound(specifier)
        })
        expect(missing[1].hook(request)).toEqual({ path: path.join(app, "src/js/containers/Card.jsx") })

        const found = await register(() => "/resolved/by/bun.js")
        expect(found[1].hook(request)).toBeUndefined()
    })

    it("stands aside while Bun runs the hook again for its own lookup", async () => {
        const inner: unknown[] = []
        const hooks = await register((specifier, directory) => {
            inner.push(hooks[1].hook({ path: specifier, importer: directory }))
            throw notFound(specifier)
        })
        const importer = path.join(app, "src/js/containers/main.js")
        expect(hooks[1].hook({ path: "./Card.js", importer })).toBeDefined()
        expect(inner).toEqual([undefined])
    })

    it("rethrows an error that is not about the requested file", async () => {
        const hooks = await register(() => {
            throw new Error("from another plugin")
        })
        const importer = path.join(app, "src/js/containers/main.js")
        expect(() => hooks[1].hook({ path: "./Card.js", importer })).toThrow("from another plugin")
    })
})

describe.skipIf(!hasBun)("bun --preload bun-loader.mjs", () => {
    it("resolves aliases and the .js -> .jsx swap in ESM and CommonJS", () => {
        write(
            "server/index.js",
            [
                'import { api } from "@api"',
                'import home from "@containers/Home"',
                'import { card } from "../src/js/containers/Card.js"',
                'import { createRequire } from "node:module"',
                'const viaRequire = createRequire(import.meta.url)("@api").api',
                "console.log(JSON.stringify({ api, home, card, viaRequire }))",
            ].join("\n")
        )
        expect(runBun(path.join(app, "server/index.js"))).toEqual({
            api: "api",
            home: "home",
            card: "card",
            viaRequire: "api",
        })
    })

    it("leaves imports Bun resolves itself unchanged: ?raw, .ts over .js, x.js.ts over x.jsx", () => {
        write("server/thing.js", "export default 'js'\n")
        write("server/thing.ts", "export default 'ts'\n")
        write("server/card.js.ts", "export default 'card.js.ts'\n")
        write("server/card.jsx", "export default 'card.jsx'\n")
        write(
            "server/probe.js",
            [
                'import raw from "./thing.js?raw"',
                'import aliasedRaw from "@api?raw"',
                'import preferred from "./thing"',
                'import appended from "./card.js"',
                "console.log(JSON.stringify({ raw, aliasedRaw, preferred, appended }))",
            ].join("\n")
        )
        expect(runBun(path.join(app, "server/probe.js"))).toEqual({
            raw: "export default 'js'\n",
            aliasedRaw: "export const api = 'api'\n",
            preferred: "ts",
            appended: "card.js.ts",
        })
    })

    it("treats # as part of the name: #-aliases and file#1.js", () => {
        write(
            "server/hash.js",
            [
                'import { api } from "#internal"',
                'import aliased from "@containers/file#1.js"',
                'import relative from "../src/js/containers/file#1.js"',
                "console.log(JSON.stringify({ api, aliased, relative }))",
            ].join("\n")
        )
        expect(runBun(path.join(app, "server/hash.js"))).toEqual({
            api: "api",
            aliased: "file#1",
            relative: "file#1",
        })
    })

    it("swaps .js for .jsx when an empty directory has the .js name", () => {
        fs.mkdirSync(path.join(app, "src/js/containers/Card.js"))
        write(
            "server/dir.js",
            'import { card } from "../src/js/containers/Card.js"\nconsole.log(JSON.stringify({ card }))'
        )
        expect(runBun(path.join(app, "server/dir.js"))).toEqual({ card: "card" })
    })

    // Bun runs every plugin's hooks again while bun-loader asks it whether it
    // can resolve an import, so another plugin's errors and nested requires
    // happen inside that lookup.
    it("keeps other plugins' errors and nested imports working", () => {
        write("server/helper.jsx", "module.exports = 'helper'\n")
        write("server/card.jsx", "export default 'card'\n")
        write(
            "server/other-plugin.js",
            [
                "Bun.plugin({",
                '    name: "other",',
                "    setup(build) {",
                "        build.onResolve({ filter: /^\\.\\/blocked\\.js$/ }, () => {",
                '            throw new Error("blocked by plugin")',
                "        })",
                "        build.onResolve({ filter: /^\\.\\/card\\.js$/ }, () => {",
                '            globalThis.helper ??= require("./helper.js")',
                "        })",
                "    },",
                "})",
            ].join("\n")
        )
        write(
            "server/plugins.js",
            [
                'import card from "./card.js"',
                "let blocked",
                "try {",
                '    await import("./blocked.js")',
                "} catch (error) {",
                "    blocked = error.message",
                "}",
                "console.log(JSON.stringify({ card, helper: globalThis.helper, blocked }))",
            ].join("\n")
        )
        write("server/blocked.jsx", "export default 'blocked.jsx'\n")
        expect(
            runBun(path.join(app, "server/plugins.js"), [path.join(app, "server/other-plugin.js")])
        ).toEqual({
            card: "card",
            helper: "helper",
            blocked: "blocked by plugin",
        })
    })
})
