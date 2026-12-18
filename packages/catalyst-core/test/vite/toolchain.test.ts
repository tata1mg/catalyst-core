import fs from "node:fs"
import { createRequire } from "node:module"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
    assertReactPluginMatches,
    assertViteDeclared,
    findInstalledReactPlugin,
    findInstalledVite,
    findViteDeclaration,
    isVite8,
    requireFromVite,
    resolveInstalledVite,
    resolveViteToolchainOrExit,
    viteBinPath,
} from "../../src/vite/toolchain.js"

// Required, not imported: the repository root installs semver without its types.
const semver = createRequire(import.meta.url)("semver")

// catalyst-core takes its Vite and its @vitejs/plugin-react from the app: peer
// dependencies, and only two pairs work. These tests build throwaway apps with a
// fake `vite` and plugin of the versions under test, so they do not depend on
// which ones this repository itself installed.

const roots: string[] = []
afterEach(() => {
    for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true })
})

const tempRoot = () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-toolchain-")))
    roots.push(root)
    return root
}
const write = (file: string, content: string) => {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content)
}
const writeJson = (file: string, value: unknown) => write(file, JSON.stringify(value))

/** `<dir>/node_modules/vite` of the given version; the shape of a real install. */
const installVite = (dir: string, version: string) => {
    const vite = path.join(dir, "node_modules", "vite")
    writeJson(path.join(vite, "package.json"), {
        name: "vite",
        version,
        exports: { "./package.json": "./package.json" },
    })
    write(path.join(vite, "bin", "vite.js"), "")
    return vite
}

/** `<dir>/node_modules/@vitejs/plugin-react` of the given version. Like the real one, it does not export its package.json. */
const installReactPlugin = (dir: string, version: string) => {
    const plugin = path.join(dir, "node_modules", "@vitejs", "plugin-react")
    writeJson(path.join(plugin, "package.json"), {
        name: "@vitejs/plugin-react",
        version,
        exports: { ".": "./dist/index.js" },
    })
    write(path.join(plugin, "dist", "index.js"), "")
    return plugin
}

/** The plugin that goes with a Vite, for an app that installed a working pair. */
const pluginFor = (vite?: string) =>
    vite?.startsWith("6.") ? "4.7.0" : vite?.startsWith("8.") ? "6.3.1" : undefined

/**
 * An app with catalyst-core in its node_modules; returns the app and the folder lookups start from.
 * It gets the plugin that goes with its Vite unless `reactPlugin` says another; null installs none.
 */
const makeApp = (
    {
        vite,
        reactPlugin,
        manifest = { devDependencies: { vite: "^6.4.5" } },
    }: {
        vite?: string
        reactPlugin?: string | null
        manifest?: Record<string, unknown>
    } = {},
    location = tempRoot()
) => {
    const app = location
    writeJson(path.join(app, "package.json"), { name: "fixture-app", ...manifest })
    const from = path.join(app, "node_modules", "catalyst-core")
    fs.mkdirSync(from, { recursive: true })
    if (vite) installVite(app, vite)
    const plugin = reactPlugin === undefined ? pluginFor(vite) : reactPlugin
    if (plugin) installReactPlugin(app, plugin)
    return { app, from }
}

// A catalyst-core folder that exists nowhere, so no node_modules above it can hold a vite.
const nowhere = path.join(
    path.parse(os.tmpdir()).root,
    "catalyst-no-such-folder",
    "node_modules",
    "catalyst-core"
)

const codeOf = (run: () => unknown) => {
    try {
        run()
    } catch (error) {
        return (error as { code?: string }).code
    }
    return undefined
}

describe("findInstalledVite", () => {
    it("finds the vite next to catalyst-core and reads its version and major", () => {
        const { app, from } = makeApp({ vite: "8.4.2" })

        const installed = findInstalledVite(from)

        expect(installed.version).toBe("8.4.2")
        expect(installed.major).toBe(8)
        expect(installed.packageJson).toBe(path.join(app, "node_modules", "vite", "package.json"))
    })

    it("finds a vite hoisted above the app", () => {
        const root = tempRoot()
        installVite(root, "6.4.6")
        const from = path.join(root, "apps", "web", "node_modules", "catalyst-core")
        fs.mkdirSync(from, { recursive: true })

        expect(findInstalledVite(from)).toMatchObject({ version: "6.4.6", major: 6 })
    })

    it("fails with CATALYST_VITE_MISSING when no vite is installed", () => {
        expect(codeOf(() => findInstalledVite(nowhere))).toBe("CATALYST_VITE_MISSING")
    })
})

describe("findInstalledReactPlugin", () => {
    it("finds the plugin next to catalyst-core and reads its version, though it exports no package.json", () => {
        const { app, from } = makeApp({ vite: "8.4.2" })

        expect(findInstalledReactPlugin(from)).toEqual({
            packageJson: path.join(app, "node_modules", "@vitejs", "plugin-react", "package.json"),
            version: "6.3.1",
        })
    })

    it("finds a plugin hoisted above the app", () => {
        const root = tempRoot()
        installReactPlugin(root, "4.7.0")
        const from = path.join(root, "apps", "web", "node_modules", "catalyst-core")
        fs.mkdirSync(from, { recursive: true })

        expect(findInstalledReactPlugin(from)).toMatchObject({ version: "4.7.0" })
    })

    it("finds the nearest copy, the one Node imports", () => {
        const root = tempRoot()
        installReactPlugin(root, "6.3.1")
        const { from } = makeApp({ vite: "6.4.6" }, path.join(root, "apps", "web"))

        expect(findInstalledReactPlugin(from)).toMatchObject({ version: "4.7.0" })
    })

    it("is null when none is installed", () => {
        expect(findInstalledReactPlugin(nowhere)).toBeNull()
    })
})

describe("assertReactPluginMatches", () => {
    const check = (from: string) => assertReactPluginMatches(findInstalledVite(from), from)

    it("returns the installed plugin when it goes with the Vite", () => {
        expect(check(makeApp({ vite: "6.4.6" }).from)).toMatchObject({ version: "4.7.0" })
        expect(check(makeApp({ vite: "8.4.2" }).from)).toMatchObject({ version: "6.3.1" })
    })

    it("fails with CATALYST_VITE_PLUGIN_MISMATCH when the plugin belongs to the other Vite", () => {
        const { from } = makeApp({ vite: "6.4.6", reactPlugin: "6.3.1" })

        expect(codeOf(() => check(from))).toBe("CATALYST_VITE_PLUGIN_MISMATCH")
    })

    it("fails with CATALYST_VITE_PLUGIN_MISSING when none is installed", () => {
        const { from } = makeApp({ vite: "8.4.2", reactPlugin: null })

        expect(codeOf(() => check(from))).toBe("CATALYST_VITE_PLUGIN_MISSING")
    })
})

describe("resolveInstalledVite", () => {
    it.each(["6.4.5", "6.4.6", "6.9.0", "8.4.2", "8.4.3", "8.9.0"])("accepts Vite %s", (version) => {
        const { from } = makeApp({ vite: version })

        expect(resolveInstalledVite(from).version).toBe(version)
    })

    // Below either floor, a prerelease of one, Vite 7 between the two supported majors, and the majors around them.
    it.each([
        "5.4.0",
        "6.4.4",
        "6.4.5-rc.0",
        "7.0.0",
        "7.3.8",
        "8.0.0",
        "8.3.8",
        "8.4.1",
        "8.4.2-beta.1",
        "8.5.0-beta.1",
        "9.0.0",
    ])("refuses Vite %s as unsupported, naming it and the range", (version) => {
        const { from } = makeApp({ vite: version })

        let error: (Error & { code?: string; hint?: string }) | undefined
        try {
            resolveInstalledVite(from)
        } catch (caught) {
            error = caught as Error
        }

        expect(error?.code).toBe("CATALYST_VITE_UNSUPPORTED")
        expect(error?.message).toContain(version)
        expect(error?.hint).toMatch(/vite@\^6\.4\.5.*vite@\^8\.4\.2/)
        expect(error?.hint).toContain("@vitejs/plugin-react@^4.4.1")
        expect(error?.hint).toContain("@vitejs/plugin-react@^6.3.1")
    })

    it("lets a missing vite through as CATALYST_VITE_MISSING", () => {
        expect(codeOf(() => resolveInstalledVite(nowhere))).toBe("CATALYST_VITE_MISSING")
    })
})

describe("findViteDeclaration", () => {
    it.each(["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"])(
        "sees vite declared in %s",
        (field) => {
            const { app } = makeApp({ manifest: { [field]: { vite: "^8.4.2" } } })

            expect(findViteDeclaration(app)).toEqual({ file: path.join(app, "package.json"), field })
        }
    )

    it("returns null when nothing declares vite", () => {
        const { app } = makeApp({ manifest: { dependencies: { react: "19.0.0" } } })

        expect(findViteDeclaration(app)).toBeNull()
    })

    // npm hoists catalyst-core to the workspace root, so that is the folder that installed it.
    it("uses the nearest ancestor that declares it, up to the folder that installed catalyst-core", () => {
        const root = tempRoot()
        writeJson(path.join(root, "package.json"), {
            workspaces: ["apps/*"],
            devDependencies: { vite: "^6.4.5" },
        })
        fs.mkdirSync(path.join(root, "node_modules", "catalyst-core"), { recursive: true })
        const app = path.join(root, "apps", "web")
        writeJson(path.join(app, "package.json"), { name: "web" })

        expect(findViteDeclaration(app)).toEqual({
            file: path.join(root, "package.json"),
            field: "devDependencies",
        })
    })

    // npm installs the peer the app never declared whatever a folder above the project says,
    // so a package.json outside the install must not count as the app's choice.
    it("does not look above the folder that installed catalyst-core", () => {
        const outer = tempRoot()
        writeJson(path.join(outer, "package.json"), {
            name: "unrelated",
            devDependencies: { vite: "^6.4.5" },
        })
        const { app } = makeApp({ manifest: {} }, path.join(outer, "app"))

        expect(findViteDeclaration(app)).toBeNull()
    })

    it("prefers the app's own declaration over an ancestor's", () => {
        const root = tempRoot()
        writeJson(path.join(root, "package.json"), { devDependencies: { vite: "^6.4.5" } })
        fs.mkdirSync(path.join(root, "node_modules", "catalyst-core"), { recursive: true })
        const app = path.join(root, "apps", "web")
        writeJson(path.join(app, "package.json"), { dependencies: { vite: "^8.4.2" } })

        expect(findViteDeclaration(app)?.file).toBe(path.join(app, "package.json"))
    })

    it("skips a folder whose package.json is missing or unreadable", () => {
        const root = tempRoot()
        writeJson(path.join(root, "package.json"), { devDependencies: { vite: "^6.4.5" } })
        fs.mkdirSync(path.join(root, "node_modules", "catalyst-core"), { recursive: true })
        const app = path.join(root, "apps", "web")
        write(path.join(app, "package.json"), "{ not json")

        expect(findViteDeclaration(app)?.file).toBe(path.join(root, "package.json"))
        expect(findViteDeclaration(path.join(root, "apps", "no-manifest"))?.file).toBe(
            path.join(root, "package.json")
        )
    })
})

describe("assertViteDeclared", () => {
    it("passes for an app that declares vite", () => {
        const { app } = makeApp()

        expect(assertViteDeclared(app).field).toBe("devDependencies")
    })

    // npm installs a peer the app never declared, and it takes the newest match:
    // Vite 8 for catalyst-core's `^6.4.5 || ^8.4.2`. The installed tree cannot tell
    // that apart from a declared Vite, so the app's own package.json is the check.
    it("fails with CATALYST_VITE_UNDECLARED even though a vite is installed", () => {
        const { app } = makeApp({ vite: "8.4.2", manifest: { dependencies: { react: "19.0.0" } } })

        expect(codeOf(() => assertViteDeclared(app))).toBe("CATALYST_VITE_UNDECLARED")
    })
})

describe("resolveViteToolchainOrExit", () => {
    const expectCode = (stderr: string, code: string) => {
        expect(stderr).toContain(`error ${code}  vite`)
        expect(stderr).toContain(
            `https://github.com/tata1mg/catalyst-core/blob/main/errors/PREFLIGHT/${code}.md`
        )
    }

    const run = (from: string, appRoot: string) => {
        let stderr = ""
        vi.spyOn(process.stderr, "write").mockImplementation(((chunk: string) => {
            stderr += String(chunk)
            return true
        }) as never)
        const exit = vi.spyOn(process, "exit").mockImplementation((() => {
            throw new Error("exit")
        }) as never)
        let result: ReturnType<typeof resolveViteToolchainOrExit> | undefined
        let exited = false
        try {
            result = resolveViteToolchainOrExit(from, appRoot)
        } catch (error) {
            if ((error as Error).message !== "exit") throw error
            exited = true
        } finally {
            vi.restoreAllMocks()
        }
        return {
            result,
            exited,
            exitCode: exit.mock.calls[0]?.[0],
            stderr: stderr.replace(/\u001b\[[0-9;]*m/g, ""),
        }
    }

    it("returns the installed Vite for a declared, supported one", () => {
        const { app, from } = makeApp({ vite: "8.4.2", manifest: { devDependencies: { vite: "^8.4.2" } } })

        const { result, exited, stderr } = run(from, app)

        expect(exited).toBe(false)
        expect(result).toMatchObject({ major: 8, version: "8.4.2" })
        expect(stderr).toBe("")
    })

    it("stops with the declaration hint when the app never declared vite", () => {
        const { app, from } = makeApp({ vite: "8.4.2", manifest: {} })

        const { exited, exitCode, stderr } = run(from, app)

        expect(exited).toBe(true)
        expect(exitCode).toBe(1)
        expectCode(stderr, "PREFLIGHT-031")
        expect(stderr).toContain("This app does not declare Vite in package.json.")
        expect(stderr.replace(/\s+/g, " ")).toContain("npm install -D")
        // The diagnostic wraps the hint, so look for each package spec on its own.
        for (const spec of [
            "vite@^6.4.5",
            "@vitejs/plugin-react@^4.4.1",
            "vite@^8.4.2",
            "@vitejs/plugin-react@^6.3.1",
        ]) {
            expect(stderr).toContain(spec)
        }
    })

    it("stops when a declared vite is not installed", () => {
        const { app } = makeApp()

        const { exited, exitCode, stderr } = run(nowhere, app)

        expect(exited).toBe(true)
        expect(exitCode).toBe(1)
        expectCode(stderr, "PREFLIGHT-032")
        expect(stderr).toContain("Vite is not installed.")
        expect(stderr.replace(/\s+/g, " ")).toContain("npm install --include=dev")
    })

    it("stops on an unsupported major and says which one it found", () => {
        const { app, from } = makeApp({ vite: "7.1.0" })

        const { exited, exitCode, stderr } = run(from, app)

        expect(exited).toBe(true)
        expect(exitCode).toBe(1)
        expectCode(stderr, "PREFLIGHT-033")
        expect(stderr).toContain("Vite 7.1.0")
    })

    // npm refuses every other pair when it installs, but `--force` and `--legacy-peer-deps` skip that, so
    // the gate has to. Each Vite below meets each plugin below, and a pair that is not on the list
    // cannot get through because each half is fine on its own.
    it("lets exactly Vite ^6.4.5 with plugin ^4.4.1 and Vite ^8.4.2 with plugin ^6.3.1 through", () => {
        const vites = [
            "5.4.0",
            "6.4.4",
            "6.4.5",
            "6.4.6",
            "6.9.0",
            "6.4.5-rc.0",
            "7.3.8",
            "8.0.0",
            "8.3.8",
            "8.4.1",
        ]
        vites.push("8.4.2", "8.9.0", "8.4.2-beta.1", "9.0.0")
        const plugins = [
            "3.1.0",
            "4.3.4",
            "4.4.0",
            "4.4.1",
            "4.7.0",
            "4.4.1-beta.0",
            "5.0.0",
            "5.2.0",
            "6.0.0",
            "6.3.0",
        ]
        plugins.push("6.3.1", "6.9.0", "6.3.1-rc.1", "7.0.0")

        const working: string[] = []
        for (const vite of vites) {
            for (const plugin of plugins) {
                const { app, from } = makeApp({ vite, reactPlugin: plugin })
                if (!run(from, app).exited) working.push(`vite ${vite} + plugin ${plugin}`)
            }
        }

        expect(working).toEqual([
            "vite 6.4.5 + plugin 4.4.1",
            "vite 6.4.5 + plugin 4.7.0",
            "vite 6.4.6 + plugin 4.4.1",
            "vite 6.4.6 + plugin 4.7.0",
            "vite 6.9.0 + plugin 4.4.1",
            "vite 6.9.0 + plugin 4.7.0",
            "vite 8.4.2 + plugin 6.3.1",
            "vite 8.4.2 + plugin 6.9.0",
            "vite 8.9.0 + plugin 6.3.1",
            "vite 8.9.0 + plugin 6.9.0",
        ])
    })

    it.each([
        ["6.4.6", "6.3.1", "^4.4.1"],
        ["8.4.2", "4.7.0", "^6.3.1"],
        ["6.4.6", "5.2.0", "^4.4.1"],
        ["8.4.2", "5.2.0", "^6.3.1"],
        ["8.4.2", "6.3.0", "^6.3.1"],
        ["6.4.6", "4.4.0", "^4.4.1"],
    ])(
        "stops on Vite %s with @vitejs/plugin-react %s and names the plugin that goes with it",
        (vite, plugin, wanted) => {
            const { app, from } = makeApp({ vite, reactPlugin: plugin })

            const { exited, exitCode, stderr } = run(from, app)

            expect(exited).toBe(true)
            expect(exitCode).toBe(1)
            expectCode(stderr, "PREFLIGHT-035")
            expect(stderr).toContain(
                `@vitejs/plugin-react ${plugin} is installed, which does not go with Vite ${vite}.`
            )
            expect(stderr.replace(/\s+/g, " ")).toContain(`npm install -D @vitejs/plugin-react@${wanted}`)
        }
    )

    it("stops when @vitejs/plugin-react is not installed", () => {
        const { app, from } = makeApp({ vite: "6.4.6", reactPlugin: null })

        const { exited, exitCode, stderr } = run(from, app)

        expect(exited).toBe(true)
        expect(exitCode).toBe(1)
        expectCode(stderr, "PREFLIGHT-034")
        expect(stderr).toContain("@vitejs/plugin-react is not installed.")
        expect(stderr.replace(/\s+/g, " ")).toContain("npm install -D @vitejs/plugin-react@^4.4.1")
    })

    it("judges the Vite first: an unsupported Vite is reported as that, whatever plugin it has", () => {
        const { app, from } = makeApp({ vite: "7.3.8", reactPlugin: "4.7.0" })

        const { exited, stderr } = run(from, app)

        expect(exited).toBe(true)
        expect(stderr).toContain("Vite 7.3.8 is installed, which catalyst-core does not support.")
        expect(stderr).not.toContain("@vitejs/plugin-react 4.7.0")
    })

    // In a workspace catalyst-core is hoisted to the root and resolves the root's Vite, while an
    // app with a Vite of its own loads that one in its plugins: two Vites in one run.
    it("stops when the app's own vite is another version than the one catalyst-core resolves", () => {
        const root = tempRoot()
        installVite(root, "8.4.2")
        installReactPlugin(root, "6.3.1")
        const from = path.join(root, "node_modules", "catalyst-core")
        fs.mkdirSync(from, { recursive: true })
        const app = path.join(root, "apps", "web")
        writeJson(path.join(app, "package.json"), { name: "web", dependencies: { vite: "^6.4.5" } })
        installVite(app, "6.4.5")

        const { exited, exitCode, stderr } = run(from, app)

        expect(exited).toBe(true)
        expect(exitCode).toBe(1)
        expectCode(stderr, "PREFLIGHT-036")
        expect(stderr).toContain("The app's own Vite is 6.4.5")
        expect(stderr).toContain("catalyst-core would run on Vite 8.4.2")
    })

    it("accepts an app in a workspace that loads the same vite as the hoisted catalyst-core", () => {
        const root = tempRoot()
        installVite(root, "8.4.2")
        installReactPlugin(root, "6.3.1")
        writeJson(path.join(root, "package.json"), {
            workspaces: ["apps/*"],
            dependencies: { vite: "^8.4.2" },
        })
        const from = path.join(root, "node_modules", "catalyst-core")
        fs.mkdirSync(from, { recursive: true })
        const app = path.join(root, "apps", "web")
        writeJson(path.join(app, "package.json"), { name: "web" })

        const { result, exited } = run(from, app)

        expect(exited).toBe(false)
        expect(result).toMatchObject({ major: 8, version: "8.4.2" })
    })

    it("has nothing to compare when the app's own folder reaches no vite", () => {
        const { from } = makeApp({ vite: "8.4.2" })
        const elsewhere = makeApp({ manifest: { dependencies: { vite: "^8.4.2" } } })

        const { exited, result } = run(from, elsewhere.app)

        expect(exited).toBe(false)
        expect(result).toMatchObject({ version: "8.4.2" })
    })

    it("does not swallow an error that is not about the toolchain", () => {
        const { app, from } = makeApp({ vite: "6.4.5" })
        write(path.join(app, "node_modules", "vite", "package.json"), "{ not json")

        expect(() => run(from, app)).toThrow()
    })

    it("does not swallow an unreadable @vitejs/plugin-react manifest either", () => {
        const { app, from } = makeApp({ vite: "6.4.5" })
        write(path.join(app, "node_modules", "@vitejs", "plugin-react", "package.json"), "{ not json")

        expect(() => run(from, app)).toThrow()
    })
})

// Resolved the way catalyst-core resolves its own: from the real catalyst-core folder.
describe("viteBinPath", () => {
    it("points at the bin of the Vite the app installed, not at a copy somewhere else", () => {
        const { app, from } = makeApp({ vite: "8.4.2" })

        expect(viteBinPath(from)).toBe(path.join(app, "node_modules", "vite", "bin", "vite.js"))
    })
})

describe("requireFromVite", () => {
    // Under pnpm the app's node_modules/vite is a link into the store, and Vite's own
    // dependencies sit beside the store copy, where catalyst-core cannot see them.
    it("loads a dependency of Vite from beside the real Vite folder", () => {
        const app = tempRoot()
        const store = path.join(app, "store", "vite@8", "node_modules")
        installVite(path.join(app, "store", "vite@8"), "8.4.2")
        write(path.join(store, "lightningcss", "index.js"), 'module.exports = { marker: "vites own copy" }')
        fs.mkdirSync(path.join(app, "node_modules", "catalyst-core"), { recursive: true })
        fs.symlinkSync(path.join(store, "vite"), path.join(app, "node_modules", "vite"), "dir")
        const from = path.join(app, "node_modules", "catalyst-core")

        expect(requireFromVite("lightningcss", from)).toEqual({ marker: "vites own copy" })
        expect(() => createRequire(path.join(from, "noop.js"))("lightningcss")).toThrow()
    })
})

// The repository's own install: whatever Vite it has, isVite8 must say what that Vite is.
describe("isVite8", () => {
    it("is true exactly when the Vite catalyst-core resolves is Vite 8", () => {
        const catalystRoot = path.resolve(__dirname, "../..")
        const { version } = JSON.parse(
            fs.readFileSync(
                createRequire(path.join(catalystRoot, "noop.js")).resolve("vite/package.json"),
                "utf8"
            )
        )

        expect(isVite8()).toBe(String(version).startsWith("8."))
    })
})
