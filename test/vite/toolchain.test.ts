import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { createRequire } from "node:module"
import { pathToFileURL } from "node:url"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
    findVite8Package,
    isVite8,
    requireFromVite,
    resolveViteMajor,
    resolveViteToolchainOrExit,
    TOOLCHAIN_ENV_KEYS,
    viteBinPath,
    viteConfigLoaderOptions,
    viteToolchainEnv,
} from "../../src/vite/toolchain.js"

const catalystRoot = path.resolve(__dirname, "../..")
// The opt-in package as the monorepo installs it, with its own Vite 8.
const vite8Dir = path.resolve(catalystRoot, "../catalyst-core-vite8")

describe("resolveViteMajor", () => {
    it("defaults to Vite 6", () => {
        expect(resolveViteMajor(["node", "build.js"], {})).toBe(6)
    })

    it("opts into Vite 8 with --vite8, the CATALYST_VITE=8 argument or an inherited env var", () => {
        expect(resolveViteMajor(["node", "build.js", "--vite8"], {})).toBe(8)
        expect(resolveViteMajor(["node", "build.js", "CATALYST_VITE=8"], {})).toBe(8)
        expect(resolveViteMajor(["node", "build.js"], { CATALYST_VITE: "8" })).toBe(8)
    })

    it("ignores any other value", () => {
        expect(resolveViteMajor(["node", "build.js", "--vite"], { CATALYST_VITE: "7" })).toBe(6)
    })

    it("lets a CATALYST_VITE argument override an exported CATALYST_VITE, last one winning", () => {
        expect(resolveViteMajor(["node", "build.js", "CATALYST_VITE=6"], { CATALYST_VITE: "8" })).toBe(6)
        expect(resolveViteMajor(["node", "build.js", "CATALYST_VITE="], { CATALYST_VITE: "8" })).toBe(6)
        expect(resolveViteMajor(["node", "build.js", "CATALYST_VITE=8", "CATALYST_VITE=6"], {})).toBe(6)
        expect(resolveViteMajor(["node", "build.js", "CATALYST_VITE=6", "CATALYST_VITE=8"], {})).toBe(8)
    })

    it("keeps --vite8 ahead of any CATALYST_VITE argument", () => {
        expect(resolveViteMajor(["node", "build.js", "--vite8", "CATALYST_VITE=6"], {})).toBe(8)
    })
})

describe("isVite8", () => {
    it("is true only for CATALYST_VITE=8", () => {
        expect(isVite8({ CATALYST_VITE: "8" })).toBe(true)
        expect(isVite8({})).toBe(false)
        expect(isVite8({ CATALYST_VITE: "6" })).toBe(false)
    })
})

describe("viteToolchainEnv", () => {
    it("blanks both keys for a default run without the opt-in package", () => {
        // Overrides a stale CATALYST_VITE / CATALYST_VITE_FROM from the shell.
        expect(viteToolchainEnv(6, "/app", null)).toEqual({ CATALYST_VITE: "", CATALYST_VITE_FROM: "" })
    })

    it("treats the blanked keys like unset ones in the children", () => {
        const env = viteToolchainEnv(6, "/app", null)
        expect(isVite8(env)).toBe(false)
        expect(viteConfigLoaderOptions(env)).toEqual({})
        expect(viteBinPath(env)).toBe(viteBinPath({}))
    })

    it("pins Vite 6 runs to catalyst-core's own Vite when the opt-in package is installed", () => {
        expect(viteToolchainEnv(6, "/app", "/app/node_modules/catalyst-core-vite8")).toEqual({
            CATALYST_VITE: "",
            CATALYST_VITE_FROM: catalystRoot,
        })
    })

    it("points Vite 8 runs at the opt-in package", () => {
        expect(viteToolchainEnv(8, "/app", vite8Dir)).toEqual({
            CATALYST_VITE: "8",
            CATALYST_VITE_FROM: vite8Dir,
        })
    })

    it("refuses --vite8 without the opt-in package and says how to install it", () => {
        expect(() => viteToolchainEnv(8, "/app", null)).toThrow(
            expect.objectContaining({
                code: "CATALYST_VITE8_MISSING",
                message: expect.stringContaining("npm install catalyst-core-vite8"),
            })
        )
    })

    it("refuses --vite8 when the opt-in package resolves another Vite", () => {
        const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-toolchain-")))
        try {
            const vite = path.join(dir, "node_modules", "vite")
            fs.mkdirSync(vite, { recursive: true })
            fs.writeFileSync(path.join(vite, "package.json"), '{"name":"vite","version":"6.4.5"}')
            expect(() => viteToolchainEnv(8, "/app", dir)).toThrow(
                expect.objectContaining({
                    code: "CATALYST_VITE8_MISSING",
                    message: expect.stringContaining("resolves vite 6.4.5, not Vite 8"),
                })
            )
        } finally {
            fs.rmSync(dir, { recursive: true, force: true })
        }
    })
})

describe("resolveViteToolchainOrExit", () => {
    it("returns the major version and the children's env for the command line", () => {
        // In this monorepo catalyst-core-vite8 is installed next to catalyst-core.
        expect(resolveViteToolchainOrExit(["node", "build.js"], { PWD: catalystRoot })).toEqual({
            major: 6,
            env: { CATALYST_VITE: "", CATALYST_VITE_FROM: catalystRoot },
        })
        // An argument overrides an exported CATALYST_VITE=8, and the children get Vite 6.
        expect(
            resolveViteToolchainOrExit(["node", "build.js", "CATALYST_VITE=6"], {
                PWD: catalystRoot,
                CATALYST_VITE: "8",
            })
        ).toEqual({ major: 6, env: { CATALYST_VITE: "", CATALYST_VITE_FROM: catalystRoot } })
        expect(resolveViteToolchainOrExit(["node", "build.js", "--vite8"], { PWD: catalystRoot })).toEqual({
            major: 8,
            env: { CATALYST_VITE: "8", CATALYST_VITE_FROM: vite8Dir },
        })
    })
})

describe("viteConfigLoaderOptions", () => {
    it("loads the config natively on Vite 8 only", () => {
        expect(viteConfigLoaderOptions({ CATALYST_VITE: "8" })).toEqual({ configLoader: "native" })
        expect(viteConfigLoaderOptions({})).toEqual({})
    })
})

describe("config.json cannot pick the toolchain", () => {
    let dir: string
    const saved = process.env
    afterEach(() => {
        process.env = saved
        if (dir) fs.rmSync(dir, { recursive: true, force: true })
    })

    it("keeps a default run on Vite 6 when config.json sets CATALYST_VITE", async () => {
        dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-toolchain-")))
        fs.mkdirSync(path.join(dir, "config"))
        fs.writeFileSync(
            path.join(dir, "config", "config.json"),
            JSON.stringify({ CATALYST_VITE: "8", CATALYST_VITE_FROM: "/elsewhere" })
        )
        // What build/start/serve hand their children on a default run.
        process.env = {
            ...saved,
            src_path: dir,
            filterKeys: JSON.stringify(["src_path", ...TOOLCHAIN_ENV_KEYS]),
        }
        delete process.env.CATALYST_VITE
        delete process.env.CATALYST_VITE_FROM

        const { default: loadEnvironmentVariables } =
            await import("../../src/scripts/loadEnvironmentVariables.js")
        await loadEnvironmentVariables()

        expect(isVite8()).toBe(false)
        expect(process.env.CATALYST_VITE_FROM).toBeUndefined()
    })
})

describe("findVite8Package", () => {
    let dir: string
    afterEach(() => dir && fs.rmSync(dir, { recursive: true, force: true }))

    it("finds the package installed in the app", () => {
        dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-toolchain-")))
        const pkg = path.join(dir, "node_modules", "catalyst-core-vite8")
        fs.mkdirSync(pkg, { recursive: true })
        fs.writeFileSync(path.join(pkg, "package.json"), '{"name":"catalyst-core-vite8"}')
        expect(findVite8Package(dir)).toBe(pkg)
    })
})

describe("viteBinPath", () => {
    it("resolves catalyst-core's own Vite by default and the pinned folder's Vite otherwise", () => {
        const own = viteBinPath({})
        const pinned = viteBinPath({ CATALYST_VITE_FROM: vite8Dir })
        const versionOf = (bin: string) =>
            JSON.parse(fs.readFileSync(path.join(path.dirname(bin), "..", "package.json"), "utf8")).version
        expect(own.endsWith(path.join("vite", "bin", "vite.js"))).toBe(true)
        expect(versionOf(own)).toMatch(/^6\./)
        expect(versionOf(pinned)).toMatch(/^8\./)
    })
})

describe("requireFromVite", () => {
    it("loads Vite 8's own lightningcss, whose MediaQueries flag keeps min-/max- media queries", () => {
        const env = { CATALYST_VITE_FROM: vite8Dir }
        const viteRequire = createRequire(path.join(vite8Dir, "noop.js"))
        // The same module instance Vite 8 itself loads.
        expect(requireFromVite("lightningcss", env)).toBe(
            createRequire(viteRequire.resolve("vite/package.json"))("lightningcss")
        )

        const { transform, Features } = requireFromVite("lightningcss", env)
        const minify = (options: object) =>
            new TextDecoder().decode(
                transform({
                    filename: "a.css",
                    code: Buffer.from(
                        "@media (min-width: 360px) and (max-width: 767px) { a { color: red } }"
                    ),
                    minify: true,
                    ...options,
                }).code
            )
        // Without the flag Lightning CSS emits range syntax (what Vite 8 did before).
        expect(minify({})).toContain("width>=360px")
        expect(minify({ include: Features.MediaQueries })).toBe(
            "@media (min-width:360px) and (max-width:767px){a{color:red}}"
        )
    })
})

describe("node-loader vite redirect", () => {
    afterEach(() => vi.unstubAllEnvs())

    const loadResolve = async (env: Record<string, string>) => {
        vi.resetModules()
        for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value)
        return (await import("../../src/vite/node-loader.mjs")).resolve
    }
    const next = vi.fn(async (specifier: string, context: { parentURL?: string }) => ({
        url: `${specifier}@${context.parentURL}`,
    }))

    it("resolves vite, vite/* and @vitejs/plugin-react from the pinned folder", async () => {
        const resolve = await loadResolve({ CATALYST_VITE_FROM: "/opt/vite8" })
        const pinned = pathToFileURL("/opt/vite8/noop.js").href
        const context = { parentURL: "file:///app/node_modules/vite-plugin-svgr/dist/index.js" }
        for (const specifier of ["vite", "vite/internal", "@vitejs/plugin-react"]) {
            expect((await resolve(specifier, context, next)).url).toBe(`${specifier}@${pinned}`)
        }
    })

    it("leaves lookalike names and every import alone when nothing is pinned", async () => {
        const pinnedResolve = await loadResolve({ CATALYST_VITE_FROM: "/opt/vite8" })
        const context = { parentURL: "file:///app/src/a.js" }
        for (const specifier of ["vite-plugin-svgr", "@vitejs/plugin-react-swc"]) {
            expect((await pinnedResolve(specifier, context, next)).url).toBe(
                `${specifier}@${context.parentURL}`
            )
        }
        vi.unstubAllEnvs()
        const resolve = await loadResolve({})
        expect((await resolve("vite", context, next)).url).toBe(`vite@${context.parentURL}`)
    })
})

describe("manifest categorization hook order", () => {
    afterEach(() => vi.unstubAllEnvs())

    const generateBundleOf = async (env: Record<string, string>) => {
        vi.resetModules()
        for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value)
        const { manifestCategorizationPlugin } =
            await import("../../src/vite/manifest-categorization-plugin.js")
        return manifestCategorizationPlugin().generateBundle
    }

    it("keeps the plain hook on Vite 6 and runs it last on Vite 8", async () => {
        vi.stubEnv("CATALYST_VITE", "")
        expect(typeof (await generateBundleOf({}))).toBe("function")
        expect(await generateBundleOf({ CATALYST_VITE: "8" })).toEqual(
            expect.objectContaining({ order: "post", handler: expect.any(Function) })
        )
    })
})
