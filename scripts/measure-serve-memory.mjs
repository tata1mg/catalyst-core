// Usage: measure-serve-memory.mjs measure <app-dir> <label> <output.json>
//        measure-serve-memory.mjs compare <vite8-installed.json> <vite8-absent.json> <vite6-absent.json>
// Measure an already built app. Install/remove Vite in the app before measuring; this script only serves it.
import { execFileSync, spawn } from "node:child_process"
import { once } from "node:events"
import { appendFileSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { createConnection } from "node:net"
import { basename, join, resolve } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"

// Measured on the fixture (macOS, median of 3 starts, 3 rounds): lazy Vite 8 serve 231.4-234.6 MiB, an eager
// top-level `vite` import 253.5-254.0 MiB, so the regression costs 18.9-22.6 MiB and lazy rounds differ by
// 3.2 MiB. 12 MiB leaves room above that noise and still catches it; 25 MiB would have missed it. Linux CI
// noise is not measured yet: tune with CATALYST_SERVE_MEMORY_MARGIN_MB after a few CI runs. On Linux the
// mapped-native-file check is the primary guard for an eager import; this margin is the backstop.
const DEFAULT_MARGIN_MB = 12
const STARTS = 3
const WARM_REQUESTS = 20
const mb = (kib) => `${(kib / 1024).toFixed(2)} MiB`

export function median(values) {
    if (!values.length) throw new Error("No RSS samples")
    const sorted = [...values].sort((a, b) => a - b)
    return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2
}

function isViteNative(file) {
    // The serve loader can start the esbuild executable without importing Vite.
    if (!/\.(?:node|so(?:\.\d+)*|dylib)$/.test(file)) return false
    // Ignore the app's own directory name (which may contain "vite"), not package or binary names.
    const packagePath = file.includes("/node_modules/") ? file.split("/node_modules/").at(-1) : basename(file)
    return /(?:^|[/@.-])(?:rollup|rolldown|oxc|lightningcss|fsevents|esbuild|vite|vitejs)(?=[/.-]|$)/.test(
        packagePath
    )
}

export function nativeFilesInMaps(maps) {
    const files = new Set()
    for (const line of maps.split("\n")) {
        const file = /^\S+\s+\S+\s+\S+\s+\S+\s+\d+\s+(\/.*)/.exec(line)?.[1]?.replace(/ \(deleted\)$/, "")
        if (file && (file.endsWith(".node") || isViteNative(file))) files.add(file)
    }
    return [...files].sort()
}

export function compareMemory(installed, absent, reference, marginMb = DEFAULT_MARGIN_MB) {
    if (!Number.isFinite(marginMb) || marginMb < 0) throw new Error("Serve memory margin must be nonnegative")
    if (installed.platform !== absent.platform || installed.platform !== reference.platform) {
        throw new Error("Compare serve measurements taken on the same platform")
    }
    const rss = (report) => median(report.samples.map(({ rssKiB }) => rssKiB))
    const native = [...new Set(installed.samples.flatMap(({ mappedNativeFiles }) => mappedNativeFiles))]
        .filter(isViteNative)
        .sort()
    const limit = (label, actual, baseline) => {
        const delta = actual - baseline
        return {
            ok: delta <= marginMb * 1024,
            message: `${label}: ${mb(actual)} vs ${mb(baseline)} (delta ${mb(delta)}, limit ${marginMb} MiB)`,
        }
    }
    return [
        installed.platform === "linux"
            ? {
                  ok: native.length === 0,
                  message: `Vite 8 installed native mappings: ${native.length ? native.join(", ") : "none"}`,
              }
            : {
                  ok: null,
                  message: `Vite 8 installed native mappings need Linux /proc; skipped on ${installed.platform}`,
              },
        limit("Vite 8 installed vs Vite 8 absent", rss(installed), rss(absent)),
        limit("Vite 8 absent vs Vite 6 reference (absent)", rss(absent), rss(reference)),
    ]
}

function isListening(port, host) {
    return new Promise((resolve, reject) => {
        const socket = createConnection({ port, host })
        socket.once("connect", () => {
            socket.destroy()
            resolve(true)
        })
        socket.once("error", (error) => {
            const noIpv6 =
                host === "::1" && ["EAFNOSUPPORT", "EADDRNOTAVAIL", "ENETUNREACH"].includes(error.code)
            if (error.code === "ECONNREFUSED" || noIpv6) resolve(false)
            else reject(error)
        })
        socket.setTimeout(1000, () => socket.destroy(new Error(`Timed out checking ${host}:${port}`)))
    })
}

async function freePort() {
    for (let port = 4720; port <= 4739; port++) {
        if (!(await isListening(port, "127.0.0.1")) && !(await isListening(port, "::1"))) return port
    }
    throw new Error("No free loopback port in 4720–4739")
}

function readProcRows(procRoot) {
    const rows = []
    for (const entry of readdirSync(procRoot, { withFileTypes: true })) {
        if (!entry.isDirectory() || !/^\d+$/.test(entry.name)) continue
        const path = join(procRoot, entry.name, "status")
        let status
        try {
            status = readFileSync(path, "utf8")
        } catch (error) {
            if (error.code !== "ENOENT" && error.code !== "ESRCH") throw error
            continue // The process can exit between listing /proc and reading its status.
        }
        const ppid = /^PPid:[ \t]+(\d+)$/m.exec(status)?.[1]
        if (ppid === undefined) throw new Error(`Missing PPid in ${path}`)
        // Linux's "kB" is KiB. Tasks without an address space (e.g. zombies) have no VmRSS.
        const rssKiB = /^VmRSS:[ \t]+(\d+) kB$/m.exec(status)?.[1] ?? 0
        rows.push([Number(entry.name), Number(ppid), Number(rssKiB)])
    }
    return rows
}

function processRows(procRoot = "/proc") {
    try {
        return execFileSync("ps", ["-axo", "pid=,ppid=,rss="], { encoding: "utf8" })
            .trim()
            .split("\n")
            .map((line) => line.trim().split(/\s+/).map(Number))
    } catch (error) {
        if (process.platform !== "linux" || error.code !== "ENOENT") throw error
        return readProcRows(procRoot)
    }
}

function sampleTree(pid, port) {
    const rows = processRows()
    const root = rows.find(([id]) => id === pid)
    if (!root) throw new Error("catalyst serve exited before RSS sampling")
    const tree = [root]
    for (const [parent] of tree) tree.push(...rows.filter(([, ppid]) => ppid === parent))
    const pids = tree.map(([id]) => id)
    const mappedNativeFiles = new Set()
    if (process.platform === "linux") {
        for (const id of pids) {
            try {
                for (const file of nativeFilesInMaps(readFileSync(`/proc/${id}/maps`, "utf8"))) {
                    mappedNativeFiles.add(file)
                }
            } catch (error) {
                if (error.code !== "ENOENT" && error.code !== "ESRCH") throw error
                // A short-lived descendant can exit between ps and opening its maps.
            }
        }
    }
    return {
        port,
        pids,
        rssKiB: tree.reduce((total, [, , rss]) => total + rss, 0),
        mappedNativeFiles: [...mappedNativeFiles].sort(),
    }
}

async function request(url, signal) {
    const response = await fetch(url, { signal, redirect: "manual" })
    await response.arrayBuffer()
    return response.status
}

function stopGroup(pid) {
    if (!pid) return
    try {
        // Kill only the isolated group we spawned, including the serve grandchildren.
        process.kill(-pid, "SIGKILL")
    } catch (error) {
        if (error.code !== "ESRCH") throw error
    }
}

async function measureStart(cwd, interrupted) {
    const port = await freePort()
    interrupted.throwIfAborted()
    // One explicit address for both the bind and the fetch; see the eval probe in test-catalyst-core.sh.
    const host = "127.0.0.1"
    const url = `http://${host}:${port}/`
    const server = spawn(
        "./node_modules/.bin/catalyst",
        ["serve", `NODE_SERVER_PORT=${port}`, `NODE_SERVER_HOSTNAME=${host}`],
        {
            cwd,
            env: { ...process.env, PWD: cwd },
            detached: true,
            stdio: ["ignore", "pipe", "pipe"],
        }
    )
    const stopped = new Promise((resolve) => server.once("close", resolve))
    let output = ""
    for (const stream of [server.stdout, server.stderr]) {
        stream.on("data", (chunk) => {
            output = (output + chunk).slice(-8000)
        })
    }
    try {
        await once(server, "spawn")
        const readiness = AbortSignal.any([interrupted, AbortSignal.timeout(30_000)])
        let status
        let lastError
        while (!readiness.aborted && server.exitCode === null && server.signalCode === null) {
            status = await request(url, readiness).catch((error) => {
                lastError = error
                return undefined
            })
            if (status === 200) break
            await sleep(150, undefined, { signal: interrupted })
        }
        if (status !== 200) {
            const last =
                status === undefined && lastError
                    ? `; last error: ${lastError.cause?.message ?? lastError.message}`
                    : ""
            throw new Error(`GET ${url} did not return 200 (last status: ${status ?? "none"}${last})`)
        }
        for (let i = 0; i < WARM_REQUESTS; i++) {
            const status = await request(url, AbortSignal.any([interrupted, AbortSignal.timeout(5000)]))
            if (status !== 200) throw new Error(`Warm GET ${url} #${i + 1} returned ${status}; expected 200`)
        }
        return sampleTree(server.pid, port)
    } catch (error) {
        throw new Error(`${error.message}\n${output}`.trimEnd())
    } finally {
        stopGroup(server.pid)
        await stopped
    }
}

async function measure(appDir, label, outputPath) {
    const interrupted = new AbortController()
    const signals = ["SIGHUP", "SIGINT", "SIGTERM"]
    const interrupt = (signal) => interrupted.abort(new Error(`Interrupted by ${signal}`))
    for (const signal of signals) process.on(signal, interrupt)
    try {
        const samples = []
        for (let i = 0; i < STARTS; i++) samples.push(await measureStart(resolve(appDir), interrupted.signal))
        const medianRssKiB = median(samples.map(({ rssKiB }) => rssKiB))
        const report = { label, platform: process.platform, samples, medianRssKiB }
        writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`)
        console.log(
            `${label}: median tree RSS ${mb(medianRssKiB)} over ${STARTS} starts (${samples.map(({ rssKiB }) => mb(rssKiB)).join(", ")})`
        )
    } finally {
        for (const signal of signals) process.removeListener(signal, interrupt)
    }
}

async function main([mode, ...args]) {
    if (mode === "measure" && args.length === 3) {
        await measure(...args)
    } else if (mode === "compare" && args.length === 3) {
        const [installed, absent, reference] = args.map((file) => JSON.parse(readFileSync(file, "utf8")))
        const margin = Number(process.env.CATALYST_SERVE_MEMORY_MARGIN_MB ?? DEFAULT_MARGIN_MB)
        const checks = compareMemory(installed, absent, reference, margin)
        const lines = checks.map(
            ({ ok, message }) => `${ok === null ? "SKIP" : ok ? "PASS" : "FAIL"}: ${message}`
        )
        console.log(lines.join("\n"))
        if (process.env.GITHUB_STEP_SUMMARY) {
            appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n### Serve memory\n\n- ${lines.join("\n- ")}\n`)
        }
        if (checks.some(({ ok }) => ok === false)) process.exitCode = 1
    } else {
        throw new Error(
            "Usage: measure-serve-memory.mjs measure <app-dir> <label> <output.json> | compare <8-installed.json> <8-absent.json> <6-absent.json>"
        )
    }
}

if (import.meta.main) {
    try {
        await main(process.argv.slice(2))
    } catch (error) {
        console.error(error.message)
        process.exitCode = 1
    }
}
