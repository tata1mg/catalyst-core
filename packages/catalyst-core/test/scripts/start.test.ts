import { EventEmitter } from "node:events"
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { PassThrough } from "node:stream"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { stubPlatform } from "../onPlatform"

// start.js runs on import; the preflight is stubbed and spawn is recorded so
// the test can check how the dev server is started.
vi.mock("../../src/scripts/preflight.js", () => ({
    runStaticPreflightOrExit: () => {},
    reportSetupChecks: () => 0,
}))

// What the app's Vite is, and what happens when it is not usable, is the toolchain
// module's business (test/vite/toolchain.test.ts). Here only the order matters.
const events = vi.hoisted(() => [] as string[])
const toolchain = vi.hoisted(() => ({ major: 6 }))
vi.mock("../../src/vite/toolchain.js", () => ({
    resolveViteToolchainOrExit: () => {
        events.push("vite check")
        return { major: toolchain.major, version: `${toolchain.major}.0.0` }
    },
}))

const spawned: { args: string[]; options: { env: Record<string, string> }; child: EventEmitter }[] = []
vi.mock("child_process", async (importOriginal) => {
    const actual = await importOriginal<typeof import("child_process")>()
    const spawn = (_cmd: string, args: string[], options: (typeof spawned)[number]["options"]) => {
        events.push("spawn")
        const child = Object.assign(new EventEmitter(), {
            stdout: new PassThrough(),
            stderr: new PassThrough(),
            kill: () => true,
        })
        spawned.push({ args, options, child })
        return child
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
    // Real: macOS reaches tmpdir() through a symlink.
    appDir = realpathSync(mkdtempSync(path.join(tmpdir(), "catalyst-start-")))
    mkdirSync(path.join(appDir, "config"))
    writeFileSync(path.join(appDir, "config", "config.json"), JSON.stringify({}))
    writeFileSync(path.join(appDir, "package.json"), JSON.stringify({ name: "fixture-app" }))
    process.env.PWD = appDir
    // appRoot() reads PWD or the working directory, depending on the platform.
    vi.spyOn(process, "cwd").mockReturnValue(appDir)
    // A CATALYST_VITE in the caller's shell must not reach the assertions below.
    vi.stubEnv("CATALYST_VITE", undefined)
    spawned.length = 0
    events.length = 0
    toolchain.major = 6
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

// Issue #665: on Vite 8 one source file with a very long expression ends the dev server's
// process by a signal (SIGILL) while it starts, with nothing printed. Vite 8 says which
// signal; Vite 6 keeps the message it had.
it.each([
    [6, /The server exited unexpectedly \(code null\)/, /stopped by signal/],
    [8, /The server was stopped by signal SIGILL/, /code null/],
] as const)("reports a dev server that a signal ended, on Vite %i", async (major, expected, unexpected) => {
    toolchain.major = major
    const { child } = await startWith([])
    let stderr = ""
    vi.spyOn(process.stderr, "write").mockImplementation(((chunk: string) => {
        stderr += String(chunk)
        return true
    }) as never)
    vi.spyOn(process, "exit").mockImplementation(((code: number) => {
        throw new Error(`exit ${code}`)
    }) as never)

    expect(() => child.emit("close", null, "SIGILL")).toThrow("exit 1")

    // eslint-disable-next-line no-control-regex
    const text = stderr.replace(/\u001b\[[0-9;]*m/g, "")
    expect(text).toMatch(expected)
    expect(text).not.toMatch(unexpected)
})

// Issue #659: from a symlinked folder, Vite 8's server.fs.allow rejected the real
// paths Vite resolves to. Vite 6 keeps the path the command was run from.
it.each([
    ["linked", 6],
    ["real", 8],
] as const)(
    "hands the dev server the %s app path on Vite %i when run through a symlink",
    async (_, major) => {
        const link = `${appDir}-link`
        symlinkSync(appDir, link, "dir")
        process.env.PWD = link
        toolchain.major = major
        try {
            const { options } = await startWith([])

            expect(options.env.src_path).toBe(major === 8 ? appDir : link)
        } finally {
            rmSync(link)
        }
    }
)

it.each([6, 8])(
    "runs in the working directory on Windows, where PWD can be stale, on Vite %i",
    async (major) => {
        const restore = stubPlatform("win32")
        process.env.PWD = path.join(appDir, "another-project")
        toolchain.major = major
        try {
            const { options } = await startWith([])

            expect(options.env.src_path).toBe(appDir)
        } finally {
            restore()
        }
    }
)
