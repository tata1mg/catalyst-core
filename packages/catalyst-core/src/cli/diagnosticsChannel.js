"use strict"
/* global globalThis -- the lint env predates it */

/**
 * The runtime diagnostics channel: a running server publishes its coded
 * errors on a local socket, and `catalyst doctor --watch` (or any client)
 * reads them as findings.
 *
 * Wire format: newline-delimited JSON over a Unix socket (a named pipe on
 * Windows). The socket lives in its own mkdtemp folder, never in the app,
 * because macOS truncates socket paths over 104 bytes. The server advertises
 * it in `<app>/.catalyst/servers/<pid>.json`:
 *
 *   {"protocol":1,"pid":4242,"mode":"development","address":"/tmp/catalyst-ab12/s","port":3005,"startedAt":"..."}
 *
 * port is null until the HTTP server listens.
 *
 *   client  {"id":1,"method":"info"}
 *   server  {"id":1,"result":{...}}         or {"id":1,"error":{"message":"..."}}
 *
 * Methods: info, findings {since}, subscribe {since}, stats. After subscribe,
 * the server also sends {"event":"finding","finding":{...}} for each new
 * finding, and {"event":"gap","from":n,"to":m} when findings n..m were dropped
 * for a client that read too slowly. `seq` counts up from 1 per server.
 *
 * Nothing here writes to stdout or stderr, so the terminal reads the same with
 * the channel on or off, and nothing here may throw into the server.
 */

const crypto = require("crypto")
const fs = require("fs")
const net = require("net")
const os = require("os")
const path = require("path")

const { errorOrigin } = require("./diagnostic.js")

const PROTOCOL = 1
const RING_SIZE = 100
const CLIENT_BUFFER_CAP = 1 << 20
const MAX_REQUEST_BYTES = 64 * 1024
const MAX_MESSAGE_LENGTH = 4096
// macOS keeps 104 bytes of a socket path; leave room for the terminator.
const MAX_SOCKET_PATH = 103

const recordsDir = (appRoot) => path.join(appRoot, ".catalyst", "servers")

/** Best effort: a file or folder that is already gone is the goal. */
function quietly(action) {
    try {
        action()
    } catch {
        // Already removed, or never created.
    }
}

// What socketAddress() makes. A record is a file in the app folder, which a
// cloned repo could ship, so an address of any other shape is never used.
const OWN_ADDRESS =
    process.platform === "win32"
        ? /^\\\\\.\\pipe\\catalyst-\d+-[0-9a-f]{12}$/
        : /[/\\]catalyst-[A-Za-z0-9]{6}[/\\]s$/

/** Remove a server's advertisement, and its socket and socket folder. */
function removeServerFiles(record) {
    quietly(() => fs.unlinkSync(record.file))
    if (process.platform === "win32") return
    quietly(() => fs.lstatSync(record.address).isSocket() && fs.unlinkSync(record.address))
    quietly(() => fs.rmdirSync(path.dirname(record.address)))
}

function socketAddress(pid) {
    if (process.platform === "win32") {
        return `\\\\.\\pipe\\catalyst-${pid}-${crypto.randomBytes(6).toString("hex")}`
    }
    const base =
        Buffer.byteLength(path.join(os.tmpdir(), "catalyst-XXXXXX", "s")) > MAX_SOCKET_PATH
            ? "/tmp"
            : os.tmpdir()
    return path.join(fs.mkdtempSync(path.join(base, "catalyst-")), "s")
}

/**
 * @param {any} error - a CatalystError (code, category, message, cause, ...)
 * @param {{scope?: string}} context
 * @returns {Omit<import("../doctor/finding.js").EventFinding, "seq" | "ts" | "pid">}
 */
function toFinding(error, { scope }, appRoot) {
    const cause = error.cause
    let causeFields = null
    if (cause !== undefined) {
        const isObject = cause !== null && typeof cause === "object"
        const origin = isObject ? errorOrigin(cause, appRoot) : null
        causeFields = {
            name: isObject && typeof cause.name === "string" ? cause.name : null,
            message: String(isObject ? (cause.message ?? "") : cause).slice(0, MAX_MESSAGE_LENGTH),
            at: origin && {
                file: path.isAbsolute(origin.file) ? path.relative(appRoot, origin.file) : origin.file,
                line: origin.line,
                column: origin.column,
            },
        }
    }
    const where = causeFields?.at ? `${causeFields.at.file}:${causeFields.at.line}` : ""
    const fingerprint = crypto
        .createHash("sha1")
        .update(`${error.code}|${causeFields?.message ?? ""}|${where}`)
        .digest("hex")
        .slice(0, 10)
    return {
        kind: "event",
        id: `${error.code}:${fingerprint}`,
        code: error.code,
        category: error.category ?? null,
        severity: "error",
        message: error.message,
        details: error.details ?? null,
        remediation: error.suggestedAction ?? null,
        docUrl: error.docUrl ?? null,
        scope: scope ?? null,
        cause: causeFields,
    }
}

/**
 * Open a channel for one server process: a ring of recent findings, the
 * socket, and the record that advertises it. Throws only for a synchronous
 * setup failure (an unwritable app folder); a later socket failure closes the
 * channel quietly and leaves emit() working.
 *
 * @param {{appRoot: string, mode?: string}} options
 */
function createChannel({ appRoot, mode = null }) {
    const pid = process.pid
    const startedAt = new Date().toISOString()
    const ring = []
    let seq = 0
    let port = null
    const subscribers = new Set()
    const sockets = new Set()

    const dir = recordsDir(appRoot)
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    quietly(() => fs.writeFileSync(path.join(appRoot, ".catalyst", ".gitignore"), "*\n", { flag: "wx" }))
    const address = socketAddress(pid)
    const record = { file: path.join(dir, `${pid}.json`), address }
    let listening = false
    let closed = false

    function writeRecord() {
        if (!listening || closed) return
        const body = { protocol: PROTOCOL, pid, mode, address, port, startedAt }
        const temporary = `${record.file}.tmp`
        fs.writeFileSync(temporary, `${JSON.stringify(body)}\n`, { mode: 0o600 })
        fs.renameSync(temporary, record.file)
    }

    function removeFiles() {
        removeServerFiles(record)
        // Leave the app folder as it was: drop our folders once nothing is left in them.
        quietly(() => {
            fs.rmdirSync(dir)
            const catalystDir = path.dirname(dir)
            if (fs.readdirSync(catalystDir).join() === ".gitignore") {
                fs.unlinkSync(path.join(catalystDir, ".gitignore"))
                fs.rmdirSync(catalystDir)
            }
        })
    }

    const frame = (message) => `${JSON.stringify(message)}\n`
    const since = (after) => ring.filter((finding) => finding.seq > after)

    // A client that reads slowly gets at most CLIENT_BUFFER_CAP bytes queued.
    // Past that it is marked behind; once its socket drains it is caught up
    // from the ring, with a gap event for anything the ring no longer holds.
    function deliver(subscriber, finding) {
        if (subscriber.behind) return
        if (subscriber.socket.writableLength > CLIENT_BUFFER_CAP) {
            subscriber.behind = true
            return
        }
        subscriber.socket.write(frame({ event: "finding", finding }))
        subscriber.sent = finding.seq
    }

    function catchUp(subscriber) {
        subscriber.behind = false
        const oldest = ring[0]?.seq ?? seq + 1
        if (oldest > subscriber.sent + 1) {
            subscriber.socket.write(frame({ event: "gap", from: subscriber.sent + 1, to: oldest - 1 }))
            subscriber.sent = oldest - 1
        }
        for (const finding of since(subscriber.sent)) {
            deliver(subscriber, finding)
            if (subscriber.behind) return
        }
    }

    function respond(subscriber, request) {
        const params = request.params ?? {}
        const after = Number(params.since) || 0
        switch (request.method) {
            case "info":
                return {
                    protocol: PROTOCOL,
                    pid,
                    mode,
                    port,
                    appRoot,
                    startedAt,
                    seq,
                }
            case "findings":
                return { seq, findings: since(after) }
            case "subscribe":
                subscribers.add(subscriber)
                subscriber.sent = seq
                return { seq, replay: since(after) }
            case "stats": {
                let buffered = 0
                for (const { socket } of subscribers) buffered += socket.writableLength
                return {
                    emitted: seq,
                    retained: ring.length,
                    subscribers: subscribers.size,
                    buffered,
                    uptimeMs: Math.round(process.uptime() * 1000),
                }
            }
            default:
                throw new Error(`Unknown method "${request.method}"`)
        }
    }

    function handleLine(subscriber, line) {
        let request
        try {
            request = JSON.parse(line)
        } catch {
            subscriber.socket.write(frame({ id: null, error: { message: "Request is not valid JSON" } }))
            return
        }
        try {
            subscriber.socket.write(
                frame({ id: request?.id ?? null, result: respond(subscriber, request ?? {}) })
            )
        } catch (error) {
            subscriber.socket.write(frame({ id: request?.id ?? null, error: { message: error.message } }))
        }
    }

    const server = net.createServer((socket) => {
        // Neither the listener nor a connected client may keep the process alive.
        socket.unref()
        socket.setEncoding("utf8")
        sockets.add(socket)
        const subscriber = { socket, sent: 0, behind: false }
        let pending = ""
        socket.on("data", (chunk) => {
            pending += chunk
            let end
            while ((end = pending.indexOf("\n")) !== -1) {
                const line = pending.slice(0, end)
                pending = pending.slice(end + 1)
                if (line.trim()) handleLine(subscriber, line)
            }
            if (pending.length > MAX_REQUEST_BYTES) socket.destroy()
        })
        socket.on("drain", () => subscriber.behind && catchUp(subscriber))
        socket.on("error", () => {
            // "close" follows and drops the client.
        })
        socket.on("close", () => {
            subscribers.delete(subscriber)
            sockets.delete(socket)
        })
    })
    server.unref()

    function close() {
        if (closed) return
        closed = true
        quietly(() => server.close())
        for (const socket of sockets) socket.destroy()
        removeFiles()
    }

    const ready = new Promise((resolve) => {
        server.on("error", () => {
            close()
            resolve(null)
        })
        server.listen(address, () => {
            listening = true
            try {
                writeRecord()
                resolve(record.file)
            } catch {
                close()
                resolve(null)
            }
        })
    })

    return {
        /** Resolves to the record's path once clients can connect, or null if they never can. */
        ready,

        /**
         * Publish a registry error as an event finding. Never throws.
         * @param {any} error - a CatalystError
         * @param {{scope?: string}} [context]
         */
        emit(error, context = {}) {
            try {
                const finding = {
                    ...toFinding(error, context, appRoot),
                    seq: ++seq,
                    ts: new Date().toISOString(),
                    pid,
                }
                ring.push(finding)
                if (ring.length > RING_SIZE) ring.shift()
                for (const subscriber of subscribers) deliver(subscriber, finding)
                return finding
            } catch {
                return null
            }
        },

        /** The HTTP server is listening: advertise its port. */
        serverListening(httpPort) {
            port = httpPort ?? null
            quietly(writeRecord)
        },

        close,
    }
}

/**
 * Open the channel for this server process, once. On unless
 * CATALYST_DIAGNOSTICS=0 (`--no-diagnostics` sets it). Emit sites reach it
 * through globalThis because validator.ts and the SSR handler are bundled into
 * the app's build and cannot share this module instance. Never throws.
 *
 * @param {string} appRoot
 * @param {Record<string, string | undefined>} [env]
 */
function install(appRoot, env = process.env) {
    if (globalThis.__catalystDiagnostics) return globalThis.__catalystDiagnostics
    if (env.CATALYST_DIAGNOSTICS === "0") return null
    let channel
    try {
        channel = createChannel({ appRoot, mode: env.NODE_ENV ?? null })
    } catch {
        return null
    }
    globalThis.__catalystDiagnostics = channel
    process.on("exit", channel.close)
    // Neither signal has a handler in the server, so it would die without
    // "exit" and leave its record behind. Clean up, then let the signal do
    // what it would have done: re-raise it when no other handler wants it.
    for (const signal of ["SIGTERM", "SIGHUP"]) {
        const onSignal = () => {
            // Another handler decides whether the process ends; "exit" cleans up if it does.
            if (process.listenerCount(signal) > 1) return
            channel.close()
            process.removeListener(signal, onSignal)
            process.kill(process.pid, signal)
        }
        process.on(signal, onSignal)
    }
    // A server killed with SIGKILL (Playwright stops its webServer that way)
    // leaves its record and socket folder. The next server in the app clears them.
    channel.ready.then(() => {
        for (const record of readServers(appRoot)) {
            if (record.pid !== process.pid)
                connect(record).then(
                    (session) => session?.close(),
                    () => {
                        // Not ours to judge: only a gone server's record is removed.
                    }
                )
        }
    })
    return channel
}

/**
 * Every server advertised for an app, whether or not it is still running.
 * @param {string} appRoot
 * @returns {Array<{file: string, protocol: number, pid: number, mode: string | null, address: string, port: number | null, startedAt: string}>}
 */
function readServers(appRoot) {
    const dir = recordsDir(appRoot)
    let names = []
    try {
        names = fs.readdirSync(dir).filter((name) => /^\d+\.json$/.test(name))
    } catch {
        return []
    }
    const records = []
    for (const name of names) {
        const file = path.join(dir, name)
        try {
            const record = JSON.parse(fs.readFileSync(file, "utf8"))
            const own =
                record?.protocol === PROTOCOL &&
                `${record.pid}.json` === name &&
                typeof record.address === "string" &&
                OWN_ADDRESS.test(record.address)
            if (own) records.push({ ...record, file })
        } catch {
            // Mid-write or foreign; the next read sees it whole.
        }
    }
    return records
}

/**
 * Connect to an advertised server. Resolves null, after removing the record
 * and its socket folder, when the server is gone (no socket, or nothing
 * listening on it). Any other failure rejects.
 *
 * @param {{file: string, address: string}} record
 * @param {{onEvent?: (message: any) => void, onClose?: () => void}} [handlers]
 */
function connect(record, { onEvent, onClose } = {}) {
    return new Promise((resolve, reject) => {
        const socket = net.connect(record.address)
        socket.setEncoding("utf8")
        const pending = new Map()
        let nextId = 1
        let buffer = ""
        socket.on("data", (chunk) => {
            buffer += chunk
            let end
            while ((end = buffer.indexOf("\n")) !== -1) {
                const message = JSON.parse(buffer.slice(0, end))
                buffer = buffer.slice(end + 1)
                if (message.event) onEvent?.(message)
                else if (pending.has(message.id)) {
                    const { settle, fail } = pending.get(message.id)
                    pending.delete(message.id)
                    if (message.error) fail(new Error(message.error.message))
                    else settle(message.result)
                }
            }
        })
        const onConnectError = (error) => {
            if (error.code === "ECONNREFUSED" || error.code === "ENOENT") {
                removeServerFiles(record)
                resolve(null)
            } else {
                reject(error)
            }
        }
        socket.once("error", onConnectError)
        socket.once("connect", () => {
            socket.removeListener("error", onConnectError)
            socket.on("error", () => {
                // "close" follows.
            })
            socket.on("close", () => {
                for (const { fail } of pending.values()) fail(new Error("The server closed the connection"))
                pending.clear()
                onClose?.()
            })
            resolve({
                request(method, params) {
                    return new Promise((settle, fail) => {
                        const id = nextId++
                        pending.set(id, { settle, fail })
                        socket.write(`${JSON.stringify({ id, method, params })}\n`)
                    })
                },
                close: () => socket.destroy(),
                socket,
            })
        })
    })
}

module.exports = { install, createChannel, readServers, connect }
