import { spawn } from "child_process"
import path from "path"
import { createRequire } from "module"
import { fileURLToPath } from "url"

const requireCjs = createRequire(import.meta.url)
const { readServers, connect } = requireCjs("../cli/diagnosticsChannel.js")
const { diagnostic } = requireCjs("../cli/diagnostic.js")
const { GUTTER, glyph, t } = requireCjs("../cli/theme.js")

const POLL_MS = 200
const COMMAND_BY_MODE = { development: "start", production: "serve" }
const binPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../bin/catalyst.js")

/**
 * A finding as the server's own terminal shows it: a runtime error as the
 * thrown error at its line in the app; anything else, such as a hook that is
 * not a function, as the registry error it is.
 * @param {import("./finding.js").EventFinding} finding
 * @param {string} appRoot
 */
export function renderFinding(finding, appRoot) {
    const { cause } = finding
    const thrown =
        cause && (cause.name && cause.name !== "Error" ? `${cause.name}: ${cause.message}` : cause.message)
    if (finding.code.startsWith("RUNTIME-") && cause) {
        return diagnostic({
            message: thrown,
            code: finding.code,
            scope: finding.scope,
            file: cause.at && path.resolve(appRoot, cause.at.file),
            line: cause.at?.line,
            column: cause.at?.column,
            docs: finding.docUrl,
            cwd: appRoot,
        })
    }
    return diagnostic({
        message: finding.message,
        code: finding.code,
        scope: finding.scope,
        details: thrown ?? finding.details,
        hint: finding.remediation,
        docs: finding.docUrl,
        cwd: appRoot,
    })
}

/**
 * Print the coded errors of the servers running in an app as they happen:
 * those already running and each one started later, so a restart is followed
 * to its new pid. Errors a server reported before the watch attached come
 * first. With `command` (e.g. ["start"]) it launches that server, follows
 * only it, and exits with it.
 *
 * @param {string} appRoot
 * @param {object} [options]
 * @param {boolean} [options.json] - one finding per line on stdout
 * @param {string[] | null} [options.command] - catalyst arguments to launch
 * @param {{write(text: string): any}} [options.stdout] - findings
 * @param {{write(text: string): any}} [options.stderr] - what the watch itself is doing
 * @returns {{exited: Promise<number>, stop: () => void}} exited resolves to the exit code
 */
export function watch(
    appRoot,
    { json = false, command = null, stdout = process.stdout, stderr = process.stderr } = {}
) {
    const note = (text) => stderr.write(`${GUTTER}${t.dim(text)}\n`)
    const sessions = new Map()
    const connecting = new Set()
    // Launched: servers already running belong to someone else.
    const ignored = new Set(command ? readServers(appRoot).map((record) => record.pid) : [])
    let lastId = null
    let stopping = false
    let finish
    const exited = new Promise((resolve) => (finish = resolve))

    function show(finding) {
        if (json) {
            stdout.write(`${JSON.stringify(finding)}\n`)
        } else if (finding.id === lastId) {
            // A reloaded page re-throws on every request; the terminal shortens repeats the same way.
            stdout.write(
                `${GUTTER}${t.bad(glyph.fail)} ${t.dim(`Same error again${finding.scope ? `  ${finding.scope}` : ""}`)}\n`
            )
        } else {
            stdout.write(renderFinding(finding, appRoot))
        }
        lastId = finding.id
    }

    async function attach(record) {
        connecting.add(record.pid)
        try {
            const session = await connect(record, {
                onEvent(message) {
                    if (message.event === "finding") show(message.finding)
                    else if (message.event === "gap")
                        note(
                            `${message.to - message.from + 1} errors were dropped because this terminal read too slowly.`
                        )
                },
                onClose() {
                    sessions.delete(record.pid)
                    if (!stopping)
                        note(`Server ${record.pid} stopped.${command ? "" : " Waiting for the next one."}`)
                },
            })
            if (!session) return
            sessions.set(record.pid, session)
            const { replay } = await session.request("subscribe", { since: 0 })
            note(
                `${glyph.done} Attached to catalyst ${COMMAND_BY_MODE[record.mode] ?? "server"} (pid ${record.pid}).`
            )
            for (const finding of replay) show(finding)
        } catch (error) {
            ignored.add(record.pid)
            note(`Could not reach the server with pid ${record.pid}: ${error.message}`)
        } finally {
            connecting.delete(record.pid)
        }
    }

    function poll() {
        for (const record of readServers(appRoot)) {
            const busy = sessions.has(record.pid) || connecting.has(record.pid) || ignored.has(record.pid)
            if (busy || (command && (sessions.size > 0 || connecting.size > 0))) continue
            attach(record)
        }
    }

    const timer = setInterval(poll, POLL_MS)
    function stop(code) {
        stopping = true
        clearInterval(timer)
        for (const session of sessions.values()) session.close()
        finish(code)
    }

    if (command) {
        // Matched by record, not by parent pid: npm and the bin each put a
        // process between this one and the server. With --json, stdout carries
        // only findings, so the server's own output goes to stderr.
        const child = spawn(process.execPath, [binPath, ...command], {
            stdio: ["inherit", json ? process.stderr : "inherit", "inherit"],
        })
        child.on("exit", (code, signal) => stop(code ?? (signal ? 1 : 0)))
    } else {
        note(`Watching for catalyst start and serve in ${appRoot}. Press Ctrl+C to stop.`)
    }
    poll()
    return { exited, stop: () => stop(0) }
}
