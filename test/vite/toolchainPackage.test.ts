import fs from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { findVite8Toolchain, VITE8_ALIASES } from "../../src/vite/toolchain.js"

// What the Vite 8 opt-in must leave alone in catalyst-core's own package.json,
// so an app that never passes --vite8 installs and runs exactly what it did
// before. The baseline values are what catalyst-core published before the
// opt-in existed (origin/main when it was added), plus the one change that
// landed ahead of it: partial prerendering (#606) made react and react-dom
// peer dependencies, so an app's own React is the only copy.

const catalystRoot = path.resolve(__dirname, "../..")
const readManifest = (folder: string) =>
    JSON.parse(fs.readFileSync(path.join(folder, "package.json"), "utf8"))
const pkg = readManifest(catalystRoot)

// What an alias name resolves to from catalyst-core's folder, as a real folder.
// With npm the alias is a plain folder; with pnpm it is a symlink, whose real
// folder is named after the package (vite), so the folder's name says nothing.
const fromCatalyst = createRequire(path.join(catalystRoot, "noop.js"))
const packageFolderOf = (file: string) => {
    let dir = path.dirname(fs.realpathSync(file))
    while (!fs.existsSync(path.join(dir, "package.json"))) dir = path.dirname(dir)
    return dir
}

describe("catalyst-core's package.json", () => {
    it("keeps Vite 6 and the React plugin for it as the dependencies every app gets", () => {
        expect(pkg.dependencies.vite).toMatch(/^\^6\./)
        expect(pkg.dependencies["@vitejs/plugin-react"]).toMatch(/^\^4\./)
    })

    it("adds Vite 8 only as optional aliases, so an install that cannot fetch them still works", () => {
        expect(pkg.optionalDependencies).toEqual({
            "catalyst-vite8": expect.stringMatching(/^npm:vite@\^8\./),
            "catalyst-vite8-plugin-react": expect.stringMatching(/^npm:@vitejs\/plugin-react@\^5\./),
        })
        // The names the code looks up are the names the install declares.
        expect(Object.keys(pkg.optionalDependencies).sort()).toEqual(Object.values(VITE8_ALIASES).sort())
        // Never as the real names: those would replace what the app has.
        for (const name of Object.keys(VITE8_ALIASES)) {
            expect(pkg.optionalDependencies).not.toHaveProperty(name)
            expect(pkg.dependencies).not.toHaveProperty(`catalyst-${name}`)
        }
    })

    it("adds no peer dependency, so an app has nothing new to install or satisfy", () => {
        // The peers are the ones partial prerendering already declared; none of
        // them is Vite, a Vite 8 alias or a React plugin.
        expect(pkg.peerDependencies).toEqual({
            "@types/react": "^19.0.0",
            react: "^19.0.0",
            "react-dom": "^19.0.0",
            "react-router": "^7.18.2",
        })
        expect(Object.keys(pkg.peerDependencies).filter((name) => /vite/i.test(name))).toEqual([])
        expect(pkg.peerDependenciesMeta).toEqual({ "@types/react": { optional: true } })
    })

    it("is still the one package: no second catalyst-core package next to it", () => {
        expect(fs.existsSync(path.join(catalystRoot, "..", "catalyst-core-vite8"))).toBe(false)
        expect(JSON.stringify(pkg)).not.toContain("catalyst-core-vite8")
    })

    it("keeps the entry points and engines apps rely on", () => {
        expect(pkg.bin).toEqual({ catalyst: "bin/catalyst.js" })
        expect(pkg.engines).toEqual({ node: ">=22.12" })
        expect(pkg.type).toBe("module")
        expect(pkg.main).toBe("./dist/index.jsx")
        // Every entry point of the published package, target included: a changed
        // or missing target breaks an import in an app that never asked for Vite 8.
        expect(pkg.exports).toMatchObject({
            ".": { types: "./dist/index.d.ts", default: "./dist/index.jsx" },
            "./package.json": "./package.json",
            "./logger": "./dist/logger.js",
            "./router/ClientRouter": {
                types: "./dist/router/ClientRouter.d.ts",
                default: "./dist/router/ClientRouter.js",
            },
            "./WebBridge": {
                types: "./dist/native/bridge/WebBridge.d.ts",
                default: "./dist/native/bridge/WebBridge.js",
            },
            "./hooks": {
                types: "./dist/native/bridge/hooks.d.ts",
                default: "./dist/native/bridge/hooks.js",
            },
            "./errors": "./dist/errors/index.js",
            "./webmcp": "./dist/webmcp/index.js",
            "./webmcp/shim": "./dist/webmcp/shim-entry.js",
            "./sentry": "./dist/sentry.cjs",
            "./otel": "./dist/otel.js",
        })
    })
})

describe("the installed Vite 8 toolchain", () => {
    const toolchain = findVite8Toolchain()!

    it("is Vite 8, under the alias name, whose own Node range fits catalyst-core's", () => {
        const vite = readManifest(toolchain.vite)
        expect(packageFolderOf(fromCatalyst.resolve(`${VITE8_ALIASES.vite}/package.json`))).toBe(
            toolchain.vite
        )
        expect(vite.version).toMatch(/^8\./)
        // The oldest Node catalyst-core supports must be one Vite 8 supports.
        expect(vite.engines.node).toContain(">=22.12")
    })

    it("has a React plugin whose peer range takes Vite 8, so it runs on the Vite it is paired with", () => {
        const plugin = readManifest(toolchain.pluginReact)
        // The plugin does not export its package.json, so find it through its entry.
        expect(packageFolderOf(fromCatalyst.resolve(VITE8_ALIASES["@vitejs/plugin-react"]))).toBe(
            toolchain.pluginReact
        )
        expect(plugin.peerDependencies.vite).toMatch(/\^8/)
    })
})
