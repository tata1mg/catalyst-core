import fs from "fs"
import os from "os"
import path from "path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { withPlugins } from "../../src/native/buildMac/app.js"
import { resolveMacConfig } from "../../src/native/buildMac/config.js"
import { writeMacProject } from "../../src/native/buildMac/project.js"
import { composeIosPlugins, composeMacPlugins } from "../../src/native/pluginComposerIos.js"

const nativeRoot = path.resolve(import.meta.dirname, "../../src/native")
const internalPlugins = path.join(nativeRoot, "internal-plugins")

let root: string
let plugins: string
beforeEach(() => {
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-mac-plugins-")))
    plugins = path.join(root, "plugins")
})
afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

/** A plugin on disk, with a Swift file for each folder named. */
function plugin(name: string, manifest: object, files: Record<string, string>) {
    const dir = path.join(plugins, name)
    const all = {
        ...files,
        "manifest.json": JSON.stringify({
            id: `test.${name}`,
            configKey: name,
            version: "1.0.0",
            displayName: name,
            description: name,
            category: "test",
            commands: ["go"],
            ...manifest,
        }),
    }
    for (const [file, content] of Object.entries(all)) {
        fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
        fs.writeFileSync(path.join(dir, file), content)
    }
}

const compose = (pluginConfig: object, corePluginsRoot = plugins) => {
    const lines: string[] = []
    const projectPath = path.join(root, "generated")
    const log = (message: string) => lines.push(message)
    const result = composeMacPlugins({ corePluginsRoot, projectPath, pluginConfig, log })
    const read = (file: string) =>
        fs.readFileSync(path.join(projectPath, "Sources/Core/Plugins", file), "utf8")
    return { ...result, lines, read, projectPath }
}

describe("a plugin's mac block", () => {
    it("compiles the plugin's own Mac sources by default", () => {
        plugin(
            "scan",
            { platforms: ["ios", "mac"], ios: { className: "Scan" }, mac: { className: "MacScan" } },
            { "ios/Scan.swift": "// phone", "mac/MacScan.swift": "// mac" }
        )
        const { read, projectPath, unsupported } = compose({ scan: true })
        expect(read("GeneratedPluginIndex.swift")).toContain('"test.scan": { MacScan() }')
        expect(read("GeneratedPluginIndex.swift")).toContain('"test.scan": Set(["go"])')
        expect(read("Internal/test_scan/MacScan.swift")).toBe("// mac")
        expect(
            fs.existsSync(path.join(projectPath, "Sources/Core/Plugins/Internal/test_scan/Scan.swift"))
        ).toBe(false)
        expect(unsupported).toEqual([])
    })

    it('shares the iPhone app\'s sources with "sources": "ios"', () => {
        const { read, unsupported } = compose({ deviceInfo: true }, internalPlugins)
        expect(read("Internal/io_catalyst_device_info/DeviceInfoPlugin.swift")).toContain(
            "class DeviceInfoPlugin"
        )
        expect(unsupported).toEqual([])
    })

    it("carries packages, plist keys, schemes, entitlements and resources", () => {
        plugin(
            "pay",
            {
                platforms: ["mac"],
                mac: {
                    className: "Pay",
                    dependencies: [{ url: "https://x.test/pay.git", from: "1.0.0", products: ["Pay"] }],
                    infoPlist: { NSContactsUsageDescription: "To pay a friend" },
                    urlSchemes: [{ schemes: ["pay"] }],
                    entitlements: { "com.apple.security.personal-information.addressbook": true },
                    resources: ["mac/resources"],
                },
            },
            { "mac/Pay.swift": "", "mac/resources/logo/a.png": "png" }
        )
        const result = compose({ pay: true })
        expect(result.dependencies).toMatchObject([{ package: "pay", products: ["Pay"] }])
        expect(result.infoPlist).toEqual({ NSContactsUsageDescription: "To pay a friend" })
        expect(result.urlSchemes).toEqual([{ name: "test.pay", schemes: ["pay"] }])
        expect(result.entitlements).toEqual({ "com.apple.security.personal-information.addressbook": true })
        expect(result.resources).toMatchObject([
            { bundleRelativePath: "PluginResources/test_pay/logo/a.png" },
        ])
    })

    it("is required when platforms says mac, and only knows two source folders", () => {
        plugin("a", { platforms: ["mac"] }, {})
        expect(() => compose({ a: true })).toThrow("'mac' config is required for plugin 'test.a'")
        plugin("a", { platforms: ["mac"], mac: { className: "A", sources: "../b" } }, {})
        expect(() => compose({ a: true })).toThrow(`'mac.sources' must be "mac" or "ios"`)
        plugin("a", { platforms: ["mac"], mac: { className: "A" } }, { "ios/A.swift": "" })
        expect(() => compose({ a: true })).toThrow("Mac source directory missing")
    })
})

describe("a plugin without one", () => {
    it("is named, and is not in the registry the page can read", () => {
        plugin(
            "scan",
            { platforms: ["ios"], ios: { className: "Scan" } },
            { "ios/Scan.swift": "import UIKit" }
        )
        const { unsupported, read } = compose({ scan: true })
        expect(unsupported).toEqual(["test.scan"])
        expect(read("GeneratedPluginIndex.swift")).not.toContain("scan")
    })

    it("changes nothing for iOS, and a mac block does not either", () => {
        const files = { "ios/Scan.swift": "// phone", "mac/MacScan.swift": "// mac" }
        const ios = { className: "Scan", querySchemes: ["maps"] }
        const composed = (manifest: object) => {
            plugin("scan", manifest, files)
            const iosProjectPath = path.join(root, "ios")
            const options = { corePluginsRoot: plugins, pluginConfig: { scan: true }, log: () => {} }
            const result = composeIosPlugins({ ...options, iosProjectPath })
            const index = path.join(iosProjectPath, "Sources/Core/Plugins/GeneratedPluginIndex.swift")
            return [result, fs.readFileSync(index, "utf8")]
        }
        const before = composed({ platforms: ["ios"], ios })
        expect(composed({ platforms: ["ios", "mac"], ios, mac: { className: "MacScan" } })).toEqual(before)
        expect(before[0]).toMatchObject({ pluginCount: 1, querySchemes: ["maps"] })
    })
})

describe("what the build does with them", () => {
    const write = (pluginConfig: object) =>
        writeMacProject({
            appRoot: root,
            nativeRoot,
            mac: resolveMacConfig({}),
            appName: "Shop",
            push: { provider: "", environment: "", off: "", dependencies: [] } as any,
            generateConstants: async (dir: string) => {
                fs.mkdirSync(path.join(dir, "CoreLogic"), { recursive: true })
            },
            composePlugins: (projectPath: string) =>
                composeMacPlugins({ corePluginsRoot: plugins, projectPath, pluginConfig, log: () => {} }),
        })

    it("compiles them into the shell with their packages, and takes them out again", async () => {
        plugin(
            "pay",
            {
                platforms: ["mac"],
                mac: {
                    className: "Pay",
                    dependencies: [{ url: "https://x.test/pay.git", exact: "1.2.3", products: ["PayKit"] }],
                },
            },
            { "mac/Pay.swift": "// pay" }
        )
        const { project } = await write({ pay: true })
        const swift = path.join(project, "Sources/MacShell/Plugins/Internal/test_pay/Pay.swift")
        const manifest = () => fs.readFileSync(path.join(project, "Package.swift"), "utf8")
        expect(fs.readFileSync(swift, "utf8")).toBe("// pay")
        expect(manifest()).toContain('.package(url: "https://x.test/pay.git", exact: "1.2.3"),')
        expect(manifest()).toContain('.product(name: "PayKit", package: "pay"),')

        await write({ pay: false })
        expect(fs.existsSync(swift)).toBe(false)
        expect(manifest()).not.toContain("pay")
    })

    it("adds plist keys and schemes to the shell's own", () => {
        const plist = {
            NSCameraUsageDescription: "shell",
            NSAppTransportSecurity: { A: true },
            CFBundleURLTypes: [{ CFBundleURLSchemes: ["shop"] }],
        }
        expect(withPlugins(plist, undefined)).toEqual(plist)
        expect(
            withPlugins(plist, {
                infoPlist: { NSCameraUsageDescription: "plugin", NSAppTransportSecurity: { B: true } },
                urlSchemes: [{ name: "test.pay", schemes: ["pay"] }],
            })
        ).toEqual({
            NSCameraUsageDescription: "plugin",
            NSAppTransportSecurity: { A: true, B: true },
            CFBundleURLTypes: [
                { CFBundleURLSchemes: ["shop"] },
                { CFBundleURLName: "test.pay", CFBundleURLSchemes: ["pay"] },
            ],
        })
    })
})
