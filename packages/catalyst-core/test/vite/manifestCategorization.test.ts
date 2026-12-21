import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { build, parseAst } from "vite"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { manifestCategorizationPlugin } from "../../src/vite/manifest-categorization-plugin.js"
import { isVite8 } from "../../src/vite/toolchain.js"
import { loadWorkspaceVite8 } from "./workspaceVite8.js"

vi.mock("../../src/vite/toolchain.js", async (importOriginal) => {
    const actual = await importOriginal<typeof import("../../src/vite/toolchain.js")>()
    const isVite8 = vi.fn(() => false)
    return {
        ...actual,
        isVite8,
        filteredHook: (hook: { handler: unknown }) => (isVite8() ? hook : hook.handler),
    }
})

// The plugin writes build/.vite/asset-categories.json, which the server's
// ChunkExtractor reads to decide which JS/CSS each route ships: essential
// (entry + static closure), ssrTrue / ssrFalse (split() targets) and orphan.
// These cases drive its hooks in build order -- transform, buildEnd,
// generateBundle, closeBundle -- with a hand-built bundle and Vite manifest.

type Plugin = ReturnType<typeof manifestCategorizationPlugin>

let dir: string
const src = (file: string) => path.join(dir, "src", file)

beforeEach(() => {
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-manifest-")))
    vi.stubEnv("src_path", dir)
    vi.stubEnv("BUILD_OUTPUT_PATH", "")
    vi.mocked(isVite8).mockReturnValue(false)
})

afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    fs.rmSync(dir, { recursive: true, force: true })
})

// Vite runs the transform with `this.parse` (Rollup's ESTree parser).
function transform(plugin: Plugin, code: string, id: string) {
    const hook = plugin.transform as unknown
    const fn = typeof hook === "function" ? hook : (hook as { handler: Function }).handler
    return fn.call({ parse: parseAst }, code, id)
}

function buildEnd(plugin: Plugin, resolveFn: (importPath: string, importer: string) => unknown) {
    return plugin.buildEnd.call({ resolve: async (p: string, i: string) => resolveFn(p, i) })
}

function generateBundle(plugin: Plugin, bundle: object) {
    const hook = plugin.generateBundle as unknown
    const fn = typeof hook === "function" ? hook : (hook as { handler: Function }).handler
    fn.call({}, {}, bundle)
}

function writeBuildFile(relativePath: string, content: string) {
    const file = path.join(dir, "build", relativePath)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content)
}

function readCategories() {
    return JSON.parse(fs.readFileSync(path.join(dir, "build", ".vite", "asset-categories.json"), "utf8"))
}

describe("transform: collecting split() calls", () => {
    // Each recorded split resolves in buildEnd; the recorded set is what this returns.
    async function collectedSplits(code: string, id = src("Routes.js")) {
        const plugin = manifestCategorizationPlugin()
        expect(transform(plugin, code, id)).toBeNull()
        const seen: Array<{ importPath: string; importer: string }> = []
        await buildEnd(plugin, (importPath, importer) => {
            seen.push({ importPath, importer })
            return null
        })
        return seen.map((s) => s.importPath)
    }

    it("records an arrow loader and a function loader that returns import()", async () => {
        const code = [
            'const A = split(() => import("./A"))',
            'const B = split(function () { return import("./B") }, { ssr: false })',
        ].join("\n")
        expect(await collectedSplits(code)).toEqual(["./A", "./B"])
    })

    it("skips calls that are not a statically analysable split(() => import('literal'))", async () => {
        const code = [
            "other(() => import('./X'))",
            "obj.split(() => import('./Y'))",
            "split()",
            "split(loader)",
            "split(() => load('./Z'))",
            "split(() => import(dynamicPath))",
            "split(function () { const p = './W'; return import(p) })",
            "split(function () { foo() })",
        ].join("\n")
        expect(await collectedSplits(code)).toEqual([])
    })

    it("ignores node_modules, files without 'split', and source that does not parse", async () => {
        const plugin = manifestCategorizationPlugin()
        const code = 'split(() => import("./A"))'
        expect(transform(plugin, code, "/app/node_modules/pkg/index.js")).toBeNull()
        expect(transform(plugin, "export const a = 1", src("a.js"))).toBeNull()
        expect(transform(plugin, "split(() => import(", src("broken.js"))).toBeNull()
        const resolveFn = vi.fn()
        await buildEnd(plugin, resolveFn)
        expect(resolveFn).not.toHaveBeenCalled()
    })

    it("keeps its hook filter in step with the handler's own checks on Vite 8", () => {
        vi.mocked(isVite8).mockReturnValue(true)
        expect(manifestCategorizationPlugin().transform.filter).toEqual({
            id: { exclude: /node_modules/ },
            code: "split",
        })
    })

    it("gives Vite 6 the bare transform, with no hook filter", () => {
        vi.mocked(isVite8).mockReturnValue(false)
        expect(typeof manifestCategorizationPlugin().transform).toBe("function")
    })
})

describe("buildEnd: resolving split targets", () => {
    it("skips imports that do not resolve or whose resolution throws", async () => {
        const debug = vi.spyOn(console, "debug").mockImplementation(() => {})
        const plugin = manifestCategorizationPlugin()
        transform(
            plugin,
            ['split(() => import("./missing"))', 'split(() => import("./throws"))'].join("\n"),
            src("Routes.js")
        )
        await buildEnd(plugin, (importPath) => {
            if (importPath === "./throws") throw new Error("boom")
            return null
        })
        expect(debug).toHaveBeenCalledWith("Could not resolve ./throws: boom")
    })
})

// A small app: entry -> shared (static); A is split ssr:true with its own
// dependency; B is split ssr:false in an anonymous chunk (no facadeModuleId);
// legacy.js is a chunk nothing imports. vendor.js is imported by entry and by
// the A split; aOnly.js only by the A split.
function appBundle() {
    return {
        "assets/entry.js": {
            type: "chunk",
            isEntry: true,
            facadeModuleId: src("entry.js"),
            modules: { [src("entry.js")]: {} },
            imports: ["assets/shared.js", "assets/vendor.js"],
            dynamicImports: ["assets/A.js", "assets/_B.js"],
        },
        "assets/shared.js": {
            type: "chunk",
            facadeModuleId: null,
            modules: { [src("shared.js")]: {} },
            imports: [],
        },
        "assets/vendor.js": { type: "chunk", modules: { [src("vendor.js")]: {} }, imports: [] },
        "assets/A.js": {
            type: "chunk",
            facadeModuleId: src("A.js"),
            modules: { [src("A.js")]: {} },
            imports: ["assets/vendor.js", "assets/aOnly.js"],
        },
        "assets/aOnly.js": { type: "chunk", modules: { [src("aOnly.js")]: {} }, imports: [] },
        "assets/_B.js": { type: "chunk", modules: { [src("B.jsx")]: {} } },
        "assets/legacy.js": { type: "chunk", modules: {}, imports: [] },
        "assets/logo.svg": { type: "asset" },
    }
}

// What Vite writes to build/.vite/manifest.json for that bundle.
function appViteManifest() {
    return {
        "src/entry.js": {
            file: "assets/entry.js",
            isEntry: true,
            css: ["client/assets/css/entry.css"],
            imports: ["_shared.js"],
        },
        "_shared.js": {
            file: "assets/shared.js",
            css: ["client/assets/css/shared.css"],
            imports: ["src/entry.js"],
        },
        "src/A.js": { file: "assets/A.js", css: ["client/assets/css/A.css"] },
        "_B-hash.js": { file: "assets/_B.js" },
        "src/legacy.js": { file: "assets/legacy.js" },
        // An entry the bundle categorisation never saw (e.g. a second input).
        "src/sw.js": { file: "assets/sw.js", isEntry: true },
    }
}

async function runApp(plugin = manifestCategorizationPlugin()) {
    transform(
        plugin,
        ['split(() => import("./A"))', 'split(() => import("./B"), { ssr: false })'].join("\n"),
        src("Routes.js")
    )
    await buildEnd(plugin, (importPath) => ({ id: src(importPath === "./A" ? "A.js" : "B.jsx") }))
    generateBundle(plugin, appBundle())
    return plugin
}

describe("generateBundle + closeBundle: asset-categories.json", () => {
    it("puts each chunk in one bucket, keyed by its Vite manifest key", async () => {
        vi.spyOn(console, "debug").mockImplementation(() => {})
        const plugin = await runApp()
        writeBuildFile(".vite/manifest.json", JSON.stringify(appViteManifest()))
        plugin.closeBundle()

        const categories = readCategories()
        expect(Object.keys(categories.essential).sort()).toEqual(
            ["_shared.js", "assets/vendor.js", "src/entry.js", "src/sw.js"].sort()
        )
        // Every split target is also reachable under the source-path key the
        // injected cacheKey uses (relative to build/.vite, always ending in .js),
        // which is the only way to find an anonymous chunk such as B's.
        expect(Object.keys(categories.ssrTrue)).toEqual(["src/A.js", "../../src/A.js"])
        expect(Object.keys(categories.ssrFalse)).toEqual(["_B-hash.js", "../../src/B.jsx.js"])
        expect(categories.ssrFalse["../../src/B.jsx.js"]).toEqual(categories.ssrFalse["_B-hash.js"])
        expect(Object.keys(categories.orphan)).toEqual(["src/legacy.js"])
        // Counted from the bundle in generateBundle, before closeBundle adds
        // manifest-only entries such as src/sw.js.
        expect(categories.metadata.totalAssets).toBe(7)
        expect(categories.metadata.dependencyStats).toEqual({
            ssrTrueModules: 1,
            ssrFalseModules: 1,
            essentialModules: 3,
            orphanModules: 1,
        })
    })

    it("keeps a split-only dependency out of essential and leaves it uncategorised", async () => {
        const plugin = await runApp()
        writeBuildFile(".vite/manifest.json", JSON.stringify(appViteManifest()))
        vi.spyOn(console, "debug").mockImplementation(() => {})
        plugin.closeBundle()
        const categories = readCategories()
        for (const bucket of ["essential", "ssrTrue", "ssrFalse", "orphan"]) {
            expect(JSON.stringify(categories[bucket])).not.toContain("aOnly")
        }
    })

    it("attaches every chunk's transitive CSS as allCss, surviving import cycles", async () => {
        vi.spyOn(console, "debug").mockImplementation(() => {})
        const plugin = await runApp()
        writeBuildFile(".vite/manifest.json", JSON.stringify(appViteManifest()))
        plugin.closeBundle()
        const { essential, ssrTrue, ssrFalse } = readCategories()
        expect(essential["src/entry.js"].allCss).toEqual([
            "client/assets/css/entry.css",
            "client/assets/css/shared.css",
        ])
        expect(ssrTrue["src/A.js"].allCss).toEqual(["client/assets/css/A.css"])
        expect(ssrFalse["_B-hash.js"].allCss).toEqual([])
    })

    it("keeps the bundle's own entry for a chunk the Vite manifest does not list", async () => {
        const debug = vi.spyOn(console, "debug").mockImplementation(() => {})
        const plugin = await runApp()
        writeBuildFile(".vite/manifest.json", JSON.stringify(appViteManifest()))
        plugin.closeBundle()
        expect(debug).toHaveBeenCalledWith(
            "No manifest match for assets/vendor.js; keeping original structure"
        )
        expect(readCategories().essential["assets/vendor.js"]).toEqual({
            file: "assets/vendor.js",
            src: "",
            isEntry: false,
            css: [],
            imports: [],
            dynamicImports: [],
            allCss: [],
        })
    })

    it("warns when an emitted CSS file is referenced by no bucket", async () => {
        vi.spyOn(console, "debug").mockImplementation(() => {})
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
        const plugin = await runApp()
        writeBuildFile(".vite/manifest.json", JSON.stringify(appViteManifest()))
        writeBuildFile("client/assets/css/entry.css", "a{}")
        writeBuildFile("client/assets/css/stray.css", "b{}")
        writeBuildFile("client/assets/css/notes.txt", "")
        plugin.closeBundle()
        expect(warn).toHaveBeenCalledTimes(1)
        expect(warn.mock.calls[0][0]).toContain("1 emitted CSS file(s)")
        expect(warn.mock.calls[0][0]).toContain("client/assets/css/stray.css")
        expect(warn.mock.calls[0][0]).not.toContain("entry.css")
    })

    it("stays quiet when every emitted CSS file is referenced", async () => {
        vi.spyOn(console, "debug").mockImplementation(() => {})
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
        const plugin = await runApp()
        writeBuildFile(".vite/manifest.json", JSON.stringify(appViteManifest()))
        writeBuildFile("client/assets/css/entry.css", "a{}")
        plugin.closeBundle()
        expect(warn).not.toHaveBeenCalled()
    })

    it("reads and writes under BUILD_OUTPUT_PATH when it is set", async () => {
        vi.stubEnv("BUILD_OUTPUT_PATH", "out")
        vi.spyOn(console, "debug").mockImplementation(() => {})
        const plugin = await runApp()
        const manifest = path.join(dir, "out", ".vite", "manifest.json")
        fs.mkdirSync(path.dirname(manifest), { recursive: true })
        fs.writeFileSync(manifest, JSON.stringify(appViteManifest()))
        plugin.closeBundle()
        expect(fs.existsSync(path.join(dir, "out", ".vite", "asset-categories.json"))).toBe(true)
    })

    it("honours a custom outputFile name", async () => {
        vi.spyOn(console, "debug").mockImplementation(() => {})
        const plugin = await runApp(manifestCategorizationPlugin({ outputFile: "cats.json" }))
        writeBuildFile(".vite/manifest.json", JSON.stringify(appViteManifest()))
        plugin.closeBundle()
        expect(fs.existsSync(path.join(dir, "build", ".vite", "cats.json"))).toBe(true)
    })
})

describe("edge cases", () => {
    it("skips a split whose module ended up in no chunk", async () => {
        vi.spyOn(console, "debug").mockImplementation(() => {})
        const plugin = manifestCategorizationPlugin()
        transform(plugin, 'split(() => import("./Gone"))', src("Routes.js"))
        await buildEnd(plugin, () => ({ id: src("Gone.js") }))
        generateBundle(plugin, appBundle())
        writeBuildFile(".vite/manifest.json", JSON.stringify(appViteManifest()))
        plugin.closeBundle()
        const { ssrTrue, ssrFalse } = readCategories()
        expect(ssrTrue).toEqual({})
        expect(ssrFalse).toEqual({})
    })
})

// mweb's shape: the entry imports the `app` chunk, which holds a split() target and imports the network
// vendor. Rollup also writes that vendor import into the entry; Rolldown leaves it in `app` alone.
describe("a chunk the entry reaches only through a split chunk", () => {
    function writeApp() {
        const files = {
            "client/index.js": 'import { start } from "../src/app.js"\nstart()\n',
            "src/app.js": [
                'import { request } from "../vendor/network.js"',
                'import { split } from "./split.js"',
                'import Loader from "./Loader.js"',
                'const L = split(() => import("./Loader.js"))',
                'const Page = split(() => import("./Page.js"))',
                "export const start = () => request(L, Page, Loader)",
            ].join("\n"),
            "src/split.js": "export const split = (load) => ({ load })\n",
            "src/Loader.js": 'export default () => "loader"\n',
            "src/Page.js": [
                'import { request } from "../vendor/network.js"',
                'import { chart } from "../vendor/chart.js"',
                "export default () => request(chart)",
            ].join("\n"),
            "vendor/network.js": "export const request = (...args) => globalThis.send(args)\n",
            "vendor/chart.js": "export const chart = () => globalThis.draw()\n",
        }
        for (const [file, content] of Object.entries(files)) {
            fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
            fs.writeFileSync(path.join(dir, file), content)
        }
    }

    const chunkGroups: Array<[string, RegExp]> = [
        ["vendor-network", /\/vendor\/network\.js$/],
        ["vendor-chart", /\/vendor\/chart\.js$/],
        ["app", /\/src\/(app|split|Loader)\.js$/],
    ]

    async function essentialChunks(vite8?: any) {
        vi.mocked(isVite8).mockReturnValue(Boolean(vite8))
        writeApp()
        await (vite8 ? vite8.build : build)({
            root: dir,
            configFile: false,
            logLevel: "silent",
            plugins: [manifestCategorizationPlugin()],
            build: {
                outDir: path.join(dir, "build"),
                minify: false,
                modulePreload: false,
                manifest: true,
                [vite8 ? "rolldownOptions" : "rollupOptions"]: {
                    input: { main: path.join(dir, "client/index.js") },
                    output: {
                        entryFileNames: "[name].js",
                        chunkFileNames: "[name].js",
                        ...(vite8
                            ? {
                                  codeSplitting: {
                                      groups: chunkGroups.map(([name, test], i) => ({
                                          name,
                                          test,
                                          priority: chunkGroups.length - i,
                                      })),
                                  },
                              }
                            : { manualChunks: (id: string) => chunkGroups.find(([, t]) => t.test(id))?.[0] }),
                    },
                },
            },
        })
        const { essential, ssrTrue } = readCategories()
        // `app` counts as a split chunk because of Loader: the case the walk used to stop at.
        expect(Object.values<any>(ssrTrue).map((chunk) => chunk.file)).toContain("app.js")
        return Object.values<any>(essential)
            .map((chunk) => chunk.file)
            .sort()
    }

    it("is essential on Vite 6", async () => {
        expect(await essentialChunks()).toEqual(["main.js", "vendor-network.js"])
    })

    it("is essential on Vite 8 too, and a page's own vendor is not", async () => {
        const { vite } = await loadWorkspaceVite8()
        const essential = await essentialChunks(vite)
        expect(essential.filter((file) => file !== "rolldown-runtime.js")).toEqual([
            "main.js",
            "vendor-network.js",
        ])
    })

    it("is added on Vite 8 only, for the same bundle", async () => {
        vi.spyOn(console, "debug").mockImplementation(() => {})
        const essentialOf = async (vite8: boolean) => {
            vi.mocked(isVite8).mockReturnValue(vite8)
            const plugin = manifestCategorizationPlugin()
            transform(plugin, 'split(() => import("./A"))', src("Routes.js"))
            await buildEnd(plugin, () => ({ id: src("A.js") }))
            const bundle = appBundle()
            bundle["assets/entry.js"].imports = ["assets/A.js"]
            generateBundle(plugin, bundle)
            writeBuildFile(".vite/manifest.json", "{}")
            plugin.closeBundle()
            return Object.keys(readCategories().essential).sort()
        }
        expect(await essentialOf(false)).toEqual(["assets/entry.js"])
        expect(await essentialOf(true)).toEqual(["assets/aOnly.js", "assets/entry.js", "assets/vendor.js"])
    })
})

describe("closeBundle when the build did not finish", () => {
    const output = () => path.join(dir, "build", ".vite", "asset-categories.json")

    it("writes nothing when manifest.json is missing", async () => {
        const plugin = await runApp()
        plugin.closeBundle()
        expect(fs.existsSync(output())).toBe(false)
    })

    it("writes nothing when manifest.json is not valid JSON", async () => {
        const plugin = await runApp()
        writeBuildFile(".vite/manifest.json", "{ not json")
        plugin.closeBundle()
        expect(fs.existsSync(output())).toBe(false)
    })

    it("writes nothing when generateBundle never ran", () => {
        const debug = vi.spyOn(console, "debug").mockImplementation(() => {})
        writeBuildFile(".vite/manifest.json", JSON.stringify(appViteManifest()))
        manifestCategorizationPlugin().closeBundle()
        expect(debug).toHaveBeenCalledWith("No processed manifest available")
        expect(fs.existsSync(output())).toBe(false)
    })
})
