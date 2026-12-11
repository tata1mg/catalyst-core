import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { createRequire } from "node:module"
import { fileURLToPath, pathToFileURL } from "node:url"
import { afterEach, describe, expect, it, vi } from "vitest"
import { loaderImportArg } from "../../src/scripts/scriptUtils.js"
import {
    findVite8Toolchain,
    isVite8,
    requireFromVite,
    resolveViteMajor,
    resolveViteToolchainOrExit,
    TOOLCHAIN_ENV_KEYS,
    viteAliasRequest,
    viteBinPath,
    viteConfigLoaderOptions,
    viteToolchainEnv,
    VITE8_ALIASES,
} from "../../src/vite/toolchain.js"

// The Vite 8 toolchain as catalyst-core installs it: optional dependencies under alias names.
const vite8 = findVite8Toolchain()!
if (!vite8)
    throw new Error(
        "The Vite 8 toolchain (optional dependencies of catalyst-core) is not installed: run npm install"
    )

const readManifest = (folder: string) =>
    JSON.parse(fs.readFileSync(path.join(folder, "package.json"), "utf8"))
const catalystRoot = path.resolve(__dirname, "../..")
const loaderURL = pathToFileURL(path.resolve(__dirname, "../../src/vite/node-loader.mjs")).href

describe("resolveViteMajor", () => {
    afterEach(() => vi.unstubAllEnvs())

    it("defaults to Vite 6", () => {
        expect(resolveViteMajor(["node", "build.js"])).toBe(6)
    })

    it("opts into Vite 8 with --vite8, wherever the flag appears", () => {
        expect(resolveViteMajor(["node", "build.js", "--vite8"])).toBe(8)
        expect(resolveViteMajor(["node", "--vite8", "build.js", "--debug"])).toBe(8)
    })

    // The flag is the only switch, so taking it out always brings Vite 6 back.
    it("stays on Vite 6 without the flag, whatever CATALYST_VITE says", () => {
        vi.stubEnv("CATALYST_VITE", "8")
        expect(resolveViteMajor(["node", "build.js"])).toBe(6)
        // The KEY=value form the commands read as an environment override is no switch either.
        expect(resolveViteMajor(["node", "build.js", "CATALYST_VITE=8"])).toBe(6)
    })

    it("ignores anything that only looks like the flag", () => {
        for (const arg of ["--vite", "--vite6", "--vite=8", "--vite-8", "vite8", "--vite8=false"]) {
            expect(resolveViteMajor(["node", "build.js", arg])).toBe(6)
        }
    })

    it("keeps --vite8 in charge when a CATALYST_VITE argument asks for Vite 6", () => {
        expect(resolveViteMajor(["node", "build.js", "--vite8", "CATALYST_VITE=6"])).toBe(8)
    })
})

describe("viteAliasRequest", () => {
    it("sends vite, vite/* and @vitejs/plugin-react[/*] to the Vite 8 aliases", () => {
        const cases = [
            ["vite", "catalyst-vite8"],
            ["vite/package.json", "catalyst-vite8/package.json"],
            ["vite/module-runner", "catalyst-vite8/module-runner"],
            ["@vitejs/plugin-react", "catalyst-vite8-plugin-react"],
            ["@vitejs/plugin-react/preamble", "catalyst-vite8-plugin-react/preamble"],
        ]
        for (const [request, alias] of cases) expect(viteAliasRequest(request)).toBe(alias)
    })

    it("names the same aliases the install declares", () => {
        expect(viteAliasRequest("vite")).toBe(VITE8_ALIASES.vite)
        expect(viteAliasRequest("@vitejs/plugin-react")).toBe(VITE8_ALIASES["@vitejs/plugin-react"])
    })

    it("leaves lookalikes, other packages, paths and the aliases themselves alone", () => {
        const others = [
            "vite-plugin-svgr",
            "viteish",
            "@vitejs/plugin-react-swc",
            "@vitejs/plugin-vue",
            "rollup",
            "./vite",
            "../vite/index.js",
            "/app/node_modules/vite/index.js",
            "node:vite",
            "catalyst-vite8",
            "catalyst-vite8/package.json",
            "catalyst-vite8-plugin-react",
            "",
        ]
        for (const request of others) expect(viteAliasRequest(request)).toBeNull()
        expect(viteAliasRequest(undefined as unknown as string)).toBeNull()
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
    // Spreading it over the environment is how the commands start their children.
    const childEnv = (env: Record<string, string | undefined>) =>
        JSON.parse(
            execFileSync(process.execPath, ["-p", "JSON.stringify(process.env.CATALYST_VITE ?? null)"], {
                env: { PATH: process.env.PATH, ...env },
                encoding: "utf8",
            })
        )

    it("takes CATALYST_VITE out of a default run's children, whatever put it there", () => {
        // A CATALYST_VITE=8 argument is spread into the environment first.
        const env = { CATALYST_VITE: "8", ...viteToolchainEnv(6) }
        expect(env.CATALYST_VITE).toBeUndefined()
        // The child gets no such variable at all, exactly as before the opt-in existed.
        expect(childEnv(env)).toBeNull()
    })

    it("leaves the variable alone when there is none to take out", () => {
        expect(childEnv({ ...viteToolchainEnv(6) })).toBeNull()
    })

    it("reads the same as an unset variable in the children", () => {
        const env = viteToolchainEnv(6)
        expect(isVite8(env)).toBe(false)
        expect(viteConfigLoaderOptions(env)).toEqual({})
        expect(viteBinPath(env)).toBe(viteBinPath({}))
    })

    it("leaves a Vite 6 run unpinned although the Vite 8 toolchain is installed", () => {
        expect(viteToolchainEnv(6, vite8).CATALYST_VITE).toBeUndefined()
    })

    it("selects Vite 8 when its toolchain is installed", () => {
        expect(viteToolchainEnv(8, vite8)).toEqual({ CATALYST_VITE: "8" })
    })

    it("refuses --vite8 without the toolchain and says why", () => {
        expect(() => viteToolchainEnv(8, null)).toThrow(
            expect.objectContaining({
                code: "CATALYST_VITE8_MISSING",
                message: expect.stringContaining("optional dependencies"),
            })
        )
    })

    it("refuses --vite8 when the Vite alias resolves another Vite", () => {
        const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-toolchain-")))
        try {
            fs.writeFileSync(path.join(dir, "package.json"), '{"name":"vite","version":"6.4.5"}')
            expect(() => viteToolchainEnv(8, { vite: dir, pluginReact: dir })).toThrow(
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
    afterEach(() => vi.unstubAllEnvs())

    it("returns the major version and the children's env for the command line", () => {
        expect(resolveViteToolchainOrExit(["node", "build.js"])).toStrictEqual({
            major: 6,
            env: { CATALYST_VITE: undefined },
        })
        expect(resolveViteToolchainOrExit(["node", "build.js", "--vite8"])).toEqual({
            major: 8,
            env: { CATALYST_VITE: "8" },
        })
    })

    it("hands the children Vite 6 when only the environment or an argument asks for Vite 8", () => {
        vi.stubEnv("CATALYST_VITE", "8")
        expect(resolveViteToolchainOrExit(["node", "build.js"])).toStrictEqual({
            major: 6,
            env: { CATALYST_VITE: undefined },
        })
        expect(resolveViteToolchainOrExit(["node", "build.js", "CATALYST_VITE=8"])).toStrictEqual({
            major: 6,
            env: { CATALYST_VITE: undefined },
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
        fs.writeFileSync(path.join(dir, "config", "config.json"), JSON.stringify({ CATALYST_VITE: "8" }))
        // What build/start/serve hand their children on a default run.
        process.env = {
            ...saved,
            src_path: dir,
            filterKeys: JSON.stringify(["src_path", ...TOOLCHAIN_ENV_KEYS]),
        }
        delete process.env.CATALYST_VITE

        const { default: loadEnvironmentVariables } =
            await import("../../src/scripts/loadEnvironmentVariables.js")
        await loadEnvironmentVariables()

        expect(isVite8()).toBe(false)
    })

    // A default run hands its children no CATALYST_VITE, but still lists it in
    // filterKeys. The server and the Vite configs then rebuild process.env from
    // that list: the key must stay out, not come back as an own key whose value
    // is undefined. Code that walks process.env and calls a string method on each
    // value throws on it, and a worker given process.env sees the text "undefined".
    it("leaves the variable out of process.env when the command did not set it", async () => {
        dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-toolchain-")))
        fs.mkdirSync(path.join(dir, "config"))
        fs.writeFileSync(
            path.join(dir, "config", "config.json"),
            JSON.stringify({ CATALYST_VITE: "8", PORT: 3000 })
        )
        process.env = {
            ...saved,
            src_path: dir,
            filterKeys: JSON.stringify(["src_path", ...TOOLCHAIN_ENV_KEYS]),
        }
        delete process.env.CATALYST_VITE

        const { default: loadEnvironmentVariables } =
            await import("../../src/scripts/loadEnvironmentVariables.js")
        await loadEnvironmentVariables()

        // Neither config.json's value nor an undefined one: the key is not there.
        expect(Object.keys(process.env)).not.toContain("CATALYST_VITE")
        expect(Object.entries(process.env).filter(([, value]) => value === undefined)).toEqual([])
        // What config.json does set still reaches the environment.
        expect(process.env.PORT).toBe(3000)
        expect(isVite8()).toBe(false)
    })
})

describe("findVite8Toolchain", () => {
    let dir: string
    afterEach(() => dir && fs.rmSync(dir, { recursive: true, force: true }))

    // Like @vitejs/plugin-react 5, the package exports "." only, not its package.json.
    const install = (name: string) => {
        const pkg = path.join(dir, "node_modules", name)
        fs.mkdirSync(pkg, { recursive: true })
        fs.writeFileSync(
            path.join(pkg, "package.json"),
            JSON.stringify({ name, exports: { ".": "./index.js" } })
        )
        return pkg
    }

    it("finds the Vite 8 and plugin-react aliases catalyst-core installs", () => {
        expect(readManifest(vite8.vite)).toMatchObject({
            name: "vite",
            version: expect.stringMatching(/^8\./),
        })
        expect(readManifest(vite8.pluginReact)).toMatchObject({ name: "@vitejs/plugin-react" })
    })

    it("finds both aliases in the node_modules above catalyst-core", () => {
        dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-toolchain-")))
        const vite = install(VITE8_ALIASES.vite)
        const pluginReact = install(VITE8_ALIASES["@vitejs/plugin-react"])
        // Found by walking node_modules, not through the packages' exports.
        expect(findVite8Toolchain(path.join(dir, "node_modules", "catalyst-core"))).toEqual({
            vite,
            pluginReact,
        })
    })

    it("returns null unless both aliases are installed", () => {
        dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-toolchain-")))
        const lookup = path.join(dir, "node_modules", "catalyst-core")
        expect(findVite8Toolchain(lookup)).toBeNull()
        install(VITE8_ALIASES.vite)
        expect(findVite8Toolchain(lookup)).toBeNull()
    })

    // The loader loads the aliases with ESM resolution, which walks the
    // node_modules folders above the importer and nothing else. A preflight that
    // also looked in NODE_PATH would pass, and the build would then fail after it
    // had deleted the previous output.
    it("does not find aliases that only NODE_PATH reaches, which the loader cannot load", () => {
        dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-toolchain-")))
        const shared = path.join(dir, "shared", "node_modules")
        for (const name of Object.values(VITE8_ALIASES)) {
            fs.mkdirSync(path.join(shared, name), { recursive: true })
            fs.writeFileSync(path.join(shared, name, "package.json"), JSON.stringify({ name }))
        }
        const lookup = path.join(dir, "app", "node_modules", "catalyst-core")
        fs.mkdirSync(lookup, { recursive: true })

        const found = execFileSync(
            process.execPath,
            [
                "--input-type=module",
                "-e",
                `import { findVite8Toolchain } from ${JSON.stringify(pathToFileURL(path.join(catalystRoot, "src/vite/toolchain.js")).href)}
console.log(JSON.stringify(findVite8Toolchain(${JSON.stringify(lookup)})))`,
            ],
            { env: { ...process.env, NODE_PATH: shared }, encoding: "utf8" }
        )
        expect(JSON.parse(found)).toBeNull()
    })
})

describe("viteBinPath", () => {
    it("resolves catalyst-core's own Vite by default and the Vite 8 alias's under CATALYST_VITE=8", () => {
        const own = viteBinPath({})
        const eight = viteBinPath({ CATALYST_VITE: "8" })
        const versionOf = (bin: string) =>
            JSON.parse(fs.readFileSync(path.join(path.dirname(bin), "..", "package.json"), "utf8")).version
        expect(own.endsWith(path.join("vite", "bin", "vite.js"))).toBe(true)
        expect(versionOf(own)).toMatch(/^6\./)
        expect(eight).toBe(path.join(vite8.vite, "bin", "vite.js"))
        expect(versionOf(eight)).toMatch(/^8\./)
    })
})

describe("requireFromVite", () => {
    it("loads Vite 8's own lightningcss, whose MediaQueries flag keeps min-/max- media queries", () => {
        const env = { CATALYST_VITE: "8" }
        // The same module instance Vite 8 itself loads.
        expect(requireFromVite("lightningcss", env)).toBe(
            createRequire(path.join(vite8.vite, "package.json"))("lightningcss")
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
        // Hermetic: the `{}` case below is a run with no CATALYST_VITE, whatever the shell exports.
        vi.stubEnv("CATALYST_VITE", undefined)
        for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value)
        return (await import("../../src/vite/node-loader.mjs")).resolve
    }
    const next = vi.fn(async (specifier: string, context: { parentURL?: string }) => ({
        url: `${specifier}@${context.parentURL}`,
    }))

    it("sends vite, vite/* and @vitejs/plugin-react to the Vite 8 aliases under CATALYST_VITE=8", async () => {
        const resolve = await loadResolve({ CATALYST_VITE: "8" })
        const context = { parentURL: "file:///app/node_modules/vite-plugin-svgr/dist/index.js" }
        const cases = [
            ["vite", "catalyst-vite8"],
            ["vite/internal", "catalyst-vite8/internal"],
            ["vite/module-runner", "catalyst-vite8/module-runner"],
            ["@vitejs/plugin-react", "catalyst-vite8-plugin-react"],
            ["@vitejs/plugin-react/preamble", "catalyst-vite8-plugin-react/preamble"],
        ]
        for (const [specifier, alias] of cases) {
            // Resolved from the loader's own folder: the aliases are catalyst-core's dependencies.
            expect((await resolve(specifier, context, next)).url).toBe(`${alias}@${loaderURL}`)
        }
    })

    it("leaves lookalike names alone under CATALYST_VITE=8, and every import alone otherwise", async () => {
        const vite8Resolve = await loadResolve({ CATALYST_VITE: "8" })
        const context = { parentURL: "file:///app/src/a.js" }
        for (const specifier of ["vite-plugin-svgr", "@vitejs/plugin-react-swc", "viteish"]) {
            expect((await vite8Resolve(specifier, context, next)).url).toBe(
                `${specifier}@${context.parentURL}`
            )
        }
        vi.unstubAllEnvs()
        for (const env of [{}, { CATALYST_VITE: "" }, { CATALYST_VITE: "6" }]) {
            const resolve = await loadResolve(env)
            expect((await resolve("vite", context, next)).url).toBe(`vite@${context.parentURL}`)
            vi.unstubAllEnvs()
        }
    })
})

describe("node-loader in a real Node process", () => {
    // What build, start and serve do: register the loader with --import, then run code that imports vite.
    const importVite = (catalystVite: string) =>
        JSON.parse(
            execFileSync(
                process.execPath,
                [
                    "--import",
                    loaderImportArg(fileURLToPath(loaderURL)),
                    "--input-type=module",
                    "-e",
                    'const { version } = await import("vite")\n' +
                        'const plugin = await import("@vitejs/plugin-react")\n' +
                        "console.log(JSON.stringify({ version, plugin: typeof plugin.default }))",
                ],
                { cwd: catalystRoot, env: { ...process.env, CATALYST_VITE: catalystVite }, encoding: "utf8" }
            )
        )

    it("imports Vite 8 and its React plugin from the aliases under CATALYST_VITE=8", () => {
        expect(importVite("8")).toEqual({ version: expect.stringMatching(/^8\./), plugin: "function" })
    })

    it("imports catalyst-core's own Vite 6 when CATALYST_VITE is blank", () => {
        expect(importVite("")).toEqual({ version: expect.stringMatching(/^6\./), plugin: "function" })
    })
})
