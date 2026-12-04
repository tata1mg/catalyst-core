import { spawn, type ChildProcess } from "child_process"
import { mkdtempSync, realpathSync, rmSync } from "fs"
import { createRequire } from "module"
import { tmpdir } from "os"
import path from "path"
import { afterEach, beforeEach, expect, it } from "vitest"

import { watch } from "../../src/doctor/watch.js"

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

function startWatch(json = true) {
    const out = { stdout: "", stderr: "" }
    const watcher = watch(app, {
        json,
        stdout: { write: (text: string) => (out.stdout += text) },
        stderr: { write: (text: string) => (out.stderr += text) },
    })
    watchers.push(watcher)
    return {
        out,
        findings: () =>
            out.stdout
                .split("\n")
                .filter(Boolean)
                .map((line) => JSON.parse(line)),
    }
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
