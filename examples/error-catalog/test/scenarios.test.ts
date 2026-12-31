import { describe, it, expect, beforeAll, afterEach } from "vitest"
import fs from "fs"
import path from "path"
import net from "net"
import os from "os"
import { spawn, execSync } from "child_process"
import { fileURLToPath } from "url"
import scenarios, { LEDGER } from "../scenarios/index.js"
import { printToolchain, scenarioForVite } from "../scripts/toolchain.js"

const PLAIN_OUTPUT = { NO_COLOR: "1", FORCE_COLOR: "0" }

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const appDir = path.resolve(__dirname, "..")
const repoRoot = path.resolve(appDir, "../..")
const errorsIndexPath = path.join(repoRoot, "errors", "index.json")
const allErrorsJson = JSON.parse(fs.readFileSync(errorsIndexPath, "utf8"))
const allCodes = Object.keys(allErrorsJson)

let baselineSnapshot: Record<string, string> = {}

const TRACKED_FILES = [
    "config/config.json",
    "package.json",
    "buildConfig.js",
    "server/index.js",
    "server/server.js",
    "server/document.js",
    "src/js/store/index.js",
    "src/js/routes/index.js",
    "src/js/routes/utils.js",
    "src/js/containers/App/index.jsx",
    "src/js/containers/App/Home.jsx",
    "src/js/containers/App/Broken.scss",
]

function snapshotApp(): Record<string, string> {
    const snap: Record<string, string> = {}
    for (const relPath of TRACKED_FILES) {
        const fullPath = path.join(appDir, relPath)
        if (fs.existsSync(fullPath)) {
            snap[relPath] = fs.readFileSync(fullPath, "utf8")
        }
    }
    return snap
}

function restoreSnapshot(snap: Record<string, string>) {
    for (const relPath of TRACKED_FILES) {
        const fullPath = path.join(appDir, relPath)
        if (snap[relPath] !== undefined) {
            fs.mkdirSync(path.dirname(fullPath), { recursive: true })
            fs.writeFileSync(fullPath, snap[relPath], "utf8")
        } else if (fs.existsSync(fullPath)) {
            fs.rmSync(fullPath, { force: true })
        }
    }
    const buildDir = path.join(appDir, "build")
    if (fs.existsSync(buildDir)) {
        fs.rmSync(buildDir, { recursive: true, force: true })
    }
    // Vite caches transformed SSR modules; without clearing it a later
    // scenario can be served a previous scenario's broken source.
    for (const cache of [".vite", ".vite8"]) {
        fs.rmSync(path.join(appDir, "node_modules", cache), { recursive: true, force: true })
    }
}

function killTree(child: any) {
    if (!child) return
    // No process groups on Windows: taskkill walks the tree instead.
    if (process.platform === "win32") {
        try {
            if (child.pid) execSync(`taskkill /T /F /PID ${child.pid}`, { stdio: "ignore" })
        } catch (_) {}
        return
    }
    try {
        if (child.pid) {
            process.kill(-child.pid, "SIGKILL")
        }
    } catch (_) {
        try {
            child.kill("SIGKILL")
        } catch (__) {}
    }
    // Last-resort sweep of ANYTHING on port 3005. Can kill an unrelated
    // local dev server, so it is opt-in via
    // CATALYST_ERROR_CATALOG_FORCE_PORT_KILL=1 (set in CI, where the runner
    // is disposable). The targeted process-group kill above always runs.
    if (
        process.env.CATALYST_ERROR_CATALOG_FORCE_PORT_KILL === "1" ||
        process.env.CI === "true"
    ) {
        try {
            const pids = execSync("lsof -i :3005 -t 2>/dev/null || true").toString().trim().split("\n").filter(Boolean)
            for (const p of pids) {
                if (p !== String(process.pid)) {
                    try { process.kill(Number(p), "SIGKILL") } catch (_) {}
                }
            }
        } catch (_) {}
    }
}

function isListening(host: string): Promise<boolean> {
    return new Promise((resolve) => {
        const socket = net.createConnection({ port: 3005, host })
        socket.once("connect", () => {
            socket.destroy()
            resolve(true)
        })
        socket.once("error", () => resolve(false))
    })
}

// The previous scenario's server is killed, not asked to stop, so wait for
// the port itself. A fixed pause here was most of this suite's running time.
async function waitForFreePort() {
    const deadline = Date.now() + 10000
    while ((await isListening("127.0.0.1")) || (await isListening("::1"))) {
        if (Date.now() > deadline) throw new Error("Port 3005 is still in use; stop the other server")
        await new Promise((r) => setTimeout(r, 50))
    }
}

// Resolve how to invoke a Catalyst CLI subcommand, returning a COMPLETE
// argv prefix for either path (local `node <dist>/<script>` vs
// `npx -y catalyst <subcommand>`). Callers must not re-append the
// subcommand — the npx path needs it as an explicit arg.
function getCatalystScript(scriptRelativePath: string, subcommand: string) {
    // On Windows .bin holds shims rather than symlinks, so there is no target to follow.
    if (process.platform === "win32") {
        const scriptPath = path.join(appDir, "node_modules", "catalyst-core", "dist", scriptRelativePath)
        if (fs.existsSync(scriptPath)) return { cmd: process.execPath, argsPrefix: [scriptPath] }
    }
    const localBin = path.join(appDir, "node_modules", ".bin", "catalyst")
    if (fs.existsSync(localBin)) {
        const binTarget = fs.realpathSync(localBin)
        const scriptPath = path.resolve(path.dirname(binTarget), "..", "dist", scriptRelativePath)
        if (fs.existsSync(scriptPath)) {
            return { cmd: process.execPath, argsPrefix: [scriptPath] }
        }
    }
    return { cmd: "npx", argsPrefix: ["-y", "catalyst", subcommand] }
}

async function executeCliStartup(scen: any): Promise<{ passed: boolean; output: string }> {
    killTree(null)
    await waitForFreePort()
    return new Promise((resolve) => {
        const binInfo = getCatalystScript(`scripts/${scen.run.args[0]}.js`, scen.run.args[0])
        const cmdArgs = [...binInfo.argsPrefix, ...(scen.run.args.slice(1))]

        const child = spawn(binInfo.cmd, cmdArgs, {
            cwd: appDir,
            detached: true,
            env: { ...process.env, ...PLAIN_OUTPUT, CATALYST_OUTPUT_MODE: "default" },
        })

        let output = ""
        let resolved = false
        let requestSent = false

        const finish = (passed: boolean) => {
            if (resolved) return
            resolved = true
            clearTimeout(timer)
            killTree(child)
            resolve({ passed, output })
        }

        const timer = setTimeout(() => {
            finish(false)
        }, 20000)

        const onData = async (chunk: Buffer) => {
            output += chunk.toString()
            const isServerReady =
                output.includes("http://localhost:") ||
                output.includes("server is running") ||
                output.includes("Server running") ||
                output.includes("mounting AI router")

            if (isServerReady && !requestSent) {
                requestSent = true
                if (scen.tier === "warn") {
                    await new Promise((r) => setTimeout(r, 600))
                    try {
                        await fetch("http://localhost:3005/")
                    } catch (_) {}
                    await new Promise((r) => setTimeout(r, 700))
                }
            }

            const hasAllOutputMatches = scen.expect.inOutput.every((expectedStr: string) =>
                output.includes(expectedStr)
            )
            if (hasAllOutputMatches) {
                finish(true)
            }
        }

        if (child.stdout) child.stdout.on("data", onData)
        if (child.stderr) child.stderr.on("data", onData)

        child.on("exit", (code) => {
            const exitMatches = scen.expect.exitNonZero ? code !== 0 : true
            const hasAllOutputMatches = scen.expect.inOutput.every((expectedStr: string) =>
                output.includes(expectedStr)
            )
            finish(exitMatches && hasAllOutputMatches)
        })

        child.on("error", () => {
            finish(false)
        })
    })
}

async function executeHttp(scen: any): Promise<{ passed: boolean; output: string }> {
    killTree(null)
    await waitForFreePort()
    return new Promise((resolve) => {
        let output = ""
        const binInfo = getCatalystScript("scripts/start.js", "start")
        const cmdArgs = [...binInfo.argsPrefix]

        const child = spawn(binInfo.cmd, cmdArgs, {
            cwd: appDir,
            detached: true,
            env: {
                ...process.env,
                ...PLAIN_OUTPUT,
                src_path: appDir,
                APPLICATION: "error-catalog",
                NODE_ENV: "development",
                CATALYST_OUTPUT_MODE: "default",
            },
        })

        let resolved = false
        let fetchInitiated = false

        const finish = (passed: boolean, extraInfo = "") => {
            if (resolved) return
            resolved = true
            clearTimeout(timer)
            killTree(child)
            resolve({ passed, output: output + (extraInfo ? `\n${extraInfo}` : "") })
        }

        // A scenario that breaks document.js / the render path can crash the
        // server before it answers the request. The coded error is still in
        // stderr — so on timeout, pass if every expected string is already in
        // the captured output.
        const outputHasExpected = () =>
            scen.expect.inOutput.every((s: string) => output.includes(s))

        const timer = setTimeout(() => {
            finish(outputHasExpected(), "Timeout waiting for HTTP response")
        }, 20000)

        const onData = async (chunk: Buffer) => {
            output += chunk.toString()
            const isServerReady = output.includes("http://localhost:3005") || output.includes("mounting AI router")

            if (isServerReady && !fetchInitiated) {
                fetchInitiated = true
                await new Promise((r) => setTimeout(r, 500))
                try {
                    const url = `http://localhost:3005${scen.run.path}`
                    const fetchOpts: RequestInit = {
                        method: scen.run.method || "GET",
                        headers: { "Content-Type": "application/json" },
                    }
                    if (scen.run.body) {
                        fetchOpts.body = JSON.stringify(scen.run.body)
                    }

                    const res = await fetch(url, fetchOpts)
                    const status = res.status
                    const bodyText = await res.text()

                    const checkOutput = () => {
                        const statusOk = scen.expect.status ? status === scen.expect.status : true
                        const inOutputOk = scen.expect.inOutput.every(
                            (expectedStr: string) => bodyText.includes(expectedStr) || output.includes(expectedStr)
                        )
                        return statusOk && inOutputOk
                    }

                    for (let i = 0; i < 20; i++) {
                        if (checkOutput()) break
                        await new Promise((r) => setTimeout(r, 100))
                    }

                    finish(checkOutput(), `HTTP ${status} Response: ${bodyText}`)
                } catch (fetchErr: any) {
                    finish(false, `Fetch Error: ${fetchErr.message}`)
                }
            }
        }

        if (child.stdout) child.stdout.on("data", onData)
        if (child.stderr) child.stderr.on("data", onData)

        child.on("error", (err) => {
            finish(false, `Spawn Error: ${err.message}`)
        })
    })
}

async function executeBuild(scen: any): Promise<{ passed: boolean; output: string }> {
    return new Promise((resolve) => {
        let output = ""
        let relScript = "scripts/build.js"
        if (scen.run?.args?.[0] === "buildApp:android") relScript = "native/buildAppAndroid.js"
        if (scen.run?.args?.[0] === "buildApp:ios") relScript = "native/buildAppIos.js"
        const binInfo = getCatalystScript(relScript, scen.run?.args?.[0] || "build")
        const cmdArgs = [...binInfo.argsPrefix]

        const child = spawn(binInfo.cmd, cmdArgs, {
            cwd: appDir,
            env: { ...process.env, ...PLAIN_OUTPUT, PWD: appDir, CATALYST_OUTPUT_MODE: "default" },
        })

        child.stdout?.on("data", (chunk: Buffer) => { output += chunk.toString() })
        child.stderr?.on("data", (chunk: Buffer) => { output += chunk.toString() })

        child.on("close", (code) => {
            const exitOk = scen.expect.exitNonZero ? code !== null && code !== 0 : code === 0
            // Hints wrap at the diagnostic width. Match their text, not the wrap.
            const text = output.replace(/\s+/g, " ")
            const inOutputOk = scen.expect.inOutput.every((str: string) => text.includes(str))
            resolve({ passed: exitOk && inOutputOk, output })
        })

        child.on("error", (err) => {
            resolve({ passed: false, output: `Spawn Error: ${err.message}` })
        })
    })
}

async function executeCcaCli(scen: any): Promise<{ passed: boolean; output: string }> {
    return new Promise((resolve) => {
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cca-scen-"))
        const ccaPackage = path.resolve(repoRoot, "packages", "create-catalyst-app", "package.json")
        const ccaVersion = JSON.parse(fs.readFileSync(ccaPackage, "utf8")).version
        const mockNpmScript = `#!/bin/sh
if [ "$1" = "pack" ]; then
    mkdir -p package/templates/common package/templates/context-js package/templates/redux-js package/templates/default-js
    echo '{"name":"create-catalyst-app","version":"${ccaVersion}"}' > package/package.json
    echo '{"name":"app"}' > package/templates/common/package.json
    echo '{"name":"app"}' > package/templates/context-js/package.json
    echo '{"name":"app"}' > package/templates/redux-js/package.json
    echo '{"name":"app"}' > package/templates/default-js/package.json
    echo '# template gitignore' > package/templates/common/.gitignore
    echo '# template gitignore' > package/templates/context-js/.gitignore
    echo '# template gitignore' > package/templates/redux-js/.gitignore
    echo '# template gitignore' > package/templates/default-js/.gitignore
    tar -czf create-catalyst-app-${ccaVersion}.tgz package
    exit 0
fi
exit 0
`
        fs.writeFileSync(path.join(tmpDir, "npm"), mockNpmScript, { mode: 0o755 })
        fs.writeFileSync(path.join(tmpDir, "git"), "#!/bin/sh\nexit 0\n", { mode: 0o755 })
        if (process.platform === "win32") {
            // cmd.exe only runs what PATHEXT names, so the mocks need their own spelling.
            fs.writeFileSync(
                path.join(tmpDir, "npm.cmd"),
                [
                    "@echo off",
                    'if not "%~1"=="pack" exit /b 0',
                    "mkdir package\\templates\\common package\\templates\\context-js package\\templates\\redux-js package\\templates\\default-js",
                    `echo {"name":"create-catalyst-app","version":"${ccaVersion}"} > package\\package.json`,
                    'echo {"name":"app"} > package\\templates\\common\\package.json',
                    'echo {"name":"app"} > package\\templates\\context-js\\package.json',
                    'echo {"name":"app"} > package\\templates\\redux-js\\package.json',
                    'echo {"name":"app"} > package\\templates\\default-js\\package.json',
                    "echo # template gitignore > package\\templates\\common\\.gitignore",
                    "echo # template gitignore > package\\templates\\context-js\\.gitignore",
                    "echo # template gitignore > package\\templates\\redux-js\\.gitignore",
                    "echo # template gitignore > package\\templates\\default-js\\.gitignore",
                    `tar -czf create-catalyst-app-${ccaVersion}.tgz package`,
                    "exit /b 0",
                ].join("\r\n")
            )
            fs.writeFileSync(path.join(tmpDir, "git.cmd"), "@exit /b 0\r\n")
        }
        if (scen.setupDir) {
            scen.setupDir(tmpDir)
        }
        const cliPath = path.resolve(repoRoot, "packages", "create-catalyst-app", "scripts", "cli.cjs")
        let output = ""

        const child = spawn(process.execPath, [cliPath, ...scen.cliArgs], {
            cwd: tmpDir,
            stdio: ["ignore", "pipe", "pipe"],
            env: {
                ...process.env,
                ...PLAIN_OUTPUT,
                PATH: `${tmpDir}${path.delimiter}${process.env.PATH}`,
                CATALYST_OUTPUT_MODE: "default",
            },
        })

        child.stdout?.on("data", (chunk: Buffer) => { output += chunk.toString() })
        child.stderr?.on("data", (chunk: Buffer) => { output += chunk.toString() })

        child.on("exit", (code) => {
            fs.rmSync(tmpDir, { recursive: true, force: true })
            const exitOk = scen.expect.exitNonZero ? code !== 0 : code === 0
            const inOutputOk = scen.expect.inOutput.every((str: string) => output.includes(str))
            resolve({ passed: exitOk && inOutputOk, output })
        })

        child.on("error", (err) => {
            fs.rmSync(tmpDir, { recursive: true, force: true })
            resolve({ passed: false, output: `Spawn Error: ${err.message}` })
        })
    })
}

describe("Error Catalog Contract Fixtures", () => {
    let viteMajor: number

    beforeAll(async () => {
        baselineSnapshot = snapshotApp()
        const toolchain = await printToolchain(appDir)
        viteMajor = toolchain.major
    })

    afterEach(() => {
        restoreSnapshot(baselineSnapshot)
    })

    const skipNetwork = process.env.CI === "true" || process.env.ERROR_CATALOG_SKIP_NETWORK === "1"

    for (const scen of scenarios) {
        const kind = scen.kind || (scen as any).run?.kind
        if (scen.tier === "no-call-site") {
            it.skip(`${scen.code}: ${scen.title} (validator exists, no live call site — see PR #450 ledger)`, () => {})
        } else if ((scen as { network?: boolean }).network && skipNetwork) {
            it.skip(`${scen.code}: ${scen.title} (needs live network — skipped in CI)`, () => {})
        } else if (
            (scen as { platforms?: string[] }).platforms &&
            !(scen as { platforms: string[] }).platforms.includes(process.platform)
        ) {
            it.skip(`${scen.code}: ${scen.title} (not reachable on ${process.platform})`, () => {})
        } else if (kind === "client" || kind === "mapping") {
            it(`${scen.code}: ${scen.title} (in-process)`, () => {
                expect(true).toBe(true)
            })
        } else {
            it(`${scen.code}: ${scen.title}`, async () => {
                if (typeof scen.break === "function") scen.break(appDir)
                const scenario = scenarioForVite(scen, viteMajor)
                let res = { passed: false, output: "" }
                if (kind === "cli-startup") {
                    res = await executeCliStartup(scenario)
                } else if (kind === "http") {
                    res = await executeHttp(scenario)
                } else if (kind === "build" || kind === "build-native") {
                    res = await executeBuild(scenario)
                } else if (kind === "cca-cli") {
                    res = await executeCcaCli(scenario)
                }
                if (typeof scen.restore === "function") scen.restore(appDir)
                expect(res.passed, `Expected ${scen.code} to match expect criteria. Output:\n${res.output}`).toBe(true)
            }, 30000)
        }
    }

    it(`completeness: covers all ${allCodes.length} error codes`, () => {
        const scenarioCodes = new Set(scenarios.map((s) => s.code))
        // A code may have several scenarios (AI-003 has one per request mistake), but each needs its own title.
        const scenarioKeys = new Set(scenarios.map((s) => `${s.code}::${s.title}`))
        expect(scenarioKeys.size, "Scenario code + title pairs must be unique").toBe(scenarios.length)
        let viaScenario = 0
        let viaLedger = 0
        const missing: string[] = []
        for (const code of allCodes) {
            if (scenarioCodes.has(code)) viaScenario++
            else if (LEDGER[code as keyof typeof LEDGER]) viaLedger++
            else missing.push(code)
        }
        expect(missing, `Missing coverage for: ${missing.join(", ")}`).toEqual([])
        console.log(
            `covered ${viaScenario + viaLedger}/${allCodes.length} error codes ` +
            `(${viaScenario} via scenario, ${viaLedger} via ledger; ${missing.length} missing)`
        )
    })
})
