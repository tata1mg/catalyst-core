import { spawn, type ChildProcess } from "child_process"
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "fs"
import { createRequire } from "module"
import { tmpdir } from "os"
import path from "path"
import { afterEach, beforeEach, expect, it } from "vitest"

import { createChannel } from "../../src/cli/diagnosticsChannel.js"
import { renderFinding, watch } from "../../src/doctor/watch.js"
import { createError, ERROR_CODES } from "../../src/errors/index.js"

const load = createRequire(import.meta.url)
const channelModule = load.resolve("../../src/cli/diagnosticsChannel.js")
const { ANSI } = load("../../src/cli/theme.js")

let app: string
let servers: ChildProcess[]
let watchers: { stop: () => void }[]

beforeEach(() => {
    app = realpathSync(mkdtempSync(path.join(tmpdir(), "catalyst-watch-")))
    servers = []
    watchers = []
})

afterEach(async () => {
    for (const watcher of watchers) watcher.stop()
    // SIGTERM, so each server removes its socket folder from the temp dir.
    for (const server of servers) {
        if (server.exitCode !== null || server.signalCode !== null) continue
        const exit = new Promise((resolve) => server.once("exit", resolve))
        server.kill("SIGTERM")
        await exit
    }
    rmSync(app, { recursive: true, force: true })
})

// A server process with the channel open. Each line on its stdin is reported
// as a render error thrown at src/pages/Boom.jsx:12:5.
const SERVER = `
    const channel = require(process.env.MODULE).install(process.env.APP_ROOT)
    channel.ready.then(() => console.log("ready"))
    require("readline").createInterface({ input: process.stdin }).on("line", (message) => {
        const cause = new Error(message)
        cause.stack = "Error: " + message + "\\n    at Boom (" + process.env.APP_ROOT + "/src/pages/Boom.jsx:12:5)"
        channel.emit(
            { code: "RUNTIME-WEB-001", category: "RUNTIME-WEB", message: "Rendering failed on the server", cause },
            { scope: "GET /boom · render" }
        )
    })
`

async function startServer() {
    const server = spawn(process.execPath, ["-e", SERVER], {
        env: {
            ...process.env,
            APP_ROOT: app,
            MODULE: channelModule,
            NODE_ENV: "development",
            CATALYST_DIAGNOSTICS: "",
        },
        stdio: ["pipe", "pipe", "inherit"],
    })
    servers.push(server)
    await new Promise((resolve) => server.stdout!.once("data", resolve))
    return server
}

const throwIn = (server: ChildProcess, message: string) => server.stdin!.write(`${message}\n`)

function startWatch(json = true, command: string[] | null = null) {
    const out = { stdout: "", stderr: "" }
    const watcher = watch(app, {
        json,
        command,
        stdout: { write: (text: string) => (out.stdout += text) },
        stderr: { write: (text: string) => (out.stderr += text) },
    })
    watchers.push(watcher)
    return {
        out,
        exited: watcher.exited,
        findings: () =>
            out.stdout
                .split("\n")
                .filter(Boolean)
                .map((line) => JSON.parse(line)),
    }
}

/** Advertise a server with pid `pid` whose socket is at `address`. */
function writeRecord(pid: number, address: string) {
    const file = path.join(app, ".catalyst", "servers", `${pid}.json`)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify({ protocol: 1, pid, mode: "development", address, port: null }))
    return file
}

const until = async (check: () => boolean, ms = 5000) => {
    const end = Date.now() + ms
    while (!check()) {
        if (Date.now() > end) throw new Error("timed out")
        await new Promise((resolve) => setTimeout(resolve, 10))
    }
}

it("follows a restart to the new pid", async () => {
    const first = await startServer()
    const watcher = startWatch()
    await until(() => watcher.out.stderr.includes(`pid ${first.pid}`))
    throwIn(first, "before restart")
    await until(() => watcher.findings().length === 1)

    first.kill("SIGKILL")
    const second = await startServer()
    await until(() => watcher.out.stderr.includes(`pid ${second.pid}`))
    throwIn(second, "after restart")
    await until(() => watcher.findings().length === 2)

    expect(watcher.findings().map((f) => [f.pid, f.cause.message])).toEqual([
        [first.pid, "before restart"],
        [second.pid, "after restart"],
    ])
    expect(watcher.out.stderr).toContain(`Server ${first.pid} stopped`)
})

it("gives two watchers the same stream", async () => {
    const server = await startServer()
    const one = startWatch()
    const two = startWatch()
    await until(() => one.out.stderr.includes("Attached") && two.out.stderr.includes("Attached"))
    for (const message of ["a", "b", "c"]) throwIn(server, message)
    await until(() => one.findings().length === 3 && two.findings().length === 3)

    expect(two.out.stdout).toBe(one.out.stdout)
    expect(one.findings().map((f) => f.seq)).toEqual([1, 2, 3])
})

it("shows errors from before it attached", async () => {
    const server = await startServer()
    throwIn(server, "earlier")
    await new Promise((resolve) => setTimeout(resolve, 100))
    const watcher = startWatch()
    await until(() => watcher.findings().length === 1)
    expect(watcher.findings()[0]).toMatchObject({ code: "RUNTIME-WEB-001", cause: { message: "earlier" } })
})

it("prints a runtime error the way the server's terminal does, and shortens a repeat", async () => {
    const server = await startServer()
    const watcher = startWatch(false)
    await until(() => watcher.out.stderr.includes("Attached"))
    throwIn(server, "render boom")
    throwIn(server, "render boom")
    await until(() => watcher.out.stdout.includes("Same error again"))

    const text = watcher.out.stdout.replace(ANSI, "")
    expect(text).toContain("error RUNTIME-WEB-001  GET /boom · render")
    expect(text).toContain("render boom")
    expect(text).toContain("at src/pages/Boom.jsx:12:5")
    expect(text).toMatch(/Same error again {2}GET \/boom · render\n$/)
})

it("says nothing about the server when the watch itself stops", async () => {
    await startServer()
    const watcher = startWatch()
    await until(() => watcher.out.stderr.includes("Attached"))
    watchers.pop()!.stop()
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(watcher.out.stderr).not.toContain("stopped")
})

it("prints an error that is not a runtime error as the registry error, with its fix", () => {
    const text = renderFinding(
        {
            kind: "event",
            id: "x",
            seq: 1,
            ts: "",
            pid: 1,
            code: ERROR_CODES.PROCESS_USER_HOOK_FAILED,
            category: "PROCESS",
            severity: "error",
            message: "A server hook failed",
            details: "preServerInit is not a function",
            remediation: "Export preServerInit as a function.",
            docUrl: null,
            scope: "server",
            cause: null,
        } as any,
        app
    ).replace(ANSI, "")
    expect(text).toContain(`error ${ERROR_CODES.PROCESS_USER_HOOK_FAILED}  server`)
    expect(text).toContain("A server hook failed")
    expect(text).toContain("preServerInit is not a function")
    expect(text).toContain("Export preServerInit as a function.")
})

it("clears the record of a server that is gone, without calling it unreachable", async () => {
    const stale = writeRecord(999996, path.join(app, "catalyst-gone01", "s"))
    const watcher = startWatch()
    await until(() => !existsSync(stale))
    expect(watcher.out.stderr).not.toContain("Could not reach")
})

it("reports a server it cannot reach once, and leaves it alone", async () => {
    const notAFolder = path.join(app, "catalyst-abc123")
    writeFileSync(notAFolder, "")
    writeRecord(999998, path.join(notAFolder, "s"))
    const watcher = startWatch()
    await until(() => watcher.out.stderr.includes("Could not reach the server with pid 999998"))
    // Several polls later it has not tried again.
    await new Promise((resolve) => setTimeout(resolve, 600))
    expect(watcher.out.stderr.split("Could not reach").length - 1).toBe(1)
})

it("says how many errors it missed when it reads too slowly", async () => {
    const channel = createChannel({ appRoot: app, mode: "development" })
    try {
        await channel.ready
        const watcher = startWatch()
        await until(() => watcher.out.stderr.includes("Attached"))
        // ~4 KiB per finding, emitted in one go: past the 1 MiB a client may have queued.
        const big = "x".repeat(4000)
        for (let i = 0; i < 400; i++) {
            channel.emit(
                createError(ERROR_CODES.RUNTIME_WEB_RENDER_FAILED, { cause: new Error(`${i} ${big}`) })
            )
        }
        await until(() => watcher.findings().at(-1)?.seq === 400)
        const dropped = Number(/(\d+) errors were dropped/.exec(watcher.out.stderr)?.[1])
        expect(dropped).toBeGreaterThan(0)
        expect(watcher.findings().length + dropped).toBe(400)
    } finally {
        channel.close()
    }
})

it("launches the command, leaves servers already running alone, and exits with the command's code", async () => {
    // Attaching would find no socket and remove this record.
    const running = writeRecord(999997, path.join(app, "catalyst-gone00", "s"))
    const watcher = startWatch(true, ["no-such-command"])
    expect(await watcher.exited).toBe(1)
    expect(existsSync(running)).toBe(true)
})
