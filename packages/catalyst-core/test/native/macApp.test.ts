import fs from "fs"
import os from "os"
import path from "path"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
    codesignArgs,
    infoPlist,
    macOutputDir,
    macProductName,
    pidsRunningFrom,
    quitRunningApp,
} from "../../src/native/buildMac/app.js"
import { resolveMacConfig } from "../../src/native/buildMac/config.js"
import { assertSwift } from "../../src/native/buildMac/index.js"
import { SHARED_SOURCES, writeMacProject } from "../../src/native/buildMac/project.js"
import { composeMacPlugins } from "../../src/native/pluginComposerIos.js"
import { NATIVE_COMMANDS } from "../../src/native/bridge/constants/NativeInterfaces.js"

const temps: string[] = []
function tempDir() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-mac-app-"))
    temps.push(dir)
    return dir
}
afterEach(() => {
    for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

function thrown(run: () => unknown): any {
    try {
        run()
    } catch (error) {
        return error
    }
    throw new Error("expected a throw")
}

const DEFAULTS = {
    window: { width: 1200, height: 800, minWidth: 480, minHeight: 360 },
    titleBar: "standard",
    settingsPath: "",
    signingIdentity: "-",
    urlSchemes: [],
    provisioningProfile: "",
    push: "firebase",
}

describe("resolveMacConfig", () => {
    it("needs no config: a resizable window with a title bar, signed ad hoc", () => {
        for (const raw of [undefined, null, {}]) expect(resolveMacConfig(raw)).toEqual(DEFAULTS)
    })

    it("takes the app's settings", () => {
        const raw = {
            window: { width: 1000, minWidth: 700 },
            titleBar: "overlay",
            settingsPath: "/settings?tab=voice",
            signingIdentity: " Apple Development: Acme (ABCDE12345) ",
            urlSchemes: ["acme-shop", "acme-shop"],
        }
        expect(resolveMacConfig(raw)).toEqual({
            window: { width: 1000, height: 800, minWidth: 700, minHeight: 360 },
            titleBar: "overlay",
            settingsPath: "/settings?tab=voice",
            signingIdentity: "Apple Development: Acme (ABCDE12345)",
            urlSchemes: ["acme-shop"],
            provisioningProfile: "",
            push: "firebase",
        })
    })

    it("keeps the default sizes out of the way of the app's own", () => {
        expect(resolveMacConfig({ window: { width: 320 } }).window).toMatchObject({
            width: 320,
            minWidth: 320,
        })
        expect(resolveMacConfig({ window: { minHeight: 900 } }).window).toMatchObject({
            height: 900,
            minHeight: 900,
        })
    })

    it.each([
        ["a string", "yes", "must be an object"],
        ["an unknown key", { titlebar: "overlay" }, "mac.titlebar is not a setting"],
        ["an unknown window key", { window: { maxWidth: 1 } }, "mac.window.maxWidth is not a setting"],
        ["a size in quotes", { window: { width: "1200" } }, 'mac.window.width is "1200"'],
        ["a negative size", { window: { minHeight: -1 } }, "mac.window.minHeight is -1"],
        ["a window under its minimum", { window: { width: 300, minWidth: 400 } }, "smaller than"],
        ["an unknown title bar", { titleBar: "none" }, 'mac.titleBar is "none"'],
        ["another site as the settings path", { settingsPath: "//evil.test" }, "mac.settingsPath"],
        ["a settings path that would end the string", { settingsPath: '/a"+x' }, "mac.settingsPath"],
        ["a settings path without a slash", { settingsPath: "settings" }, "mac.settingsPath"],
        ["an identity with a line break", { signingIdentity: "a\nOTHER = b" }, "mac.signingIdentity"],
        ["one scheme without a list", { urlSchemes: "acme" }, "mac.urlSchemes must be a list"],
        ["a whole address as a scheme", { urlSchemes: ["acme://"] }, 'mac.urlSchemes has "acme://"'],
        ["a scheme with a capital", { urlSchemes: ["Acme"] }, 'mac.urlSchemes has "Acme"'],
        ["a scheme that is not text", { urlSchemes: [true] }, "mac.urlSchemes has true"],
        ["a scheme that is not the app's", { urlSchemes: ["acme", "https"] }, 'mac.urlSchemes has "https"'],
        ["an empty identity", { signingIdentity: "" }, "mac.signingIdentity"],
    ])("fails %s with MAC-001", (_name, raw, text) => {
        const error = thrown(() => resolveMacConfig(raw))
        expect(error.code).toBe("MAC-001")
        expect(error.message).toContain(text)
        expect(error.hint).toContain("WEBVIEW_CONFIG.mac")
    })
})

describe("the Swift package a Mac build compiles", () => {
    const nativeRoot = path.resolve(import.meta.dirname, "../../src/native")
    const constants = "CoreLogic/Sources/CatalystCoreLogic/Constants/ConfigConstants.swift"

    /** What createIosConfigPhase does, without its config. */
    const generateConstants = (content: string) => async (projectDir: string) => {
        const file = path.join(projectDir, constants)
        fs.mkdirSync(path.dirname(file), { recursive: true })
        fs.writeFileSync(file, content)
    }
    const write = (appRoot: string, raw = {}, content = "// one") =>
        writeMacProject({
            appRoot,
            nativeRoot,
            mac: resolveMacConfig(raw),
            appName: 'Acme "Shop"',
            push: { provider: "", environment: "", off: "no profile", dependencies: [] } as any,
            generateConstants: generateConstants(content),
            composePlugins: (projectPath: string) =>
                composeMacPlugins({ corePluginsRoot: "", projectPath, pluginConfig: {}, log: () => {} }),
        }).then(({ project }) => project)

    it("holds the shell, the shared iOS files, CoreLogic and the app's settings", async () => {
        const appRoot = tempDir()
        const project = await write(appRoot, {
            titleBar: "overlay",
            settingsPath: "/settings",
            window: { width: 900 },
            urlSchemes: ["acme", "acme-shop"],
        })
        expect(path.relative(appRoot, project)).toBe(path.join(".catalyst", "mac", "MacShell"))
        for (const file of SHARED_SOURCES) {
            const copy = path.join(project, "Sources/MacShell/Shared", path.basename(file))
            const original = path.join(nativeRoot, "iosnativeWebView/Sources", file)
            expect(fs.readFileSync(copy, "utf8")).toBe(fs.readFileSync(original, "utf8"))
        }
        expect(fs.readFileSync(path.join(project, constants), "utf8")).toBe("// one")
        const config = fs.readFileSync(path.join(project, "Sources/MacShell/MacConfig.swift"), "utf8")
        expect(config).toContain("NSSize(width: 900, height: 800)")
        expect(config).toContain("titleBarOverlay = true")
        expect(config).toContain('settingsPath = "/settings"')
        expect(config).toContain('urlSchemes: [String] = ["acme", "acme-shop"]')
        expect(config).toContain("locationEnabled = false")
        expect(config).toContain('appName = "Acme \\"Shop\\""')
    })

    it("rewrites only what changed, so the next build compiles only that", async () => {
        const appRoot = tempDir()
        const project = await write(appRoot)
        const old = new Date("2020-01-01")
        const files = ["Package.swift", "Sources/MacShell/MacConfig.swift", constants].map((f) =>
            path.join(project, f)
        )
        for (const file of files) fs.utimesSync(file, old, old)
        fs.writeFileSync(path.join(project, "Sources/MacShell/Removed.swift"), "")

        await write(appRoot, { titleBar: "overlay" })
        const kept = files.map((file) => fs.statSync(file).mtimeMs === old.getTime())
        expect(kept).toEqual([true, false, true])
        expect(fs.existsSync(path.join(project, "Sources/MacShell/Removed.swift"))).toBe(false)
    })
})

describe("the commands the shell announces", () => {
    it("are the ones it answers, by the names the page uses", () => {
        const source = fs.readFileSync(
            path.resolve(
                import.meta.dirname,
                "../../src/native/macnativeWebView/Sources/MacShell/MacBridge.swift"
            ),
            "utf8"
        )
        const list = /static let commands = \[([^\]]*)\]/.exec(source)![1]
        const announced = [...list.matchAll(/"(\w+)"/g)].map((match) => match[1])
        // And nothing it answers is missing from the list, but for these.
        const answered = [...source.matchAll(/^ +case ("\w+"[^:]*):/gm)].flatMap((match) =>
            [...match[1].matchAll(/"(\w+)"/g)].map(([, name]) => name)
        )
        const unlisted = ["exportCatalystTrace", "dragWindow", "zoomWindow"]
        expect(answered.filter((name) => !unlisted.includes(name)).sort()).toEqual([...announced].sort())
        // Two more of the iOS bridge, which are in no list: useNotification posts the first itself.
        const known = [...Object.values(NATIVE_COMMANDS), "checkNotificationPermissionStatus", "logger"]
        expect(announced.length).toBeGreaterThan(10)
        for (const command of announced) {
            expect(known).toContain(command)
            expect(source).toMatch(new RegExp(`case [^\\n]*"${command}"`))
        }
    })
})

describe("Info.plist", () => {
    const app = {
        appId: "com.acme.shop",
        appName: "A/B Shop",
        version: { marketing: "1.2.0", build: 7 },
        localHttp: false,
        release: true,
        icon: true,
    }

    it("carries the app's id, name and version", () => {
        expect(infoPlist(app)).toMatchObject({
            CFBundleIdentifier: "com.acme.shop",
            CFBundleName: "A/B Shop",
            CFBundleExecutable: "A-B Shop",
            CFBundleShortVersionString: "1.2.0",
            CFBundleVersion: "7",
            CFBundleIconFile: "AppIcon",
        })
        expect(infoPlist({ ...app, icon: false })).not.toHaveProperty("CFBundleIconFile")
    })

    it("asks for the microphone, the camera and speech recognition", () => {
        for (const name of ["Microphone", "Camera", "SpeechRecognition"]) {
            expect(infoPlist(app)).toHaveProperty(`NS${name}UsageDescription`)
        }
    })

    it("loads plain http only in a debug build, or from this network when the release does", () => {
        expect(infoPlist(app)).not.toHaveProperty("NSAppTransportSecurity")
        expect(infoPlist({ ...app, localHttp: true }).NSAppTransportSecurity).toEqual({
            NSAllowsLocalNetworking: true,
        })
        expect(infoPlist({ ...app, release: false }).NSAppTransportSecurity).toEqual({
            NSAllowsArbitraryLoads: true,
        })
    })
})

describe("signing", () => {
    const sign = (identity: string, release: boolean) =>
        codesignArgs("/x/Shop.app", { identity, entitlements: "/x/e", release }).join(" ")

    it("is ad hoc without a certificate", () => {
        expect(sign("-", true)).toBe("--force --sign - --entitlements /x/e /x/Shop.app")
    })

    it("turns the hardened runtime on for a certificate, which notarization needs", () => {
        expect(sign("Developer ID", false)).toContain("--options runtime --entitlements")
        expect(sign("Developer ID", true)).toContain("--options runtime --timestamp")
    })
})

describe("the Swift tools", () => {
    const spawn = (result: object) => (() => ({ status: 0, stdout: "", stderr: "", ...result })) as any

    it("are found through xcrun, from Xcode or the Command Line Tools", () => {
        const stdout = "swift-driver version: 1.1 Apple Swift version 6.3 (swiftlang-6.3)"
        expect(assertSwift({ platform: "darwin", spawn: spawn({ stdout }) })).toBe("6.3")
    })

    it("fail with MAC-002 off macOS, when missing and when the licence is open", () => {
        expect(thrown(() => assertSwift({ platform: "linux" })).code).toBe("MAC-002")
        const missing = spawn({ status: null, error: new Error("spawn xcrun ENOENT") })
        expect(thrown(() => assertSwift({ platform: "darwin", spawn: missing })).message).toContain("ENOENT")
        const licence = spawn({ status: 69, stderr: "You have not agreed to the Xcode license.\nmore" })
        const error = thrown(() => assertSwift({ platform: "darwin", spawn: licence }))
        expect(error.code).toBe("MAC-002")
        expect(error.message).toContain("You have not agreed")
        expect(error.message).not.toContain("more")
    })
})

describe("the .app", () => {
    it("is named after the app", () => {
        expect(macProductName("My Shop")).toBe("My Shop")
        expect(macProductName("A/B: C")).toBe("A-B- C")
        expect(macProductName("..")).toBe("Catalyst App")
        expect(macProductName(undefined)).toBe("Catalyst App")
    })

    it("goes to build-output/mac", () => {
        const version = { versionName: "1.2.0", buildNumber: 7 }
        const relative = (options: object) => path.relative("/app", macOutputDir("/app", options as any))
        expect(relative({ release: false, version })).toBe(path.join("build-output", "mac", "debug"))
        expect(relative({ release: true, version })).toBe(path.join("build-output", "mac", "1.2.0-7"))
    })
})

describe("quitting the copy an earlier build opened", () => {
    const app = "/work/shop/build-output/mac/debug/My Shop.app"
    const ps = [
        "  101 /Applications/My Shop.app/Contents/MacOS/shell",
        `  102 ${app}/Contents/MacOS/shell`,
        `  103 ${app}.old/Contents/MacOS/shell`,
        "  104 /bin/zsh",
    ].join("\n")

    it("matches this build's app only, not one with the same name elsewhere", () => {
        expect(pidsRunningFrom(app, ps)).toEqual([102])
    })

    it("asks it once to quit and waits until it is gone", async () => {
        const kill = vi.spyOn(process, "kill").mockImplementation(() => true)
        const answers = [ps, ps, ""]
        await quitRunningApp(app, { listProcesses: () => answers.shift() ?? "" })
        expect(kill.mock.calls).toEqual([[102, "SIGTERM"]])
        kill.mockRestore()
    })

    it("does not replace an app that will not quit", async () => {
        const kill = vi.spyOn(process, "kill").mockImplementation(() => true)
        await expect(quitRunningApp(app, { listProcesses: () => ps, tries: 2 })).rejects.toThrow(
            /still running/
        )
        kill.mockRestore()
    })
})
