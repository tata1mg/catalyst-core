import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"

// appConfig.js is CommonJS and requires diagnostic.js; load via createRequire
// so v8 coverage sees a single copy rather than merging a Vite-transformed copy.
const load = createRequire(import.meta.url)
const { loadAppConfig } = load("../../src/cli/appConfig.js") as {
    loadAppConfig: (cwd?: string) => Record<string, unknown>
}

class Exit extends Error {}

describe("loadAppConfig", () => {
    const tempDirs: string[] = []

    function makeTempApp() {
        const dir = mkdtempSync(path.join(tmpdir(), "catalyst-appconfig-"))
        tempDirs.push(dir)
        return dir
    }

    function spyProcessFailure() {
        let stderr = ""
        const exitSpy = vi.spyOn(process, "exit").mockImplementation((() => {
            throw new Exit()
        }) as never)
        const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(((chunk: string | Uint8Array) => {
            stderr += String(chunk)
            return true
        }) as never)
        return { exitSpy, getStderr: () => stderr, stderrSpy }
    }

    afterEach(() => {
        vi.restoreAllMocks()
        while (tempDirs.length > 0) {
            rmSync(tempDirs.pop()!, { recursive: true, force: true })
        }
    })

    it("reads and parses a valid config/config.json", () => {
        const dir = makeTempApp()
        mkdirSync(path.join(dir, "config"))
        writeFileSync(
            path.join(dir, "config", "config.json"),
            JSON.stringify({ NODE_SERVER_HOSTNAME: "localhost", NODE_SERVER_PORT: 3000 })
        )

        expect(loadAppConfig(dir)).toEqual({ NODE_SERVER_HOSTNAME: "localhost", NODE_SERVER_PORT: 3000 })
    })

    it("exits with an actionable diagnostic when config/config.json does not exist (ENOENT)", () => {
        const dir = makeTempApp()
        const configPath = path.join(dir, "config", "config.json")
        const { exitSpy, getStderr } = spyProcessFailure()

        expect(() => loadAppConfig(dir)).toThrow(Exit)
        expect(exitSpy).toHaveBeenCalledWith(1)
        const output = getStderr()
        expect(output).toContain("Config file not found")
        expect(output).toContain(configPath)
        expect(output).toContain("Every Catalyst app needs a config/config.json at its root.")
    })

    it("exits with a read error diagnostic when config/config.json fails with a non-ENOENT error", () => {
        const dir = makeTempApp()
        const configPath = path.join(dir, "config", "config.json")
        // Make config/config.json a directory so readFileSync throws EISDIR reliably on macOS and Linux.
        mkdirSync(configPath, { recursive: true })
        const { exitSpy, getStderr } = spyProcessFailure()

        expect(() => loadAppConfig(dir)).toThrow(Exit)
        expect(exitSpy).toHaveBeenCalledWith(1)
        const output = getStderr()
        expect(output).toContain("Could not read config file:")
        expect(output).toContain(configPath)
    })

    it("exits with a syntax diagnostic when config/config.json is invalid JSON", () => {
        const dir = makeTempApp()
        const configDir = path.join(dir, "config")
        const configPath = path.join(configDir, "config.json")
        mkdirSync(configDir, { recursive: true })
        writeFileSync(configPath, "{ not valid json")
        const { exitSpy, getStderr } = spyProcessFailure()

        expect(() => loadAppConfig(dir)).toThrow(Exit)
        expect(exitSpy).toHaveBeenCalledWith(1)
        const output = getStderr()
        expect(output).toContain("Config file is not valid JSON:")
        expect(output).toContain(configPath)
    })
})
