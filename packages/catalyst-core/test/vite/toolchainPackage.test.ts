import fs from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { SUPPORTED_REACT_PLUGIN_RANGE, SUPPORTED_VITE_RANGE } from "../../src/vite/toolchain.js"

// Required, not imported: the repository root installs semver without its types.
const semver = createRequire(import.meta.url)("semver")

// catalyst-core takes its Vite from the app, so the one thing this package.json
// must get right is what it asks the app for, and that nothing it depends on
// rules out either Vite it supports.

const catalystRoot = path.resolve(__dirname, "../..")
const readManifest = (folder: string) =>
    JSON.parse(fs.readFileSync(path.join(folder, "package.json"), "utf8"))
const pkg = readManifest(catalystRoot)

/** package.json of an installed package, found the way Node finds it: in the node_modules folders above catalyst-core. */
const installedManifest = (name: string) => {
    for (let directory = catalystRoot; ; directory = path.dirname(directory)) {
        const file = path.join(directory, "node_modules", name, "package.json")
        if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8"))
        if (path.dirname(directory) === directory) throw new Error(`${name} is not installed`)
    }
}

describe("catalyst-core's package.json", () => {
    it("takes Vite from the app: a required peer on Vite 6 or Vite 8, not a dependency", () => {
        expect(SUPPORTED_VITE_RANGE).toBe("^6.4.5 || ^8.4.2")
        expect(pkg.peerDependencies.vite).toBe(SUPPORTED_VITE_RANGE)
        expect(pkg.dependencies).not.toHaveProperty("vite")
        expect(pkg.optionalDependencies).toBeUndefined()
        // Required peer for build and start; the production server does not load it.
        expect(pkg.peerDependenciesMeta ?? {}).not.toHaveProperty("vite")
    })

    it("has a Vite of its own to run its tests against", () => {
        expect(pkg.devDependencies.vite).toMatch(/^\^(6|8)\./)
    })

    // src/vite/node-loader.mjs imports esbuild. Vite 6 depended on it; Vite 8 only lists it as an
    // optional peer, so with Vite 8 and no esbuild of its own, every build and server start would fail.
    it("depends on esbuild itself, since only Vite 6 brings one", () => {
        expect(pkg.dependencies.esbuild).toBe("^0.28.2")
    })

    it("installs no second Vite and no alias of one", () => {
        const text = JSON.stringify(pkg)
        expect(text).not.toContain("catalyst-vite8")
        expect(text).not.toContain("npm:vite@")
        expect(text).not.toContain("npm:@vitejs")
    })

    // @vitejs/plugin-react has one major per Vite: 4.x peers Vite up to 7, 6.x peers Vite 8 only. So the
    // app declares it next to vite, ^4.4.1 for Vite 6 or ^6.3.1 for Vite 8, and catalyst-core imports it.
    it("takes @vitejs/plugin-react from the app too: a required peer on ^4.4.1 for Vite 6 or ^6.3.1 for Vite 8", () => {
        expect(SUPPORTED_REACT_PLUGIN_RANGE).toBe("^4.4.1 || ^6.3.1")
        expect(pkg.peerDependencies["@vitejs/plugin-react"]).toBe(SUPPORTED_REACT_PLUGIN_RANGE)
        expect(pkg.dependencies).not.toHaveProperty("@vitejs/plugin-react")
        expect(pkg.peerDependenciesMeta ?? {}).not.toHaveProperty("@vitejs/plugin-react")
    })

    it("has a React plugin of its own to run its tests against, the one that goes with its Vite", () => {
        expect(pkg.devDependencies["@vitejs/plugin-react"]).toBe("^4.4.1")
        const plugin = installedManifest("@vitejs/plugin-react")
        expect(semver.satisfies(plugin.version, "^4.4.1")).toBe(true)
        expect(semver.satisfies(installedManifest("vite").version, plugin.peerDependencies.vite)).toBe(true)
    })

    // A dependency whose peer range stopped at Vite 6 or Vite 7 would make npm nest a second Vite
    // for it, or refuse the install, and that would only show up in an app on the other major.
    it("depends on nothing whose own vite peer rules out Vite 6 or Vite 8", () => {
        const checked: string[] = []
        for (const name of Object.keys(pkg.dependencies)) {
            const range = installedManifest(name).peerDependencies?.vite
            if (!range) continue
            checked.push(name)
            for (const supported of ["6.4.5", "8.4.2"]) {
                expect(semver.satisfies(supported, range), `${name} peers vite ${range}`).toBe(true)
            }
        }
        expect(checked).toEqual(expect.arrayContaining(["vite-plugin-svgr"]))
    })

    it("lists only these peer dependencies, and only the React types are optional", () => {
        expect(Object.keys(pkg.peerDependencies).sort()).toEqual([
            "@types/react",
            "@vitejs/plugin-react",
            "react",
            "react-dom",
            "react-router",
            "vite",
        ])
        expect(pkg.peerDependenciesMeta).toEqual({ "@types/react": { optional: true } })
    })

    it("keeps the entry points and engines apps rely on", () => {
        expect(pkg.bin).toEqual({ catalyst: "bin/catalyst.js" })
        expect(pkg.engines).toEqual({ node: ">=22.12" })
        expect(pkg.type).toBe("module")
        expect(pkg.main).toBe("./dist/index.jsx")
        // Every entry point of the published package, target included: a changed
        // or missing target breaks an import in an app that uses it.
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
