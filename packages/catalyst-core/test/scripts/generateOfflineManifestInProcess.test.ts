import { EventEmitter } from "node:events"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { createServer, type ViteDevServer } from "vite"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { isVite8 } from "../../src/vite/toolchain.js"

vi.mock("vite", () => ({ createServer: vi.fn() }))
vi.mock("../../src/vite/toolchain.js", () => ({ isVite8: vi.fn() }))

const entry = fileURLToPath(new URL("../../src/scripts/generateOfflineManifest.js", import.meta.url))
const routes = [{ pattern: "/about", regex: "^/about(?:/.*)?$" }]
const restoreProcess: Array<() => void> = []
let appRoot: string

function mockServer() {
    const server = {
        ssrLoadModule: vi.fn(async () => ({ getRoutes: () => [{ path: "/about", offline: true }] })),
        ssrFixStacktrace: vi.fn(),
        close: vi.fn().mockResolvedValue(undefined),
    }
    vi.mocked(createServer).mockResolvedValue(server as unknown as ViteDevServer)
    return server
}

function stubProcess(key: "argv" | "send" | "connected" | "disconnect", value: unknown) {
    const original = Object.getOwnPropertyDescriptor(process, key)
    Object.defineProperty(process, key, { configurable: true, writable: true, value })
    restoreProcess.push(() => {
        if (original) Object.defineProperty(process, key, original)
        else Reflect.deleteProperty(process, key)
    })
}

function mockIpc(sendError: Error | null = null) {
    // Do not emit disconnect on the Vitest worker's own process channel.
    const channel = new EventEmitter()
    const once = process.once.bind(process)
    const off = process.off.bind(process)
    vi.spyOn(process, "once").mockImplementation((event, listener) => {
        if (event !== "disconnect") return once(event, listener)
        channel.once(event, listener)
        return process
    })
    vi.spyOn(process, "off").mockImplementation((event, listener) => {
        if (event !== "disconnect") return off(event, listener)
        channel.off(event, listener)
        return process
    })
    const send = vi.fn((_message: unknown, callback: (error: Error | null) => void) => {
        callback(sendError)
        return !sendError
    })
    const disconnect = vi.fn(() => {
        channel.emit("disconnect")
    })
    stubProcess("connected", true)
    stubProcess("send", send)
    stubProcess("disconnect", disconnect)
    return { send, disconnect }
}

// Reevaluate the real entry guard without forking out of the coverage worker.
async function runEntry() {
    stubProcess("argv", [process.execPath, entry])
    vi.resetModules()
    await import("../../src/scripts/generateOfflineManifest.js")
}

beforeEach(() => {
    appRoot = mkdtempSync(path.join(tmpdir(), "catalyst-manifest-in-process-"))
    mkdirSync(path.join(appRoot, "config"))
    writeFileSync(path.join(appRoot, "config/config.json"), '{"BUILD_OUTPUT_PATH":"from-config"}')
    vi.stubEnv("src_path", appRoot)
    vi.stubEnv("BUILD_OUTPUT_PATH", undefined)
    vi.stubEnv("CATALYST_NO_HMR", undefined)
    vi.mocked(isVite8).mockReturnValue(true)
})

afterEach(() => {
    vi.restoreAllMocks()
    vi.resetAllMocks()
    for (const restore of restoreProcess.splice(0).reverse()) restore()
    vi.unstubAllEnvs()
    rmSync(appRoot, { recursive: true, force: true })
})

it("makes a nested offline index exact and keeps child paths relative through a pathless layout", async () => {
    const { collectOfflineRoutes } = await import("../../src/scripts/generateOfflineManifest.js")
    expect(
        collectOfflineRoutes([
            {
                path: "/account",
                children: [
                    { index: true, offline: true },
                    { children: [{ path: "details", offline: true }] },
                ],
            },
        ])
    ).toEqual([
        { pattern: "/account", regex: "^/account$" },
        { pattern: "/account/details", regex: "^/account/details(?:/.*)?$" },
    ])
})

it.each(["succeeds", "throws"])(
    "preserves the route error and cleans up when stack remapping %s",
    async (remap) => {
        vi.stubEnv("CATALYST_NO_HMR", "false")
        const { generateOfflineManifest } = await import("../../src/scripts/generateOfflineManifest.js")
        const failure = new Error("could not evaluate routes")
        const server = mockServer()
        server.ssrLoadModule.mockRejectedValue(failure)
        if (remap === "throws") {
            server.ssrFixStacktrace.mockImplementation(() => {
                throw new Error("invalid source map")
            })
        }

        await expect(generateOfflineManifest()).rejects.toBe(failure)
        expect(server.ssrFixStacktrace).toHaveBeenCalledExactlyOnceWith(failure)
        expect(server.ssrFixStacktrace).toHaveBeenCalledBefore(server.close)
        expect(server.close).toHaveBeenCalledTimes(1)
        expect(process.env.CATALYST_NO_HMR).toBe("false")
    }
)

it("leaves the route error's stack as Vite 6 printed it before", async () => {
    vi.mocked(isVite8).mockReturnValue(false)
    const { generateOfflineManifest } = await import("../../src/scripts/generateOfflineManifest.js")
    const failure = new Error("could not evaluate routes")
    const stack = failure.stack
    const server = mockServer()
    server.ssrLoadModule.mockRejectedValue(failure)

    await expect(generateOfflineManifest()).rejects.toBe(failure)
    expect(server.ssrFixStacktrace).not.toHaveBeenCalled()
    expect(failure.stack).toBe(stack)
    expect(server.close).toHaveBeenCalledTimes(1)
})

it("publishes the manifest and worker itself on Vite 8 without IPC", async () => {
    const exit = vi.spyOn(process, "exit").mockReturnValue(undefined as never)
    stubProcess("send", undefined)
    mockServer()

    await runEntry()

    const buildDir = path.join(appRoot, "from-config")
    await vi.waitFor(() => expect(existsSync(path.join(buildDir, "catalyst-sw.js"))).toBe(true))
    const manifest = JSON.parse(readFileSync(path.join(buildDir, "catalyst-offline-manifest.json"), "utf8"))
    expect(manifest).toMatchObject({ schemaVersion: 1, routes })
    expect(exit).not.toHaveBeenCalled()
})

it("hands publishing to the Vite 8 parent and exits successfully even when disconnect emits", async () => {
    vi.stubEnv("BUILD_OUTPUT_PATH", "from-env")
    const exit = vi.spyOn(process, "exit").mockReturnValue(undefined as never)
    const { send, disconnect } = mockIpc()
    mockServer()

    await runEntry()
    await vi.waitFor(() => expect(exit).toHaveBeenCalled())

    const buildDir = path.join(appRoot, "from-env")
    expect(send).toHaveBeenCalledExactlyOnceWith(
        { type: "offline-manifest", routes, buildDir },
        expect.any(Function)
    )
    expect(send).toHaveBeenCalledBefore(disconnect)
    expect(disconnect).toHaveBeenCalledExactlyOnceWith()
    expect(exit.mock.calls).toEqual([[0]])
    expect(existsSync(buildDir)).toBe(false)
    expect(existsSync(path.join(appRoot, "from-config"))).toBe(false)
})

it("reports a rejected IPC send and exits 1 without publishing files", async () => {
    const failure = new Error("channel closed before sending manifest")
    const exit = vi.spyOn(process, "exit").mockReturnValue(undefined as never)
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    const { disconnect } = mockIpc(failure)
    mockServer()

    await runEntry()
    await vi.waitFor(() => expect(exit).toHaveBeenCalled())

    expect(log).toHaveBeenCalledExactlyOnceWith("Failed to generate Catalyst offline manifest:", failure)
    expect(exit.mock.calls).toEqual([[1]])
    expect(disconnect).not.toHaveBeenCalled()
    expect(existsSync(path.join(appRoot, "from-config"))).toBe(false)
})
