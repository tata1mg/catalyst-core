import fs from "fs"
import os from "os"
import path from "path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { builtSimulatorApp, launchOnSimulator } from "../../src/native/buildIos/simulatorApp.js"

describe("launchOnSimulator", () => {
    const launched = () => "com.acme.shop: 4242\n"
    const refused = () => {
        throw new Error("Unable to lookup in current state: Booting")
    }
    beforeEach(() => void vi.useFakeTimers())
    afterEach(() => void vi.useRealTimers())

    it("is done at the first launch that gives a process id", async () => {
        const exec = vi.fn(launched)
        // No timers are run: waiting even once would leave this pending.
        expect(await launchOnSimulator("booted", "com.acme.shop", { exec })).toBe(true)
        expect(exec).toHaveBeenCalledTimes(1)
    })

    it("tries again while the simulator is starting", async () => {
        const exec = vi.fn(launched).mockImplementationOnce(refused).mockImplementationOnce(refused)
        const running = launchOnSimulator("booted", "com.acme.shop", { exec })
        await vi.advanceTimersByTimeAsync(2000)
        expect(await running).toBe(true)
        expect(exec).toHaveBeenCalledTimes(3)
    })

    it("gives up after ten tries", async () => {
        const exec = vi.fn(refused)
        const running = launchOnSimulator("booted", "com.acme.shop", { exec })
        await vi.advanceTimersByTimeAsync(10_000)
        expect(await running).toBe(false)
        expect(exec).toHaveBeenCalledTimes(10)
    })
})

describe("builtSimulatorApp", () => {
    let derivedData: string
    beforeEach(() => {
        derivedData = fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-derived-data-"))
    })
    afterEach(() => fs.rmSync(derivedData, { recursive: true, force: true }))

    const appIn = (folder: string) => {
        const app = path.join(
            derivedData,
            folder,
            "Build/Products/Debug-iphonesimulator/iosnativeWebView.app"
        )
        fs.mkdirSync(app, { recursive: true })
        return app
    }

    it("is the app this build wrote, never another project's", () => {
        appIn("iosnativeWebView-aaaaaaaaaaaaaaaaaaaaaaaaaaaa")
        expect(builtSimulatorApp(derivedData, "iosnativeWebView")).toBe(null)
        const built = appIn("iosnativeWebView-Build")
        expect(builtSimulatorApp(derivedData, "iosnativeWebView")).toBe(built)
    })
})
