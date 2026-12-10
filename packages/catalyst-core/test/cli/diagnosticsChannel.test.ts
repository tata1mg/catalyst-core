import { spawn, spawnSync, type ChildProcess } from "child_process"
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    realpathSync,
    rmSync,
    writeFileSync,
} from "fs"
import { createRequire } from "module"
import { tmpdir } from "os"
import path from "path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { createChannel, connect, install, readServers } from "../../src/cli/diagnosticsChannel.js"
import { createError, ERROR_CODES } from "../../src/errors/index.js"

// The server processes these tests spawn require the module by path.
const modulePath = createRequire(import.meta.url).resolve("../../src/cli/diagnosticsChannel.js")

let app: string
let channels: any[]
let children: ChildProcess[]

beforeEach(() => {
    app = realpathSync(mkdtempSync(path.join(tmpdir(), "catalyst-channel-")))
    channels = []
    children = []
})

afterEach(async () => {
    for (const channel of channels) channel.close()
    // SIGTERM, so a server a failed test left running removes its socket folder too.
    for (const child of children) {
        if (child.exitCode !== null || child.signalCode !== null) continue
        const exit = new Promise((resolve) => child.once("exit", resolve))
        child.kill("SIGTERM")
        await exit
    }
    rmSync(app, { recursive: true, force: true })
})

async function open(mode = "development") {
    const channel = createChannel({ appRoot: app, mode })
    channels.push(channel)
    await channel.ready
    return channel
}

/** A client that records every event it is sent. */
async function client() {
    const events: any[] = []
    const [record] = readServers(app)
    const session = await connect(record, { onEvent: (event: any) => events.push(event) })
    return { session, events }
}

function renderFailure(message = "boom", file = "src/pages/Boom.jsx") {
    const cause = new Error(message)
    cause.stack = `Error: ${message}\n    at Boom (${path.join(app, file)}:12:5)\n    at renderToString (${path.join(app, "node_modules/react-dom/server.js")}:1:1)`
    return createError(ERROR_CODES.RUNTIME_WEB_RENDER_FAILED, { cause })
}

const until = async (check: () => boolean, ms = 3000) => {
    const end = Date.now() + ms
    while (!check()) {
        if (Date.now() > end) throw new Error("timed out")
        await new Promise((resolve) => setTimeout(resolve, 5))
    }
}

describe("emit and receive", () => {
    it("delivers a coded error to a subscriber as an event finding, located in the app's source", async () => {
        const channel = await open()
        const { session, events } = await client()
        await session.request("subscribe")

        channel.emit(renderFailure(), { scope: "GET /boom · render" })
        await until(() => events.length === 1)

        const { event, finding } = events[0]
        expect(event).toBe("finding")
        expect(finding).toMatchObject({
            kind: "event",
            seq: 1,
            pid: process.pid,
            code: "RUNTIME-WEB-001",
            category: "RUNTIME-WEB",
            severity: "error",
            message: "Rendering failed on the server",
            scope: "GET /boom · render",
            cause: {
                name: "Error",
                message: "boom",
                at: { file: "src/pages/Boom.jsx", line: 12, column: 5 },
            },
        })
        expect(finding.docUrl).toMatch(/RUNTIME-WEB-001\.md$/)
        expect(Number.isNaN(Date.parse(finding.ts))).toBe(false)
        session.close()
    })

    it("gives the same error the same id, and a different error a different one", async () => {
        const channel = await open()
        const first = channel.emit(renderFailure("boom"))
        const again = channel.emit(renderFailure("boom"))
        const other = channel.emit(renderFailure("bang", "src/pages/Other.jsx"))
        expect(again.id).toBe(first.id)
        expect(other.id).not.toBe(first.id)
        expect([first.seq, again.seq, other.seq]).toEqual([1, 2, 3])
    })

    it("drops what it cannot read as an error instead of throwing into the server", async () => {
        const channel = await open()
        expect(channel.emit(null)).toBeNull()
        expect(channel.emit(renderFailure()).seq).toBe(1)
    })

    it("sends every subscriber the same stream", async () => {
        const channel = await open()
        const one = await client()
        const two = await client()
        await one.session.request("subscribe")
        await two.session.request("subscribe")
        for (const message of ["a", "b", "c"]) channel.emit(renderFailure(message))
        await until(() => one.events.length === 3 && two.events.length === 3)
        expect(two.events).toEqual(one.events)
        one.session.close()
        two.session.close()
    })
})

describe("replay", () => {
    it("returns only the findings after `since`, then streams new ones", async () => {
        const channel = await open()
        for (const message of ["1", "2", "3", "4", "5"]) channel.emit(renderFailure(message))
        const { session, events } = await client()

        const { findings } = await session.request("findings", { since: 2 })
        expect(findings.map((f: any) => f.cause.message)).toEqual(["3", "4", "5"])

        const { replay, seq } = await session.request("subscribe", { since: 3 })
        expect(replay.map((f: any) => f.seq)).toEqual([4, 5])
        expect(seq).toBe(5)

        channel.emit(renderFailure("6"))
        await until(() => events.length === 1)
        expect(events[0].finding.seq).toBe(6)
        session.close()
    })
})

describe("requests", () => {
    it("answers info, findings and stats, and reports an unknown method or a malformed line", async () => {
        const channel = await open("production")
        const { session } = await client()

        expect(await session.request("info")).toMatchObject({
            protocol: 1,
            pid: process.pid,
            mode: "production",
            port: null,
            appRoot: app,
            seq: 0,
        })
        channel.serverListening(4321)
        expect((await session.request("info")).port).toBe(4321)

        channel.emit(renderFailure())
        expect(await session.request("stats")).toMatchObject({
            emitted: 1,
            retained: 1,
            subscribers: 0,
            buffered: 0,
        })

        await expect(session.request("restart")).rejects.toThrow('Unknown method "restart"')

        const reply = new Promise<string>((resolve) => session.socket.once("data", resolve))
        session.socket.write("not json\n")
        expect(JSON.parse(await reply)).toEqual({ id: null, error: { message: "Request is not valid JSON" } })
        session.close()
    })

    it("disconnects a client that sends 64 KiB without ending the line", async () => {
        await open()
        const closed = new Promise<boolean>((resolve) => {
            connect(readServers(app)[0], { onClose: () => resolve(true) }).then((session: any) =>
                session.socket.write("x".repeat(64 * 1024 + 1))
            )
        })
        expect(await closed).toBe(true)
    })

    it("fails a request still waiting when the server goes away", async () => {
        const channel = await open()
        const { session } = await client()
        const answer = session.request("info")
        channel.close()
        await expect(answer).rejects.toThrow("The server closed the connection")
    })
})

describe("the record", () => {
    it("advertises the socket, adds the port once the server listens, and leaves the app folder as it was on close", async () => {
        expect(readServers(app)).toEqual([])
        const channel = await open()
        const [record] = readServers(app)
        expect(record).toMatchObject({ protocol: 1, pid: process.pid, mode: "development", port: null })
        // Outside the app: macOS truncates socket paths over 104 bytes.
        expect(record.address.startsWith(app)).toBe(false)

        channel.serverListening(3005)
        expect(readServers(app)[0].port).toBe(3005)

        channel.close()
        expect(existsSync(record.address)).toBe(false)
        expect(existsSync(path.dirname(record.address))).toBe(false)
        expect(readdirSync(app)).toEqual([])

        // Another server may have made the folder again; a late listen does not advertise a closed channel.
        mkdirSync(path.dirname(record.file), { recursive: true })
        channel.serverListening(3006)
        expect(existsSync(record.file)).toBe(false)
    })

    it("closes quietly when the record cannot be written, and still takes findings", async () => {
        // The socket folder goes under TMPDIR; a private one shows whether it is removed.
        const sockets = mkdtempSync(path.join(tmpdir(), "catalyst-sockets-"))
        const saved = process.env.TMPDIR
        process.env.TMPDIR = sockets
        let channel: any
        try {
            channel = createChannel({ appRoot: app })
        } finally {
            if (saved === undefined) delete process.env.TMPDIR
            else process.env.TMPDIR = saved
        }
        channels.push(channel)
        const servers = path.join(app, ".catalyst", "servers")
        rmSync(servers, { recursive: true })
        writeFileSync(servers, "")

        expect(await channel.ready).toBeNull()
        expect(readServers(app)).toEqual([])
        expect(readdirSync(sockets)).toEqual([])
        expect(channel.emit(renderFailure()).seq).toBe(1)
        rmSync(sockets, { recursive: true, force: true })
    })

    it("keeps a record whose socket cannot be reached for a reason other than a gone server", async () => {
        const notAFolder = path.join(app, "catalyst-abc123")
        writeFileSync(notAFolder, "")
        const file = path.join(app, ".catalyst", "servers", "999998.json")
        mkdirSync(path.dirname(file), { recursive: true })
        writeFileSync(file, JSON.stringify({ protocol: 1, pid: 999998, address: path.join(notAFolder, "s") }))

        const [record] = readServers(app)
        await expect(connect(record)).rejects.toMatchObject({ code: "ENOTDIR" })
        expect(existsSync(file)).toBe(true)
    })
})

describe("a slow client", () => {
    it("never has more than 1 MiB queued, and is caught up from the ring with the gap marked", async () => {
        const channel = await open()
        const { session, events } = await client()
        await session.request("subscribe")
        session.socket.pause()

        // ~4 KiB per finding: 400 of them is well past the cap and the ring.
        const big = "x".repeat(4000)
        let peak = 0
        for (let i = 0; i < 400; i++) {
            channel.emit(renderFailure(`${i} ${big}`))
            if (i % 50 === 49) peak = Math.max(peak, (await statsOf()).buffered)
        }
        expect(peak).toBeGreaterThan(512 * 1024)
        expect(peak).toBeLessThanOrEqual(1024 * 1024 + 8 * 1024)

        session.socket.resume()
        await until(() => events.at(-1)?.finding?.seq === 400)
        const seqs = events.filter((e) => e.event === "finding").map((e) => e.finding.seq)
        expect(seqs).toEqual([...seqs].sort((a, b) => a - b))
        expect(new Set(seqs).size).toBe(seqs.length)
        const gap = events.find((e) => e.event === "gap")
        expect(gap).toBeDefined()
        // Every finding is either delivered or inside the gap.
        expect(seqs.length + (gap.to - gap.from + 1)).toBe(400)
        session.close()
    })

    it("falls behind again while catching up, and still gets every finding or a gap", async () => {
        const channel = await open()
        const { session, events } = await client()
        await session.request("subscribe")
        session.socket.pause()

        // ~12 KiB per finding: once the ring has moved past what the client got, it
        // holds more than the 1 MiB cap, so catching up hits the cap too.
        const details = "x".repeat(12000)
        for (let i = 0; i < 300; i++) {
            channel.emit(createError(ERROR_CODES.RUNTIME_WEB_RENDER_FAILED, { details: `${i} ${details}` }))
        }

        session.socket.resume()
        await until(() => events.at(-1)?.finding?.seq === 300)
        const seqs = events.filter((e) => e.event === "finding").map((e) => e.finding.seq)
        const gaps = events.filter((e) => e.event === "gap")
        expect(seqs).toEqual([...seqs].sort((a, b) => a - b))
        expect(new Set(seqs).size).toBe(seqs.length)
        expect(seqs.length + gaps.reduce((sum, gap) => sum + gap.to - gap.from + 1, 0)).toBe(300)
        session.close()
    })

    async function statsOf() {
        const { session } = await client()
        const stats = await session.request("stats")
        session.close()
        return stats
    }
})

describe("a server process", () => {
    // install() is per process and hooks exit and signals, so it runs in a child.
    function startServer(script: string, env: Record<string, string> = {}) {
        const child = spawn(process.execPath, ["-e", script], {
            env: { ...process.env, CATALYST_DIAGNOSTICS: "", APP_ROOT: app, MODULE: modulePath, ...env },
            stdio: ["ignore", "pipe", "pipe"],
        })
        children.push(child)
        return child
    }
    const SERVE = `
        const channel = require(process.env.MODULE).install(process.env.APP_ROOT)
        channel.ready.then((file) => console.log(file))
        setInterval(() => {}, 1000)
    `
    const firstLine = (child: any) =>
        new Promise<string>((resolve) =>
            child.stdout.once("data", (chunk: Buffer) => resolve(String(chunk).trim()))
        )
    const exited = (child: any) =>
        new Promise<{ code: number | null; signal: string | null }>((resolve) =>
            child.once("exit", (code: number | null, signal: string | null) => resolve({ code, signal }))
        )

    it("leaves a stale record after kill -9, which a client removes with its socket folder", async () => {
        const child = startServer(SERVE)
        const recordFile = await firstLine(child)
        expect(existsSync(recordFile)).toBe(true)
        child.kill("SIGKILL")
        await exited(child)

        const [record] = readServers(app)
        expect(record.pid).toBe(child.pid)
        expect(existsSync(record.address)).toBe(true)

        expect(await connect(record)).toBeNull()
        expect(existsSync(recordFile)).toBe(false)
        expect(existsSync(path.dirname(record.address))).toBe(false)
    })

    it("clears a record left by kill -9 when the next server starts", async () => {
        const killed = startServer(SERVE)
        const stale = await firstLine(killed)
        const staleAddress = readServers(app)[0].address
        killed.kill("SIGKILL")
        await exited(killed)

        const next = startServer(SERVE)
        await firstLine(next)
        await until(() => !existsSync(stale))
        expect(existsSync(path.dirname(staleAddress))).toBe(false)
        expect(readServers(app).map((record: any) => record.pid)).toEqual([next.pid])
        next.kill("SIGTERM")
        await exited(next)
    })

    it("never touches a file named by a record it did not write", async () => {
        const precious = path.join(app, "precious.txt")
        const lookalike = path.join(app, "catalyst-abcdef", "s")
        mkdirSync(path.dirname(lookalike))
        for (const file of [precious, lookalike]) writeFileSync(file, "keep")
        mkdirSync(path.join(app, ".catalyst", "servers"), { recursive: true })
        const forge = (pid: number, address: string) =>
            writeFileSync(
                path.join(app, ".catalyst", "servers", `${pid}.json`),
                JSON.stringify({ protocol: 1, pid, address })
            )
        forge(1, precious)
        forge(2, lookalike)

        expect(readServers(app).map((record: any) => record.pid)).toEqual([2])
        const server = startServer(SERVE)
        await firstLine(server)
        await new Promise((resolve) => setTimeout(resolve, 300))
        expect(readFileSync(precious, "utf8")).toBe("keep")
        expect(readFileSync(lookalike, "utf8")).toBe("keep")
    })

    it("stays open when the app handles a signal itself", async () => {
        const server = startServer(`${SERVE}; process.on("SIGHUP", () => console.log("reloaded"))`)
        await firstLine(server)
        const reloaded = firstLine(server)
        server.kill("SIGHUP")
        expect(await reloaded).toBe("reloaded")

        const session = await connect(readServers(app)[0])
        expect((await session.request("info")).pid).toBe(server.pid)
        session.close()
    })

    it("removes its record on SIGTERM and still dies by the signal", async () => {
        const child = startServer(SERVE)
        await firstLine(child)
        child.kill("SIGTERM")
        expect(await exited(child)).toEqual({ code: null, signal: "SIGTERM" })
        expect(readdirSync(app)).toEqual([])
    })

    it("installs one channel per process and clears a dead server's record once it listens", async () => {
        const signals: any[] = ["exit", "SIGTERM", "SIGHUP"]
        const before = new Map<string, Function[]>(
            signals.map((signal) => [signal, process.listeners(signal)])
        )
        const dead = path.join(app, ".catalyst", "servers", "999999.json")
        const deadSocketDir = path.join(tmpdir(), "catalyst-Xdead0")
        mkdirSync(path.dirname(dead), { recursive: true })
        writeFileSync(
            dead,
            JSON.stringify({ protocol: 1, pid: 999999, address: path.join(deadSocketDir, "s"), port: null })
        )
        try {
            expect(install(app, { CATALYST_DIAGNOSTICS: "0" })).toBeNull()
            const notAFolder = path.join(app, "file")
            writeFileSync(notAFolder, "")
            expect(install(notAFolder, {})).toBeNull()
            const channel = install(app, { NODE_ENV: "development" })
            channels.push(channel)
            expect(install(app)).toBe(channel)
            await channel.ready

            await until(() => !existsSync(dead))
            expect(readServers(app).map((record: any) => record.pid)).toEqual([process.pid])

            // Another handler owns SIGTERM here, so the channel stays open.
            const owner = () => {}
            process.on("SIGTERM", owner)
            process.emit("SIGTERM", "SIGTERM")
            process.removeListener("SIGTERM", owner)
            expect(readServers(app)).toHaveLength(1)

            // With no other handler, it removes the record and re-raises the signal.
            const kill = vi.spyOn(process, "kill").mockImplementation(() => true)
            const others = before.get("SIGHUP")!
            for (const listener of others) process.removeListener("SIGHUP", listener as any)
            try {
                process.emit("SIGHUP", "SIGHUP")
                expect(kill).toHaveBeenCalledWith(process.pid, "SIGHUP")
            } finally {
                for (const listener of others) process.on("SIGHUP", listener as any)
                kill.mockRestore()
            }
            expect(readServers(app)).toEqual([])
        } finally {
            delete (globalThis as any).__catalystDiagnostics
            for (const signal of signals)
                for (const listener of process.listeners(signal))
                    if (!before.get(signal)!.includes(listener)) process.removeListener(signal, listener)
        }
    })

    it("opens nothing under CATALYST_DIAGNOSTICS=0", () => {
        const result = spawnSync(
            process.execPath,
            [
                "-e",
                `console.log(require(process.env.MODULE).install(process.env.APP_ROOT), typeof globalThis.__catalystDiagnostics)`,
            ],
            {
                env: { ...process.env, APP_ROOT: app, MODULE: modulePath, CATALYST_DIAGNOSTICS: "0" },
                encoding: "utf8",
            }
        )
        expect(result.stdout).toBe("null undefined\n")
        expect(readdirSync(app)).toEqual([])
    })

    it("prints exactly the same output on, off, and when it cannot open", () => {
        // A subscriber is connected while the server emits, so delivery runs too.
        const script = `
            console.log("before")
            const { install, readServers, connect } = require(process.env.MODULE)
            const channel = install(process.env.APP_ROOT)
            ;(async () => {
                await channel?.ready
                const record = readServers(process.env.APP_ROOT)[0]
                const session = record && (await connect(record))
                await session?.request("subscribe")
                const cause = new Error("boom")
                globalThis.__catalystDiagnostics?.emit({ code: "RUNTIME-WEB-001", message: "Rendering failed", cause }, { scope: "GET /" })
                console.error("after emit")
                setTimeout(() => process.exit(0), 50)
            })()
        `
        const run = (env: Record<string, string>) => {
            const result = spawnSync(process.execPath, ["-e", script], {
                env: { ...process.env, APP_ROOT: app, MODULE: modulePath, CATALYST_DIAGNOSTICS: "", ...env },
                encoding: "utf8",
            })
            return { status: result.status, stdout: result.stdout, stderr: result.stderr }
        }
        const off = run({ CATALYST_DIAGNOSTICS: "0" })
        const on = run({})
        const notAFolder = path.join(app, "file")
        writeFileSync(notAFolder, "")
        const broken = run({ APP_ROOT: notAFolder })

        expect(off).toEqual({ status: 0, stdout: "before\n", stderr: "after emit\n" })
        expect(on).toEqual(off)
        expect(broken).toEqual(off)
    })
})
