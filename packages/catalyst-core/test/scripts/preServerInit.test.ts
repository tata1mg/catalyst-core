import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs"
import { tmpdir } from "os"
import path from "path"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

// preServerInit.js runs on import. Env loading is stubbed, and process.exit
// throws so a failed startup check stops the module where it would stop.
const loadEnvState = vi.hoisted(() => ({
    impl: async () => {},
}))
vi.mock("../../src/scripts/loadEnvironmentVariables.js", () => ({
    default: () => loadEnvState.impl(),
}))

class Exit extends Error {}

let appDir = ""
let stderr: string
const originalSrcPath = process.env.src_path

// A minimal app: react-router satisfies the startup check when provided, and
// server/index.js is whatever the test writes.
function makeApp(serverIndex?: string, reactRouterVersion: string | null = "7.18.2") {
    appDir = mkdtempSync(path.join(tmpdir(), "catalyst-preinit-"))
    writeFileSync(path.join(appDir, "package.json"), JSON.stringify({ name: "fixture-app" }))
    if (reactRouterVersion !== null) {
        mkdirSync(path.join(appDir, "node_modules", "react-router"), { recursive: true })
        writeFileSync(
            path.join(appDir, "node_modules", "react-router", "package.json"),
            JSON.stringify({ name: "react-router", version: reactRouterVersion })
        )
    }
    if (serverIndex !== undefined) {
        mkdirSync(path.join(appDir, "server"))
        writeFileSync(path.join(appDir, "server", "index.js"), serverIndex)
    }
    process.env.src_path = appDir
}

async function runPreInit() {
    vi.resetModules()
    try {
        await import("../../src/scripts/preServerInit.js")
        return "ran"
    } catch (error) {
        if (error instanceof Exit) return "exited"
        throw error
    }
}

beforeEach(() => {
    appDir = ""
    stderr = ""
    loadEnvState.impl = async () => {}
    vi.spyOn(process, "exit").mockImplementation((() => {
        throw new Exit()
    }) as never)
    vi.spyOn(process.stderr, "write").mockImplementation(((chunk: string) => {
        stderr += String(chunk)
        return true
    }) as never)
})

afterEach(() => {
    vi.restoreAllMocks()
    if (originalSrcPath === undefined) delete process.env.src_path
    else process.env.src_path = originalSrcPath
    delete (globalThis as any).__preInitCalls
    if (appDir) rmSync(appDir, { recursive: true, force: true })
})

it("stops startup and says why when server/index.js exists but fails to import", async () => {
    makeApp('import "$missing/thing.js"\nexport const preServerInit = () => {}\n')

    expect(await runPreInit()).toBe("exited")
    expect(process.exit).toHaveBeenCalledWith(1)
    expect(stderr).toMatch(/server\/index\.js could not be imported, so preServerInit cannot run/)
})

it("starts without preServerInit when the app has no server/index.js", async () => {
    makeApp()

    expect(await runPreInit()).toBe("ran")
    expect(stderr).not.toMatch(/could not be imported/)
})

it("runs preServerInit from a server/index.js that imports cleanly", async () => {
    makeApp(
        "export const preServerInit = () => { globalThis.__preInitCalls = (globalThis.__preInitCalls || 0) + 1 }\n"
    )

    expect(await runPreInit()).toBe("ran")
    expect((globalThis as any).__preInitCalls).toBe(1)
})

it("stops startup when process.env.src_path is unset", async () => {
    delete process.env.src_path

    expect(await runPreInit()).toBe("exited")
    expect(process.exit).toHaveBeenCalledWith(1)
    expect(stderr).toMatch(/process\.env\.src_path is not set/)
})

it("stops startup when react-router is not installed in the app", async () => {
    makeApp(undefined, null)

    expect(await runPreInit()).toBe("exited")
    expect(process.exit).toHaveBeenCalledWith(1)
    expect(stderr).toMatch(/needs react-router \^7\.18\.2, and it is not installed/)
})

it("stops startup when the installed react-router version is older than required", async () => {
    makeApp(undefined, "7.18.1")

    expect(await runPreInit()).toBe("exited")
    expect(process.exit).toHaveBeenCalledWith(1)
    expect(stderr).toMatch(/but the app has 7\.18\.1/)
})

it("warns when hooks are placed inside export default instead of named exports", async () => {
    makeApp("export default { preServerInit() {} }\n")
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})

    expect(await runPreInit()).toBe("ran")
    expect(warnSpy).toHaveBeenCalledWith(
        expect.stringMatching(/server\/index\.js has preServerInit inside `export default`, which Catalyst ignores/)
    )
})

it("exits with status 1 when loadEnvironmentVariables rejects", async () => {
    makeApp()
    loadEnvState.impl = async () => {
        throw new Error("env failed")
    }

    expect(await runPreInit()).toBe("exited")
    expect(process.exit).toHaveBeenCalledWith(1)
})
