import fs from "node:fs"
import { createRequire } from "node:module"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { loadAppConfig } = createRequire(import.meta.url)("../../src/cli/appConfig.js")

let app: string
let printed: string

beforeEach(() => {
    app = fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-app-config-"))
    fs.mkdirSync(path.join(app, "config"))
    printed = ""
    vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
        printed += chunk
        return true
    })
    // The real one never returns.
    vi.spyOn(process, "exit").mockImplementation((code) => {
        throw new Error(`exit ${code}`)
    })
})

afterEach(() => {
    vi.restoreAllMocks()
    fs.rmSync(app, { recursive: true, force: true })
})

const configFile = () => path.join(app, "config", "config.json")

describe("loadAppConfig", () => {
    it("returns the parsed config", () => {
        fs.writeFileSync(configFile(), '{ "APPLICATION": "shop" }')
        expect(loadAppConfig(app)).toEqual({ APPLICATION: "shop" })
        expect(printed).toBe("")
    })

    it("says that the file is missing, and exits", () => {
        expect(() => loadAppConfig(app)).toThrow("exit 1")
        expect(printed).toContain("Config file not found")
    })

    it("says why the file cannot be read, and exits", () => {
        fs.mkdirSync(configFile())
        expect(() => loadAppConfig(app)).toThrow("exit 1")
        expect(printed).toContain("Could not read config file")
    })

    it("says that the file is not valid JSON, and exits", () => {
        fs.writeFileSync(configFile(), "{")
        expect(() => loadAppConfig(app)).toThrow("exit 1")
        expect(printed).toContain("Config file is not valid JSON")
    })
})
