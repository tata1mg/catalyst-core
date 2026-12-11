import { EventEmitter } from "node:events"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { PassThrough } from "node:stream"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

// start.js runs on import; the preflight is stubbed and spawn is recorded so
// the test can check how the dev server is started.
vi.mock("../../src/scripts/preflight.js", () => ({ runStaticPreflightOrExit: () => {} }))

const spawned: { args: string[]; options: { env: Record<string, string> } }[] = []
vi.mock("child_process", async (importOriginal) => {
    const actual = await importOriginal<typeof import("child_process")>()
    const spawn = (_cmd: string, args: string[], options: (typeof spawned)[number]["options"]) => {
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
    spawned.length = 0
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

it("starts the dev server on Vite 6 by default and keeps config.json from changing that", async () => {
    const { options } = await startWith([])

    expect(options.env.CATALYST_VITE).toBeUndefined()
    expect(JSON.parse(options.env.filterKeys)).toContain("CATALYST_VITE")
})

it("starts the dev server on Vite 8 only under --vite8", async () => {
    const { options } = await startWith(["--vite8"])

    expect(options.env.CATALYST_VITE).toBe("8")
    expect(JSON.parse(options.env.filterKeys)).toContain("CATALYST_VITE")
})

it("starts the dev server on Vite 6 when only a CATALYST_VITE the shell exported asks for Vite 8", async () => {
    vi.stubEnv("CATALYST_VITE", "8")

    const { options } = await startWith([])

    expect(options.env.CATALYST_VITE).toBeUndefined()
})

it("starts the dev server on Vite 6 when only a CATALYST_VITE=8 argument asks for Vite 8", async () => {
    const { options } = await startWith(["CATALYST_VITE=8"])

    expect(options.env.CATALYST_VITE).toBeUndefined()
})
