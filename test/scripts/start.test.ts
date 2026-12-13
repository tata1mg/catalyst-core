import { EventEmitter } from "node:events"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { PassThrough } from "node:stream"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

// start.js runs on import; the preflight is stubbed and spawn is recorded so
// the test can check how the dev server is started.
vi.mock("../../src/scripts/preflight.js", () => ({ runStaticPreflightOrExit: () => {} }))

// What the app's Vite is, and what happens when it is not usable, is the toolchain
// module's business (test/vite/toolchain.test.ts). Here only the order matters.
const events = vi.hoisted(() => [] as string[])
vi.mock("../../src/vite/toolchain.js", () => ({
    resolveViteToolchainOrExit: () => {
        events.push("vite check")
        return { major: 6, version: "6.4.5" }
    },
}))

const spawned: { args: string[]; options: { env: Record<string, string> } }[] = []
vi.mock("child_process", async (importOriginal) => {
    const actual = await importOriginal<typeof import("child_process")>()
    const spawn = (_cmd: string, args: string[], options: (typeof spawned)[number]["options"]) => {
        events.push("spawn")
        spawned.push({ args, options })
        return Object.assign(new EventEmitter(), {
            stdout: new PassThrough(),
            stderr: new PassThrough(),
            kill: () => true,
        })
    }
    return { ...actual, default: { ...actual, spawn }, spawn }
})

let appDir: string
const originalPwd = process.env.PWD

// start.js runs on import, so each test loads a fresh copy.
async function startWith(args: string[]) {
    const argv = process.argv
    process.argv = [argv[0], "start.js", ...args]
    try {
        vi.resetModules()
        await import("../../src/scripts/start.js")
        await vi.waitFor(() => expect(spawned).toHaveLength(1))
    } finally {
        process.argv = argv
    }
    return spawned[0]
}

beforeEach(() => {
    appDir = mkdtempSync(path.join(tmpdir(), "catalyst-start-"))
    mkdirSync(path.join(appDir, "config"))
    writeFileSync(path.join(appDir, "config", "config.json"), JSON.stringify({}))
    writeFileSync(path.join(appDir, "package.json"), JSON.stringify({ name: "fixture-app" }))
    process.env.PWD = appDir
    // A CATALYST_VITE in the caller's shell must not reach the assertions below.
    vi.stubEnv("CATALYST_VITE", undefined)
    spawned.length = 0
    events.length = 0
})

afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    process.env.PWD = originalPwd
    for (const signal of ["SIGTERM", "SIGHUP"] as const) process.removeAllListeners(signal)
    rmSync(appDir, { recursive: true, force: true })
})

it("registers the module loader before preServerInit imports server/index.js", async () => {
    const { args } = await startWith([])

    const loader = args.findIndex((arg) => arg.startsWith("data:text/javascript,"))
    const preInit = args.findIndex((arg) => arg.endsWith("preServerInit.js"))
    expect(loader).toBeGreaterThan(-1)
    expect(preInit).toBeGreaterThan(loader)
})

// A fresh install without a declared vite, or an unsupported one, must stop the
// command before it starts anything.
it("checks the app's Vite once, before it starts the dev server", async () => {
    await startWith([])

    expect(events).toEqual(["vite check", "spawn"])
})

it("hands the dev server the environment it had before Vite 8 support", async () => {
    const { options } = await startWith([])

    // The server and its Vite configs read the major from the Vite they resolve: nothing is passed down.
    expect(options.env).not.toHaveProperty("CATALYST_VITE")
    expect(JSON.parse(options.env.filterKeys)).toEqual([
        "CATALYST_WRAPPED",
        "src_path",
        "NODE_ENV",
        "APPLICATION",
    ])
})
