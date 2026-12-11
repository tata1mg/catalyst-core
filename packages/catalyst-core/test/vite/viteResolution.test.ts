import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { createRequire } from "node:module"
import { fileURLToPath, pathToFileURL } from "node:url"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { loaderImportArg } from "../../src/scripts/scriptUtils.js"
import { findVite8Toolchain } from "../../src/vite/toolchain.js"

// What a Vite plugin sees when it asks for `vite`. Every module style a plugin
// can be written in is installed in a throwaway app, and the app runs the way
// build, start and serve run their children: Node with the loader registered
// through --import and CATALYST_VITE set by the CLI. The one rule under test
// is that a run uses a single Vite, whichever the CLI picked.

const catalystRoot = path.resolve(__dirname, "../..")
const loaderPath = path.resolve(catalystRoot, "src/vite/node-loader.mjs")
// Where the installed redirect leaves its mark on Node's CommonJS resolver.
const REDIRECT_KEY = "catalyst-core.vite8.cjsRedirect"

const fromCatalyst = createRequire(path.join(catalystRoot, "noop.js"))
const real = (folder: string) => fs.realpathSync(folder)
const vite8 = findVite8Toolchain()!
const folders = {
    vite6: real(path.dirname(fromCatalyst.resolve("vite/package.json"))),
    vite8: real(vite8.vite),
    // @vitejs/plugin-react does not export its package.json: take the folder from its entry.
    pluginReact: packageFolder(fromCatalyst.resolve("@vitejs/plugin-react")),
    pluginReact8: real(vite8.pluginReact),
}

/** The package folder a resolved file (path or file URL) belongs to. */
function packageFolder(file: string) {
    let dir = path.dirname(real(file.startsWith("file:") ? fileURLToPath(file) : file))
    while (!fs.existsSync(path.join(dir, "package.json"))) dir = path.dirname(dir)
    return dir
}

const write = (file: string, content: string) => {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content)
}

type Evaluation = { plugin: string; thread: "main" | "hooks"; vite: string; redirect: boolean }
type Probe = { report: Record<string, any>; evaluations: Evaluation[] }

let app = ""

beforeAll(() => {
    app = real(fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-vite-resolution-")))
    const modules = path.join(app, "node_modules")
    write(path.join(app, "package.json"), '{"name":"app","private":true,"type":"module"}')

    // What an app has: the Vite and React plugin catalyst-core depends on, hoisted to the top.
    fs.mkdirSync(path.join(modules, "@vitejs"), { recursive: true })
    fs.symlinkSync(folders.vite6, path.join(modules, "vite"), "junction")
    fs.symlinkSync(folders.pluginReact, path.join(modules, "@vitejs", "plugin-react"), "junction")

    // Says which Vite a CommonJS plugin got, and on which thread it ran: the
    // loader runs a CommonJS package once on its own thread to learn its
    // exports, and once more in the process itself.
    write(
        path.join(modules, "probe-report", "index.js"),
        `const { isMainThread } = require("node:worker_threads")
const Module = require("node:module")
module.exports = (plugin, vite) =>
    console.error("EVALUATION " + JSON.stringify({
        plugin,
        thread: isMainThread ? "main" : "hooks",
        vite,
        redirect: Module._resolveFilename[Symbol.for(${JSON.stringify(REDIRECT_KEY)})] === true,
    }))
`
    )

    const plugin = (name: string, files: Record<string, string>, manifest: object = {}) => {
        write(
            path.join(modules, name, "package.json"),
            JSON.stringify({ name, version: "1.0.0", ...manifest })
        )
        for (const [file, content] of Object.entries(files)) write(path.join(modules, name, file), content)
    }

    // ESM plugin: static imports, as vite-plugin-svgr style plugins write them.
    plugin(
        "esm-plugin",
        {
            "index.js": `import * as vite from "vite"
import react from "@vitejs/plugin-react"
export const report = {
    version: vite.version,
    hasReactPlugin: typeof react,
    vite: import.meta.resolve("vite"),
    react: import.meta.resolve("@vitejs/plugin-react"),
}
`,
        },
        { type: "module", exports: "./index.js" }
    )

    // ESM plugin that reaches CommonJS through createRequire.
    plugin(
        "esm-createrequire-plugin",
        {
            "index.js": `import { createRequire } from "node:module"
const require = createRequire(import.meta.url)
export const report = {
    version: require("vite/package.json").version,
    vite: require.resolve("vite"),
    react: require.resolve("@vitejs/plugin-react"),
}
`,
        },
        { type: "module", exports: "./index.js" }
    )

    // CommonJS plugin: require, require.resolve and a subpath of vite.
    plugin("cjs-plugin", {
        "index.js": `const version = require("vite/package.json").version
require("probe-report")("cjs-plugin", version)
module.exports = {
    report: {
        version,
        vite: require.resolve("vite"),
        subpath: require.resolve("vite/module-runner"),
        react: require.resolve("@vitejs/plugin-react"),
    },
}
`,
    })

    // CommonJS plugin whose helper library is the one that asks for vite.
    plugin("cjs-helper", {
        "index.js": `module.exports = { viteVersion: () => require("vite/package.json").version, vite: () => require.resolve("vite") }\n`,
    })
    plugin("cjs-nested-plugin", {
        "index.js": `const helper = require("cjs-helper")
const version = helper.viteVersion()
require("probe-report")("cjs-nested-plugin", version)
module.exports = { report: { version, vite: helper.vite() } }
`,
    })

    // CommonJS plugin that loads Vite itself with require, but only when asked, as the
    // plugins that start Vite in a hook do. The loader's own thread runs a plugin once
    // to read its exports and must not need Vite for that, so this one does nothing
    // there. What it returns is the copy that really loaded, not just where it resolved.
    plugin("cjs-lazy-plugin", {
        "index.js": `module.exports = {
    load: () => {
        const vite = require("vite")
        return {
            version: vite.version,
            createServer: typeof vite.createServer,
            react: require.resolve("@vitejs/plugin-react"),
            reactPlugin: typeof require("@vitejs/plugin-react"),
        }
    },
}
`,
    })

    // CommonJS plugin that loads vite with import(), as vite-plugin-svgr does.
    plugin("cjs-dynamic-plugin", {
        "index.js": `module.exports = { load: async () => ({ version: (await import("vite")).version }) }\n`,
    })

    write(
        path.join(app, "probe.mjs"),
        `const direct = await import("vite")
const esm = await import("esm-plugin")
const createRequirePlugin = await import("esm-createrequire-plugin")
const cjs = (await import("cjs-plugin")).default
const nested = (await import("cjs-nested-plugin")).default
const dynamic = await (await import("cjs-dynamic-plugin")).default.load()
const lazy = (await import("cjs-lazy-plugin")).default.load()
console.log(JSON.stringify({
    direct: { version: direct.version, vite: import.meta.resolve("vite"), react: import.meta.resolve("@vitejs/plugin-react") },
    esm: esm.report,
    createRequire: createRequirePlugin.report,
    cjs: cjs.report,
    nested: nested.report,
    dynamic,
    lazy,
}))
`
    )
})

afterAll(() => {
    if (app) fs.rmSync(app, { recursive: true, force: true })
})

/**
 * Run the app the way the CLI runs a child with the loader registered: start
 * and serve pass it to node with --import, build puts it in NODE_OPTIONS so
 * every process the bundler starts has it.
 */
function run(catalystVite: "" | "8", via: "argv" | "NODE_OPTIONS" = "argv"): Probe {
    const registration = loaderImportArg(loaderPath)
    const result = spawnSync(
        process.execPath,
        via === "argv" ? ["--import", registration, "probe.mjs"] : ["probe.mjs"],
        {
            cwd: app,
            env: {
                ...withCatalystVite(catalystVite),
                ...(via === "NODE_OPTIONS" ? { NODE_OPTIONS: `--import ${registration}` } : {}),
            },
            encoding: "utf8",
        }
    )
    if (result.status !== 0) throw new Error(`probe exited ${result.status}:\n${result.stderr}`)
    const evaluations = result.stderr
        .split("\n")
        .filter((line) => line.startsWith("EVALUATION "))
        .map((line) => JSON.parse(line.slice("EVALUATION ".length)))
    return { report: JSON.parse(result.stdout.trim().split("\n").pop()!), evaluations }
}

/**
 * The environment of a run: a default run has no CATALYST_VITE at all, as the
 * CLI hands it to its children, and whatever the developer's shell exports is
 * not part of the run.
 */
function withCatalystVite(catalystVite: "" | "8" | string): NodeJS.ProcessEnv {
    const env = { ...process.env }
    delete env.CATALYST_VITE
    if (catalystVite) env.CATALYST_VITE = catalystVite
    return env
}

/** Every Vite a plugin reached, as the package folder its entry belongs to. */
const viteFolders = ({ report }: Probe) =>
    [
        report.direct.vite,
        report.esm.vite,
        report.createRequire.vite,
        report.cjs.vite,
        report.cjs.subpath,
        report.nested.vite,
    ].map(packageFolder)

/** Every version of Vite a plugin reported, however it asked. */
const viteVersions = ({ report, evaluations }: Probe) => [
    report.direct.version,
    report.esm.version,
    report.createRequire.version,
    report.cjs.version,
    report.nested.version,
    report.dynamic.version,
    report.lazy.version,
    ...evaluations.map((evaluation) => evaluation.vite),
]

describe("a default run, as the CLI starts it without --vite8", () => {
    let probe: Probe
    beforeAll(() => {
        probe = run("")
    }, 60_000)

    it("gives every plugin, in every module style, catalyst-core's own Vite 6", () => {
        for (const version of viteVersions(probe)) expect(version).toMatch(/^6\./)
        expect(new Set(viteFolders(probe))).toEqual(new Set([folders.vite6]))
    })

    it("really loads Vite 6 when a plugin requires it, with its API and the React plugin usable", () => {
        const { lazy } = probe.report
        expect(lazy).toMatchObject({ createServer: "function", reactPlugin: "function" })
        expect(lazy.version).toMatch(/^6\./)
    })

    it("gives plugins the React plugin catalyst-core depends on", () => {
        const { report } = probe
        for (const entry of [
            report.direct.react,
            report.esm.react,
            report.createRequire.react,
            report.cjs.react,
            report.lazy.react,
        ]) {
            expect(packageFolder(entry)).toBe(folders.pluginReact)
        }
    })

    it("leaves Node's CommonJS resolver as it is", () => {
        expect(probe.evaluations.length).toBeGreaterThan(0)
        for (const evaluation of probe.evaluations) expect(evaluation.redirect).toBe(false)
    })
})

describe("a run the CLI started with --vite8", () => {
    let probe: Probe
    beforeAll(() => {
        probe = run("8")
    }, 60_000)

    it("gives every plugin, in every module style, Vite 8", () => {
        for (const version of viteVersions(probe)) expect(version).toMatch(/^8\./)
    })

    it("resolves vite and its subpaths to the Vite 8 alias for import, require and require.resolve alike", () => {
        expect(new Set(viteFolders(probe))).toEqual(new Set([folders.vite8]))
    })

    it("never mixes: one Vite copy serves the whole run", () => {
        const copies = new Set(viteFolders(probe))
        expect(copies.size).toBe(1)
        expect(copies.has(folders.vite6)).toBe(false)
    })

    it("really loads Vite 8 when a plugin requires it, with its API and the React plugin usable", () => {
        const { lazy } = probe.report
        expect(lazy).toMatchObject({ createServer: "function", reactPlugin: "function" })
        expect(lazy.version).toMatch(/^8\./)
    })

    it("gives plugins the Vite 8 React plugin, from ESM and CommonJS", () => {
        const { report } = probe
        for (const entry of [
            report.direct.react,
            report.esm.react,
            report.createRequire.react,
            report.cjs.react,
            report.lazy.react,
        ]) {
            expect(packageFolder(entry)).toBe(folders.pluginReact8)
        }
    })

    it("redirects require in every thread that runs a plugin, the loader's own included", () => {
        expect(probe.evaluations.length).toBeGreaterThan(0)
        for (const evaluation of probe.evaluations) {
            expect(evaluation.redirect, `${evaluation.plugin} on the ${evaluation.thread} thread`).toBe(true)
        }
    })
})

describe("registered through NODE_OPTIONS, as the build gives it to the bundles", () => {
    it("gives every plugin Vite 8 in a Vite 8 run, from one copy", () => {
        const probe = run("8", "NODE_OPTIONS")
        for (const version of viteVersions(probe)) expect(version).toMatch(/^8\./)
        expect(new Set(viteFolders(probe))).toEqual(new Set([folders.vite8]))
        for (const evaluation of probe.evaluations) expect(evaluation.redirect).toBe(true)
    }, 60_000)

    it("gives every plugin Vite 6 in a default run, and wraps nothing", () => {
        const probe = run("", "NODE_OPTIONS")
        for (const version of viteVersions(probe)) expect(version).toMatch(/^6\./)
        expect(new Set(viteFolders(probe))).toEqual(new Set([folders.vite6]))
        for (const evaluation of probe.evaluations) expect(evaluation.redirect).toBe(false)
    }, 60_000)
})

describe("taking --vite8 out again", () => {
    it("brings Vite 6 back for the same app, with nothing left over from the Vite 8 run", () => {
        const withFlag = run("8")
        const withoutFlag = run("")
        const onVite8 = new Set(viteFolders(withFlag))
        const onVite6 = new Set(viteFolders(withoutFlag))
        expect([...onVite8]).toEqual([folders.vite8])
        expect([...onVite6]).toEqual([folders.vite6])
        for (const version of viteVersions(withoutFlag)) expect(version).toMatch(/^6\./)
    }, 60_000)
})

// The redirect itself, in a process of its own: it wraps a Node global, which
// a test worker must not carry into the other tests.
describe("installCjsViteRedirect", () => {
    const toolchainUrl = pathToFileURL(path.resolve(catalystRoot, "src/vite/toolchain.js")).href
    const inProcess = (catalystVite: string, body: string) => {
        const result = spawnSync(
            process.execPath,
            [
                "--input-type=module",
                "-e",
                `import Module, { createRequire } from "node:module"
import { installCjsViteRedirect } from ${JSON.stringify(toolchainUrl)}
const original = Module._resolveFilename
const require = createRequire(process.cwd() + "/")
${body}`,
            ],
            { env: withCatalystVite(catalystVite), encoding: "utf8" }
        )
        if (result.status !== 0) throw new Error(`exited ${result.status}:\n${result.stderr}`)
        return JSON.parse(result.stdout)
    }

    it("wraps nothing unless the run is a Vite 8 run", () => {
        // "" is no CATALYST_VITE at all, a default run as the CLI hands it.
        for (const value of ["", "6", "7", "true", "08"]) {
            expect(
                inProcess(
                    value,
                    "console.log(JSON.stringify({ installed: installCjsViteRedirect(), untouched: Module._resolveFilename === original }))"
                )
            ).toEqual({ installed: false, untouched: true })
        }
    })

    it("wraps once, however often it is asked", () => {
        expect(
            inProcess(
                "8",
                `const first = installCjsViteRedirect()
const wrapper = Module._resolveFilename
const second = installCjsViteRedirect()
console.log(JSON.stringify({ first, second, wrapped: wrapper !== original, wrappedOnce: Module._resolveFilename === wrapper }))`
            )
        ).toEqual({ first: true, second: true, wrapped: true, wrappedOnce: true })
    })

    it("sends vite to the alias whatever paths the caller looks in, and leaves other requests alone", () => {
        const result = inProcess(
            "8",
            `installCjsViteRedirect()
let missing
try { require.resolve("no-such-package-for-catalyst-test") } catch (error) { missing = { code: error.code, names: error.message.includes("no-such-package-for-catalyst-test") } }
console.log(JSON.stringify({
    plain: require.resolve("vite"),
    elsewhere: require.resolve("vite", { paths: ["/nonexistent"] }),
    subpath: require.resolve("vite/package.json"),
    builtin: require.resolve("node:fs"),
    path: require.resolve("path"),
    missing,
}))`
        )
        expect(packageFolder(result.plain)).toBe(folders.vite8)
        expect(packageFolder(result.elsewhere)).toBe(folders.vite8)
        expect(packageFolder(result.subpath)).toBe(folders.vite8)
        expect(result.builtin).toBe("node:fs")
        expect(result.path).toBe("path")
        // A request it does not own fails the way Node reports it, naming the module.
        expect(result.missing).toEqual({ code: "MODULE_NOT_FOUND", names: true })
    })
})
