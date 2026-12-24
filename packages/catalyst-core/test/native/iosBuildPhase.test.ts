import fs from "fs"
import { createRequire } from "module"
import os from "os"
import path from "path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const require = createRequire(import.meta.url)
const childProcess = require("child_process")
const BUILD_PHASE = require.resolve("../../src/native/buildIos/build.js")
// ES modules until the package is built, which require() cannot load.
const STUBS = {
    [require.resolve("../../src/native/utils.js")]: {},
    [require.resolve("../../src/native/buildIos/signing.js")]: {
        DEBUG_BUILD_SETTINGS: [],
        xcodeAuthArgs: () => [],
    },
}
const original = { execSync: childProcess.execSync, execFileSync: childProcess.execFileSync }

type Run = (command: string, args: string[]) => string

/** The build phase with every command it would run replaced by a stub. */
function buildPhase({
    execFileSync = () => "",
    execSync = () => "",
}: { execFileSync?: Run; execSync?: Run } = {}) {
    childProcess.execFileSync = vi.fn(execFileSync)
    childProcess.execSync = vi.fn(execSync)
    delete require.cache[BUILD_PHASE]
    for (const [file, exports] of Object.entries(STUBS)) {
        require.cache[file] = { id: file, filename: file, loaded: true, exports } as NodeModule
    }
    const progress = new Proxy({ currentStep: { id: "launch" } }, { get: (t, key) => t[key] ?? (() => {}) })
    const phase = require(BUILD_PHASE)({
        WEBVIEW_CONFIG: {},
        PROJECT_NAME: "iosnativeWebView",
        SCHEME_NAME: "iosnativeWebView",
        APP_BUNDLE_ID: "com.acme.shop",
        IPHONE_MODEL: "Catalyst iPhone",
        progress,
        runCommand: vi.fn(async () => ""),
        runCommandStreaming: vi.fn(async () => ""),
    })
    const launches = () =>
        childProcess.execFileSync.mock.calls.filter(([, args]) => args[1] === "launch").length
    return { phase, launches }
}

let home: string
const realHome = process.env.HOME
beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-ios-build-"))
    process.env.HOME = home
})
afterEach(() => {
    vi.useRealTimers()
    Object.assign(childProcess, original)
    delete require.cache[BUILD_PHASE]
    for (const file of Object.keys(STUBS)) delete require.cache[file]
    process.env.HOME = realHome
    fs.rmSync(home, { recursive: true, force: true })
})

describe("launching the app on the simulator", () => {
    it("is done at the first launch that gives a process id", async () => {
        vi.useFakeTimers()
        const { phase, launches } = buildPhase({
            execFileSync: (_, args) => (args[1] === "launch" ? "com.acme.shop: 4242\n" : ""),
        })
        // No timers are run: waiting even once would leave this pending.
        await phase.installAndLaunchApp("/build/iosnativeWebView.app")
        expect(launches()).toBe(1)
    })

    it("tries again while the simulator is not ready", async () => {
        vi.useFakeTimers()
        let tries = 0
        const { phase, launches } = buildPhase({
            execFileSync: (_, args) => {
                if (args[1] !== "launch") return ""
                if (++tries < 3) throw new Error("Unable to lookup in current state: Booting")
                return "com.acme.shop: 4242\n"
            },
        })
        const done = phase.installAndLaunchApp("/build/iosnativeWebView.app")
        await vi.advanceTimersByTimeAsync(2000)
        await done
        expect(launches()).toBe(3)
    })
})

describe("finding the built app", () => {
    const appIn = (folder: string) => {
        const app = path.join(
            home,
            "Library/Developer/Xcode/DerivedData",
            folder,
            "Build/Products/Debug-iphonesimulator/iosnativeWebView.app"
        )
        fs.mkdirSync(app, { recursive: true })
        return app
    }

    it("takes the app this build wrote, without searching", async () => {
        appIn("iosnativeWebView-aaaaaaaaaaaaaaaaaaaaaaaaaaaa")
        const built = appIn("iosnativeWebView-Build")
        const { phase } = buildPhase()
        expect(await phase.findAppPath()).toBe(built)
        expect(childProcess.execSync).not.toHaveBeenCalled()
    })

    it("still searches when the app is somewhere else", async () => {
        const { phase } = buildPhase({ execSync: () => "/elsewhere/iosnativeWebView.app\n" })
        expect(await phase.findAppPath()).toBe("/elsewhere/iosnativeWebView.app")
    })
})
