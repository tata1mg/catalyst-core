import { EventEmitter } from "node:events"
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    realpathSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import path from "node:path"
import { PassThrough } from "node:stream"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type themeModule from "../../src/cli/theme.js"
import { getDefinition, getDocUrl } from "../../src/errors/registry.js"
import { bundlerCases, loadBundlerFixture } from "../cli/bundlerTestInputs"
import { stubPlatform } from "../onPlatform"

// Required, the way build.js itself loads it, so v8 coverage sees one copy.
const theme: typeof themeModule = createRequire(import.meta.url)("../../src/cli/theme.js")

// build.js runs on import, so each test re-imports it against a throwaway app
// with the preflight stubbed and spawn faked: every step "runs" by printing
// the given output and exiting with the given code.
vi.mock("../../src/scripts/preflight.js", () => ({
    runStaticPreflightOrExit: () => {},
    reportSetupChecks: () => 0,
    writeBuildInfo: () => {},
}))

// The app's Vite is the toolchain module's business (test/vite/toolchain.test.ts):
// here a test picks the major the build sees, or has the check fail.
const toolchain = vi.hoisted(() => ({ major: 6, failCheck: false }))
vi.mock("../../src/vite/toolchain.js", async (importOriginal) => {
    const actual = await importOriginal<typeof import("../../src/vite/toolchain.js")>()
    const { parseAst } = actual.requireFromVite("rollup/parseAst")
    return {
        resolveViteToolchainOrExit: () => {
            if (toolchain.failCheck) process.exit(1)
            return { major: toolchain.major, version: `${toolchain.major}.0.0` }
        },
        viteBinPath: () => "/fake/vite/bin/vite.js",
        // Unit tests use the installed Vite 6 peer. The Vite 8 end-to-end
        // build exercises the Rolldown parser; these JS fixtures parse with either.
        requireFromVite: (id: string) =>
            id === "rolldown/utils"
                ? {
                      parseSync: (_file: string, source: string) => ({
                          program: parseAst(source, { jsx: true }),
                          errors: [],
                      }),
                  }
                : actual.requireFromVite(id),
    }
})

// Each step can write bundle files, report a manifest over IPC, or wait until
// the test lets it exit. Errors and cancellation still emit close like Node.
type Step = {
    output: string
    code: number
    // The child is ended by this signal instead of exiting with `code`.
    signal?: string
    spawnError?: Error
    run?: () => void
    wait?: Promise<void>
    message?: { type: "offline-manifest"; buildDir: string; routes: { pattern: string; regex: string }[] }
}
const steps: Record<"server" | "client" | "manifest", Step> = {
    server: { output: "", code: 0 },
    client: { output: "", code: 0 },
    manifest: { output: "", code: 0 },
}

const spawned = vi.hoisted(
    () => [] as { args: string[]; env: Record<string, string | undefined>; stdio?: string[] }[]
)
const lifecycle: string[] = []

vi.mock("child_process", async (importOriginal) => {
    const actual = await importOriginal<typeof import("child_process")>()
    const spawn = (
        _cmd: string,
        args: string[],
        options: { env?: Record<string, string | undefined>; stdio?: string[] } = {}
    ) => {
        const env = options.env || {}
        spawned.push({ args, env, stdio: options.stdio })
        const name = args.includes("--ssr")
            ? "server"
            : args.some((arg) => arg.includes("generateOfflineManifest"))
              ? "manifest"
              : "client"
        const step = steps[name]
        lifecycle.push(name + ":spawn")
        const child = Object.assign(new EventEmitter(), {
            stdout: new PassThrough(),
            stderr: new PassThrough(),
            pid: step.spawnError ? undefined : spawned.length,
            exitCode: null as number | null,
            signalCode: null as string | null,
            kill: (signal: string) => {
                lifecycle.push(name + ":kill")
                setImmediate(() => close(null, signal))
                return true
            },
        })
        let closed = false
        function close(code: number | null, signal: string | null = null) {
            if (closed) return
            closed = true
            child.exitCode = code
            child.signalCode = signal
            lifecycle.push(name + ":close")
            // Node passes the signal as the second argument.
            child.emit("close", code, signal)
        }
        setImmediate(async () => {
            if (step.spawnError) {
                child.emit("error", step.spawnError)
                return close(null)
            }
            step.run?.()
            child.stderr.write(step.output)
            await step.wait
            if (closed) return
            if (name === "manifest" && step.code === 0 && options.stdio?.includes("ipc")) {
                child.emit(
                    "message",
                    step.message ?? {
                        type: "offline-manifest",
                        buildDir: path.join(appDir, env.BUILD_OUTPUT_PATH || "build"),
                        routes: [],
                    }
                )
            }
            setImmediate(() => (step.signal ? close(null, step.signal) : close(step.code)))
        })
        return child
    }
    return { ...actual, default: { ...actual, spawn }, spawn }
})

const plain = (text: string) => text.replace(theme.ANSI, "")

const esbuildParseError = loadBundlerFixture(6, "s06-syntax-jsx")
const rolldownParseError = loadBundlerFixture(8, "s06-syntax-jsx")

let tempDir: string
let appDir: string
let stderr: string
let stdout: string
let exitCode: Promise<number>
const originalArgv = process.argv
const originalPwd = process.env.PWD

async function runBuild(argv: string[] = []) {
    process.argv = [originalArgv[0], "build.js", ...argv]
    let settle: (code: number) => void
    exitCode = new Promise((resolve) => (settle = resolve))
    let exited = false
    // The first exit is the one under test; throwing stops build() there, and
    // its top-level catch then calls exit again, which is ignored.
    vi.spyOn(process, "exit").mockImplementation(((code: number) => {
        if (exited) return undefined as never
        exited = true
        settle(code)
        throw new Error("exit")
    }) as never)
    vi.resetModules()
    await import("../../src/scripts/build.js")
    return exitCode
}

beforeEach(() => {
    // Real, like the paths the bundler reports: macOS reaches tmpdir() through a symlink.
    tempDir = realpathSync(mkdtempSync(path.join(tmpdir(), "catalyst-build-")))
    appDir = path.join(tempDir, "app")
    mkdirSync(path.join(appDir, "config"), { recursive: true })
    writeFileSync(path.join(appDir, "config", "config.json"), JSON.stringify({ BUILD_OUTPUT_PATH: "build" }))
    writeFileSync(path.join(appDir, "package.json"), JSON.stringify({ name: "fixture-app" }))
    process.env.PWD = appDir
    // A CATALYST_VITE in the caller's shell must not reach the assertions below.
    vi.stubEnv("CATALYST_VITE", undefined)
    vi.stubEnv("BUILD_OUTPUT_PATH", undefined)
    // appRoot() reads PWD or the working directory, depending on the platform.
    vi.spyOn(process, "cwd").mockReturnValue(appDir)
    stderr = ""
    vi.spyOn(process.stderr, "write").mockImplementation(((chunk: string) => {
        stderr += String(chunk)
        return true
    }) as never)
    stdout = ""
    // Spinner lines go to stdout.write, the rest through console.log.
    vi.spyOn(process.stdout, "write").mockImplementation(((chunk: string) => {
        stdout += String(chunk)
        return true
    }) as never)
    vi.spyOn(console, "log").mockImplementation((line: string) => {
        stdout += `${String(line)}\n`
    })
    vi.spyOn(console, "error").mockImplementation(() => {})
    for (const name of Object.keys(steps) as (keyof typeof steps)[]) steps[name] = { output: "", code: 0 }
    spawned.length = 0
    lifecycle.length = 0
    toolchain.major = 6
    toolchain.failCheck = false
})

afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    process.argv = originalArgv
    process.env.PWD = originalPwd
    rmSync(tempDir, { recursive: true, force: true })
})

describe("catalyst build failure output", () => {
    it("classifies extracted bundle causes", async () => {
        steps.client = { output: "unknown failure", code: 1 }
        await runBuild()
        const { bundleCodeFor } = await import("../../src/scripts/build.js")
        expect(bundleCodeFor('"Link" is not exported by "core"')).toBe("BUNDLE-001")
        for (const message of [
            'Could not resolve "./missing"',
            'Failed to resolve import "@api/client" from "src/App.js"',
            'Failed to resolve entry for package "lodash"',
            '[vite]: Rollup failed to resolve import "not-a-real-pkg" from "/abs/app/src/Home.js".',
            '[vite]: Rolldown failed to resolve import "not-a-real-pkg" from "/abs/app/src/Home.js".',
        ]) {
            expect(bundleCodeFor(message)).toBe("BUNDLE-002")
        }
        // A plugin's ENOENT on a non-import file also reads "Could not load".
        expect(bundleCodeFor("Could not load /app/module.js")).toBe("BUNDLE-000")
        expect(bundleCodeFor("Unexpected token")).toBe("BUNDLE-000")
        expect(bundleCodeFor('"x" is fine')).toBe("BUNDLE-000")
    })

    it("shows a missing export's code, docs, location, frame and registry hint once", async () => {
        mkdirSync(path.join(appDir, "src"))
        writeFileSync(path.join(appDir, "src", "Header.js"), 'import { Link } from "core"\n')
        const output = '../../src/Header.js (1:9): "Link" is not exported by "core", imported by "../../src/Header.js".'
        steps.server = { output, code: 1 }
        steps.client = { output, code: 1 }

        expect(await runBuild()).toBe(1)
        const text = plain(stderr)
        expect(text).toContain("error BUNDLE-001  server + client bundle")
        expect(text).toContain("errors/BUNDLE/BUNDLE-001.md")
        expect(text).toContain('"Link" is not exported by "core"')
        // The location is printed with the machine's own separators (src\Header.js on Windows).
        expect(text).toContain(`at ${path.join("src", "Header.js")}:1:10`)
        expect(text).toMatch(/>\s+1 │ import \{ Link \}/)
        expect(text).toContain("^")
        expect(text).toContain("Check the module's exports")
        expect(text.match(/error BUNDLE-001/g)).toHaveLength(1)
        expect(text).not.toContain("BUNDLE-000")
    })

    it("shows an unresolved import's code, docs, location, code frame and registry hint", async () => {
        mkdirSync(path.join(appDir, "src"))
        writeFileSync(
            path.join(appDir, "src", "App.js"),
            [
                '// import ignored from "./missing"',
                'const label = "./missing"',
                'import missing from "./missing"',
                "export default missing",
            ].join("\n") + "\n"
        )
        steps.client = {
            output: 'Could not resolve "./missing" from "../../src/App.js"',
            code: 1,
        }
        expect(await runBuild()).toBe(1)
        const text = plain(stderr)
        expect(text).toContain("error BUNDLE-002")
        expect(text).toContain("errors/BUNDLE/BUNDLE-002.md")
        expect(text).toContain(`at ${path.join("src", "App.js")}:3:21`)
        expect(text).toMatch(/>\s+3 │ import missing from "\.\/missing"/)
        expect(text).toContain("^")
        expect(text).toContain("Check the import path and package.json _moduleAliases")
        expect(text).not.toContain("BUNDLE-000")
    })

    it("locates single-quoted, re-export and dynamic unresolved imports even after JSX apostrophes", async () => {
        mkdirSync(path.join(appDir, "src"))
        writeFileSync(
            path.join(appDir, "src", "Dynamic.js"),
            [
                "/* import commented from './gone' */",
                'const escaped = "quote: \\" // not a comment"',
                "export const Msg = () => <p>Don't break</p>",
                "export const load = () => import('./gone')",
            ].join("\n") + "\n"
        )
        steps.client = {
            output: 'Could not resolve "./gone" from "../../src/Dynamic.js"',
            code: 1,
        }
        expect(await runBuild()).toBe(1)
        const text = plain(stderr)
        expect(text).toContain("error BUNDLE-002")
        expect(text).toContain(`at ${path.join("src", "Dynamic.js")}:4:34`)
        expect(text).toMatch(/>\s+4 │ export const load = \(\) => import\('\.\/gone'\)/)
    })

    it("resolves Rollup relative paths rooted at catalyst-core when outside node_modules", async () => {
        mkdirSync(path.join(appDir, "src"))
        const appFile = path.join(appDir, "src", "Linked.js")
        writeFileSync(appFile, 'import nope from "./missing-linked"\nexport default nope\n')
        const catalystRoot = path.resolve(import.meta.dirname, "../..")
        const relFromCatalyst = path.relative(catalystRoot, appFile)
        steps.client = {
            output: `Could not resolve "./missing-linked" from "${relFromCatalyst}"`,
            code: 1,
        }
        expect(await runBuild()).toBe(1)
        const text = plain(stderr)
        expect(text).toContain("error BUNDLE-002")
        expect(text).toContain(`at ${path.join("src", "Linked.js")}:1:18`)
        expect(text).toMatch(/>\s+1 │ import nope from "\.\/missing-linked"/)
    })

    it("reports an uninstalled package as BUNDLE-002 with its location, code frame and install hint", async () => {
        mkdirSync(path.join(appDir, "src", "js", "containers", "Home"), { recursive: true })
        writeFileSync(
            path.join(appDir, "src", "js", "containers", "Home", "Home.js"),
            'import React from "react"\nimport foo from "not-a-real-pkg"\nexport default foo\n'
        )
        const output = [
            "✗ Build failed in 263ms",
            "error during build:",
            `[vite]: Rollup failed to resolve import "not-a-real-pkg" from "${appDir}/src/js/containers/Home/Home.js".`,
            "This is most likely unintended because it can break your application at runtime.",
            "    at viteLog (file:///abs/app/node_modules/vite/dist/node/chunks/dep.js:46345:15)",
            "",
        ].join("\n")
        steps.server = { output, code: 1 }
        steps.client = { output, code: 1 }

        expect(await runBuild()).toBe(1)
        const text = plain(stderr)
        expect(text).toContain("error BUNDLE-002  server + client bundle")
        expect(text).toContain("errors/BUNDLE/BUNDLE-002.md")
        expect(text).toContain(`at ${path.join("src", "js", "containers", "Home", "Home.js")}:2:17`)
        expect(text).toMatch(/>\s+2 │ import foo from "not-a-real-pkg"/)
        expect(text).toContain("npm install not-a-real-pkg")
        expect(text).not.toContain("BUNDLE-000")
    })

    it("prefers the specific import hint to the registry fallback", async () => {
        steps.client = { output: 'Failed to resolve import "@api/client" from "src/App.js"', code: 1 }
        expect(await runBuild()).toBe(1)
        expect(plain(stderr)).toContain("@api is not an alias in package.json _moduleAliases")
        expect(plain(stderr)).toContain("errors/BUNDLE/BUNDLE-002.md")
    })

    it("reports both bundles when only one bundle's error is recognised", async () => {
        steps.server = { output: "src/js/App.js:3:10: ERROR: Expected ';' but found 'x'\n", code: 1 }
        steps.client = { output: "something the patterns do not know\n", code: 1 }

        expect(await runBuild()).toBe(1)
        const text = plain(stderr)
        expect(text).toMatch(/Expected ';' but found 'x'/)
        expect(text).toMatch(/The client bundle failed/)
        expect(text).toMatch(/something the patterns do not know/)
        expect(text.match(/error BUNDLE-000/g)).toHaveLength(2)
        expect(text).toMatch(/Run with --verbose for the full bundler output/)
    })

    it("reports both bundles with codes on Vite 8 when only one bundle's error is recognised", async () => {
        toolchain.major = 8
        steps.server = { output: rolldownParseError, code: 1 }
        steps.client = { output: "something the patterns do not know\n", code: 1 }

        expect(await runBuild()).toBe(1)
        const text = plain(stderr)
        expect(text).toMatch(/Unexpected (?:token|end of file)/)
        expect(text).toMatch(/error BUNDLE-003/)
        expect(text).toMatch(/error BUNDLE-000.*production build/)
        expect(text).toMatch(/The client bundle failed/)
        expect(text).toMatch(/something the patterns do not know/)
        expect(text).toMatch(/Run with --verbose for the full bundler output/)
    })

    // Issue #665: on Vite 8 one source file with a very long expression ends the Rolldown
    // process by SIGILL. It prints nothing about why, so the report names the signal.
    describe("a bundle process ended by a signal", () => {
        const lines = "vite v8.4.3 building client environment for production...\ntransforming...\n"

        it("names the signal on Vite 8, with a hint, and still exits 1", async () => {
            toolchain.major = 8
            steps.client = { output: lines, code: 1, signal: "SIGILL" }

            expect(await runBuild()).toBe(1)
            const text = plain(stderr)
            expect(text).toMatch(/error BUNDLE-000.*production build/)
            expect(text).toMatch(/The client bundle process was stopped by signal SIGILL/)
            // diagnostic() wraps hints at 72 columns, so match across line breaks.
            expect(text).toMatch(/very\s+long\s+expression/)
            expect(text).toMatch(/Run with --verbose for the output\s+before it stopped/)
            expect(text).toMatch(/transforming\.\.\./)
            expect(text).not.toMatch(/The client bundle failed/)
        })

        it("names the signal for the server bundle too, and leaves out the --verbose hint under --verbose", async () => {
            toolchain.major = 8
            steps.server = { output: lines, code: 1, signal: "SIGSEGV" }

            expect(await runBuild(["--verbose"])).toBe(1)
            const text = plain(stderr)
            expect(text).toMatch(/The server bundle process was stopped by signal SIGSEGV/)
            expect(text).not.toMatch(/Run with --verbose/)
        })

        it("keeps the exit-code report when the child exits with a code on Vite 8", async () => {
            toolchain.major = 8
            steps.client = { output: lines, code: 1 }

            expect(await runBuild()).toBe(1)
            const text = plain(stderr)
            expect(text).toMatch(/The client bundle failed/)
            expect(text).not.toMatch(/stopped by signal/)
        })

        it("leaves Vite 6 as it was: no signal in the report", async () => {
            steps.client = { output: lines, code: 1, signal: "SIGILL" }

            expect(await runBuild()).toBe(1)
            const text = plain(stderr)
            expect(text).toMatch(/error BUNDLE-000.*production build/)
            expect(text).toMatch(/The client bundle failed/)
            expect(text).toMatch(/Run with --verbose for the full bundler output/)
            expect(text).not.toMatch(/SIGILL|stopped by signal|very\s+long\s+expression/)
        })
    })

    it("shows the tail of a failed offline manifest step", async () => {
        steps.manifest = {
            output: "TypeError: Cannot read properties of undefined\n    at generate (/app/gen.js:4:2)\n",
            code: 2,
        }

        expect(await runBuild()).toBe(2)
        const text = plain(stderr)
        expect(text).toMatch(/offline manifest failed/)
        expect(text).toMatch(/TypeError: Cannot read properties of undefined/)
        expect(text).not.toMatch(/Full output:/)
    })

    it("keeps the Vite 6 offline manifest report it had before Vite 8 support", async () => {
        const buildDir = path.join(appDir, "build")
        steps.client.run = () => mkdirSync(buildDir)
        steps.manifest = { output: "earlier child output\nError: boom in getRoutes\n", code: 2 }

        expect(await runBuild()).toBe(2)
        expect(existsSync(buildDir)).toBe(true)
        const text = plain(stderr)
        expect(text).toContain(
            "Generating the offline manifest failed: Generating the offline manifest failed with exit code 2"
        )
        expect(text).toContain("earlier child output")
        expect(text).not.toMatch(/PROCESS-003|OFFLINE_SNAPSHOTS_ENABLE/)
    })

    it("names the offline manifest cause and location once on Vite 8", async () => {
        const major = 8
        toolchain.major = major
        const buildDir = path.join(appDir, "build")
        steps.client.run = () => mkdirSync(buildDir)
        const routes = path.join(appDir, "routes.js")
        writeFileSync(routes, '\n\n\nthrow new Error("boom in getRoutes")\n')
        steps.manifest = {
            output: [
                "earlier child output",
                "Failed to generate Catalyst offline manifest: Error: boom in getRoutes",
                "    at generate (" + routes + ":4:2)",
            ].join("\n"),
            code: 2,
        }

        expect(await runBuild()).toBe(2)
        expect(existsSync(buildDir)).toBe(false)
        const text = plain(stderr)
        expect(text).toContain("error PROCESS-003  offline manifest")
        expect(text).toContain(getDocUrl("PROCESS-003"))
        expect(text.match(/Generating the offline manifest failed/g)).toHaveLength(1)
        expect(text).toContain("Error: boom in getRoutes")
        expect(text).toContain("at routes.js:4:2")
        expect(text.replace(/\s+/g, " ")).toContain("OFFLINE_SNAPSHOTS_ENABLE to false in config/config.json")
        expect(text).not.toContain("earlier child output")
        expect(text).not.toMatch(/Full output:/)
    })

    it("shows the manifest step's full output under --verbose", async () => {
        steps.manifest = {
            output: "TypeError: Cannot read properties of undefined\n    at generate (/app/gen.js:4:2)\n",
            code: 1,
        }

        expect(await runBuild(["--verbose"])).toBe(1)
        const text = plain(stderr)
        expect(text).toMatch(/Full output:/)
        expect(text).toMatch(/at generate \(\/app\/gen\.js:4:2\)/)
    })
})

describe("catalyst build from Vite 6 captures", () => {
    // Vite 6 reports what it did before Vite 8 support: missing exports (BUNDLE-001) and
    // unresolved imports (BUNDLE-002) are classified, everything else stays BUNDLE-000.
    // BUNDLE-003 and BUNDLE-004 exist only on Vite 8.
    it.each(bundlerCases)("keeps the report it had before Vite 8 support for $scenario", async (scenario) => {
        const output = loadBundlerFixture(6, scenario.scenario, appDir)
        steps.server = { output, code: 1 }
        steps.client = { output, code: 1 }

        expect(await runBuild()).toBe(1)
        const statusLines = plain(stderr)
            .split("\n")
            .filter((line) => line.startsWith("  error "))
        expect(statusLines.length).toBeGreaterThan(0)
        const expected =
            scenario.code === "BUNDLE-001" || scenario.code === "BUNDLE-002" ? scenario.code : "BUNDLE-000"
        for (const line of statusLines) expect(line).toMatch(new RegExp(`^ {2}error ${expected} `))
    })
})

describe.each([8] as const)("catalyst build from Vite %i captures", (major) => {
    it.each(bundlerCases)("shows one coded cause with a safe location for $scenario", async (scenario) => {
        toolchain.major = major
        const file = path.join(appDir, scenario.file)
        mkdirSync(path.dirname(file), { recursive: true })
        writeFileSync(file, scenario.source)
        const output = loadBundlerFixture(major, scenario.scenario, appDir)
        steps.server = { output, code: 1 }
        steps.client = { output, code: 1 }

        expect(await runBuild()).toBe(1)
        const text = plain(stderr)
        const statusLines = text.split("\n").filter((line) => line.startsWith("  error "))
        expect(statusLines).toEqual(["  error " + scenario.code + "  server + client bundle"])
        expect(text).toMatch(scenario.message)
        expect(text).toContain(getDocUrl(scenario.code))
        expect(text.replace(/\s+/g, " ")).toContain(getDefinition(scenario.code).suggestedAction)
        const at = text.split("\n").find((line) => line.startsWith("  at "))
        const line = typeof scenario.line === "object" ? scenario.line[major] : scenario.line
        if (line == null) expect(at).toBe("  at " + scenario.file)
        else {
            expect(at?.replace(/:\d+:\d+$/, ":" + line)).toBe("  at " + scenario.file + ":" + line)
            expect(at?.split(":")[1]).toBe(String(line))
            expect(text).toMatch(/>\s+\d+\s+│/)
        }
        if ("column" in scenario)
            expect(at).toBe("  at " + scenario.file + ":" + line + ":" + scenario.column[major])
        if ("install" in scenario) {
            expect(text.replace(/\s+/g, " ")).toContain("npm install " + scenario.install)
        } else expect(text).not.toContain("npm install")
        expect(text).not.toMatch(/Build failed with \d+ errors?:|(?:rollup|rolldown)Options\.external/)
        expect(text).not.toContain(appDir)
    })

    it("keeps the bundler's external-option text in verbose output only", async () => {
        toolchain.major = major
        steps.client = { output: loadBundlerFixture(major, "s02-unresolved-package", appDir), code: 1 }
        expect(await runBuild(["--verbose"])).toBe(1)
        const [summary, raw] = plain(stderr).split("Full output:")
        expect(summary).toContain("error BUNDLE-002")
        expect(summary).not.toMatch(/BUNDLE-000|(?:rollup|rolldown)Options\.external/)
        expect(raw).toMatch(/(?:rollup|rolldown)Options\.external/)
    })
})

describe("catalyst build toolchain", () => {
    const bundles = () => spawned.filter(({ args }) => args.includes("build"))

    // Vite's own config loader on both majors: a build of the same app gave the same files
    // with Vite 8's `native` loader and with its default one, so nothing asks for another.
    it.each([6, 8])("builds both bundles with the vite CLI of the app's own Vite %i", async (major) => {
        toolchain.major = major
        steps.server = { output: major === 8 ? rolldownParseError : esbuildParseError, code: 1 }

        expect(await runBuild()).toBe(1)
        expect(bundles()).toHaveLength(2)
        for (const { args } of bundles()) {
            expect(args[0]).toBe("/fake/vite/bin/vite.js")
            expect(args).not.toContain("--configLoader")
        }
    })

    // A fresh install without a declared vite, or an unsupported one, must stop the
    // command before it deletes the last good build.
    it("leaves the previous build alone and spawns nothing when the check of the app's Vite fails", async () => {
        const buildDir = path.join(appDir, "build")
        mkdirSync(buildDir)
        writeFileSync(path.join(buildDir, "stale.js"), "old")
        toolchain.failCheck = true

        expect(await runBuild()).toBe(1)
        expect(existsSync(path.join(buildDir, "stale.js"))).toBe(true)
        expect(spawned).toHaveLength(0)
    })

    it.each([6, 8])(
        "hands the bundles the environment they had before Vite 8 support, on Vite %i",
        async (major) => {
            toolchain.major = major
            steps.server = { output: major === 8 ? rolldownParseError : esbuildParseError, code: 1 }

            expect(await runBuild()).toBe(1)
            expect(bundles()).toHaveLength(2)
            for (const { env } of bundles()) {
                // The bundles read the major from the Vite they resolve: nothing is passed down.
                expect(env).not.toHaveProperty("CATALYST_VITE")
                expect(JSON.parse(env.filterKeys as string)).toEqual([
                    "src_path",
                    "NODE_ENV",
                    "VITE_BUILD_MODE",
                    "APPLICATION",
                ])
                // The module loader is registered through NODE_OPTIONS, and nothing else is.
                expect(env.NODE_OPTIONS).toMatch(/^--import data:text\/javascript,\S+$/)
            }
        }
    )

    // Issue #659: from a symlinked folder, Vite 8 keys the asset manifest by the real
    // path the bundler resolves. Vite 6 keeps the path the command was run from.
    it.each([
        ["linked", 6],
        ["real", 8],
    ] as const)(
        "hands the bundles the %s app path on Vite %i when run through a symlink",
        async (_, major) => {
            const link = path.join(tempDir, "link")
            symlinkSync(appDir, link, "dir")
            process.env.PWD = link
            toolchain.major = major
            steps.server = { output: major === 8 ? rolldownParseError : esbuildParseError, code: 1 }

            expect(await runBuild()).toBe(1)
            expect(bundles()).toHaveLength(2)
            for (const { env } of bundles()) expect(env.src_path).toBe(major === 8 ? appDir : link)
        }
    )

    it.each([6, 8])(
        "runs in the working directory on Windows, where PWD can be stale, on Vite %i",
        async (major) => {
            const restore = stubPlatform("win32")
            process.env.PWD = path.join(tempDir, "another-project")
            toolchain.major = major
            steps.server = { output: major === 8 ? rolldownParseError : esbuildParseError, code: 1 }
            try {
                expect(await runBuild()).toBe(1)
            } finally {
                restore()
            }
            expect(bundles()).toHaveLength(2)
            for (const { env } of bundles()) expect(env.src_path).toBe(appDir)
        }
    )

    // Recorded, not endorsed: every KEY=value argument replaces the environment's
    // value, and this is what 1.3.3 does on Vite 6. Vite 8 treats it the same.
    it.each([6, 8])(
        "lets a NODE_OPTIONS argument replace the loader registration on Vite %i",
        async (major) => {
            toolchain.major = major
            steps.server = { output: major === 8 ? rolldownParseError : esbuildParseError, code: 1 }

            expect(await runBuild(["NODE_OPTIONS=--no-warnings"])).toBe(1)
            expect(bundles()).toHaveLength(2)
            for (const { env } of bundles()) expect(env.NODE_OPTIONS).toBe("--no-warnings")
        }
    )

    it("names Vite 8 in the header on Vite 8 only", async () => {
        steps.server = { output: esbuildParseError, code: 1 }
        expect(await runBuild()).toBe(1)
        expect(plain(stdout)).not.toMatch(/vite 8/)

        stdout = ""
        toolchain.major = 8
        steps.server = { output: rolldownParseError, code: 1 }
        expect(await runBuild()).toBe(1)
        expect(plain(stdout)).toMatch(/production, vite 8/)
    })
})

describe("catalyst build failure reporting", () => {
    it("reports one cause once when it broke both bundles", async () => {
        steps.server = { output: esbuildParseError, code: 1 }
        steps.client = { output: esbuildParseError, code: 1 }

        expect(await runBuild()).toBe(1)
        const text = plain(stderr)
        expect(text.match(/Unexpected end of file/g)).toHaveLength(1)
        expect(text).toMatch(/server \+ client bundle/)
        expect(plain(stdout)).toMatch(/✗ Build failed/)
    })

    it("adds the registry code and the bundlers' full output under --verbose", async () => {
        steps.client = { output: "something the patterns do not know\n", code: 4 }

        expect(await runBuild(["--verbose"])).toBe(4)
        const text = plain(stderr)
        expect(text).toMatch(/The client bundle failed/)
        expect(text).toMatch(/Full output:/)
        expect(text).toMatch(/\[client\]/)
        expect(text).not.toMatch(/Run with --verbose/)
    })

    it("reports Vite's error during build block once for both bundles, with app paths shortened", async () => {
        const output = [
            "✗ Build failed in 263ms",
            "error during build:",
            `[vite]: Rollup failed to resolve import "not-a-real-pkg" from "${appDir}/src/js/containers/Home/Home.js".`,
            "This is most likely unintended because it can break your application at runtime.",
            "    at viteLog (file:///abs/app/node_modules/vite/dist/node/chunks/dep.js:46345:15)",
            "",
        ].join("\n")
        steps.server = { output, code: 1 }
        steps.client = { output, code: 1 }

        expect(await runBuild()).toBe(1)
        const text = plain(stderr)
        expect(text.match(/Rollup failed to resolve import/g)).toHaveLength(1)
        expect(text).toMatch(/server \+ client bundle/)
        expect(text).toContain('from "src/js/containers/Home/Home.js"')
        expect(text).not.toContain(appDir)
        expect(text).toMatch(/This is most likely unintended/)
        expect(text).toMatch(/npm install not-a-real-pkg/)
        expect(text).not.toMatch(/at viteLog/)
    })

    it.each([
        [6, "BUNDLE-000  ·  " + getDocUrl("BUNDLE-000")],
        [8, ""],
    ])("labels the Vite %i verbose bundler output as before", async (major, label) => {
        toolchain.major = major
        steps.client = { output: "something the patterns do not know\n", code: 1 }

        expect(await runBuild(["--verbose"])).toBe(1)
        const lines = plain(stderr).split("\n")
        const full = lines.findIndex((line) => line.trim() === "Full output:")
        expect(full).toBeGreaterThan(0)
        // Vite 6 keeps the label line above the raw output; Vite 8 has none.
        expect(lines[full - 1].trim()).toBe(label)
    })

    it("keeps an unknown Rolldown error intact under BUNDLE-000, using the mined hint", async () => {
        toolchain.major = 8
        const message = '[FUTURE_ERROR] During setup: Failed to resolve import "missing-package"'
        steps.client = { output: "error during build:\nBuild failed with 1 error:\n" + message, code: 1 }

        expect(await runBuild()).toBe(1)
        const text = plain(stderr)
        expect(text).toContain("error BUNDLE-000  client bundle")
        expect(text).toContain(message)
        expect(text).toContain(getDocUrl("BUNDLE-000"))
        expect(text).toContain("npm install missing-package.")
    })

    it("includes the environment under --debug", async () => {
        steps.server = { output: "unknown failure\n", code: 1 }

        expect(await runBuild(["--debug"])).toBe(1)
        expect(plain(stderr)).toContain(process.version)
    })

    it("exits 1 rather than crashing when a bundler cannot be spawned", async () => {
        steps.server = {
            output: "",
            code: 0,
            spawnError: Object.assign(new Error("spawn node ENOENT"), { code: "ENOENT" }),
        }

        expect(await runBuild()).toBe(1)
        // The spawn error carries the step's label, so the report names the bundle.
        expect(plain(stderr)).toMatch(/The server bundle failed/)
    })
})

describe("catalyst build failures on Vite 8", () => {
    beforeEach(() => {
        toolchain.major = 8
    })

    it("kills and waits for the manifest child on a bundle-only failure, without publishing", async () => {
        const buildDir = path.join(appDir, "build")
        steps.server.run = () => mkdirSync(buildDir)
        steps.client = { output: "unrecognised client error\n", code: 4 }
        steps.manifest.wait = new Promise(() => {})

        expect(await runBuild()).toBe(4)
        expect(lifecycle.slice(-2)).toEqual(["manifest:kill", "manifest:close"])
        expect(plain(stderr)).toContain("The client bundle failed")
        expect(plain(stderr)).toContain("│ unrecognised client error")
        expect(plain(stdout)).not.toContain("Generating offline manifest")
        expect(plain(stderr)).not.toContain("offline manifest")
        expect(existsSync(buildDir)).toBe(false)
    })

    it("holds an early manifest failure until the bundles settle and only reports the bundle failure", async () => {
        let finishServer: () => void = () => {}
        steps.server.wait = new Promise((resolve) => (finishServer = resolve))
        steps.server.run = () => mkdirSync(path.join(appDir, "build"))
        steps.client = { output: "client failure\n", code: 4 }
        steps.manifest = { output: "manifest failure\n", code: 2 }
        const built = runBuild()
        try {
            await vi.waitFor(() => expect(lifecycle).toContain("manifest:close"))
            expect(lifecycle).not.toContain("server:close")
            expect(stderr).toBe("")
        } finally {
            finishServer()
        }
        expect(await built).toBe(4)
        expect(plain(stderr)).toContain("client failure")
        expect(plain(stderr)).not.toContain("manifest failure")
        expect(lifecycle).not.toContain("manifest:kill")
        expect(existsSync(path.join(appDir, "build"))).toBe(false)
    })

    it.each([".", "..", "../outside", "linked/output"])(
        "does not clean unsafe output path %s",
        async (outDir) => {
            const outside = path.join(tempDir, "outside")
            const keep = path.join(outside, "output", "keep.js")
            mkdirSync(path.dirname(keep), { recursive: true })
            writeFileSync(keep, "keep")
            symlinkSync(outside, path.join(appDir, "linked"), "dir")
            steps.client = { output: "client failure\n", code: 4 }

            expect(await runBuild(["BUILD_OUTPUT_PATH=" + outDir])).toBe(4)
            expect(existsSync(path.join(appDir, "package.json"))).toBe(true)
            expect(readFileSync(keep, "utf8")).toBe("keep")
            expect(plain(stdout)).not.toContain("Cleaned previous output")
        }
    )
})

async function runSuccessfulBuild(argv: string[] = []) {
    void runBuild(argv)
    await vi.waitFor(() => expect(plain(stdout)).toMatch(/Built in/))
    return plain(stdout)
}

function disableOfflineSnapshots() {
    writeFileSync(
        path.join(appDir, "config/config.json"),
        JSON.stringify({ OFFLINE_SNAPSHOTS_ENABLE: false })
    )
}

describe("catalyst build success output", () => {
    it("cleans the previous output, surfaces bundle warnings, and lists the assets", async () => {
        disableOfflineSnapshots()
        const buildDir = path.join(appDir, "build")
        mkdirSync(buildDir)
        writeFileSync(path.join(buildDir, "stale.js"), "old")

        steps.client = {
            output: [
                "vite v5 building for production...",
                "(!) Some chunks are larger than 500 kB after minification.",
                "(!) Some chunks are larger than 500 kB after minification.",
                "✓ built in 1.2s",
            ].join("\n"),
            code: 0,
        }
        steps.server = { output: "[plugin vite:reporter] dynamic import will not move module\n", code: 0 }
        steps.client.run = () => {
            mkdirSync(path.join(buildDir, "public", "client"), { recursive: true })
            mkdirSync(path.join(buildDir, "server"), { recursive: true })
            for (let i = 0; i < 13; i++) {
                writeFileSync(
                    path.join(buildDir, "public", "client", `chunk-${i}.js`),
                    "x".repeat(100 * (i + 1))
                )
            }
            writeFileSync(path.join(buildDir, "public", "client", "main.css"), "body{}".repeat(500))
            writeFileSync(path.join(buildDir, "public", "client", "readme.txt"), "not an asset")
            writeFileSync(path.join(buildDir, "server", "index.js"), "export default 1")
        }

        const text = await runSuccessfulBuild()
        expect(text).toMatch(/Cleaned previous output/)
        expect(existsSync(path.join(buildDir, "stale.js"))).toBe(false)
        expect(text.match(/client Some chunks are larger than 500 kB/g)).toHaveLength(1)
        expect(text).toMatch(/server \[plugin vite:reporter\] dynamic import will not move module/)
        expect(plain(stderr)).toBe("")

        expect(text).toMatch(/Client {2}build\//)
        // Largest first, capped at twelve rows.
        expect(text).toMatch(/├ public\/client\/main\.css\s+2\.9 kB\s+\d+ B gzip/)
        expect(text).toMatch(/and 2 more/)
        expect(text).not.toMatch(/readme\.txt/)
        expect(text).toMatch(/Server {2}build\/server\/ {2}1 file, 16 B/)
        expect(text).toMatch(/Run catalyst serve to start the production server/)
    })

    it("closes the table on its last row", async () => {
        disableOfflineSnapshots()
        steps.client.run = () => {
            mkdirSync(path.join(appDir, "build", "server"), { recursive: true })
            writeFileSync(path.join(appDir, "build", "app.js"), "console.log(1)")
            writeFileSync(path.join(appDir, "build", "server", "a.js"), "1")
            writeFileSync(path.join(appDir, "build", "server", "b.js"), "2")
        }
        const text = await runSuccessfulBuild()
        expect(text).toMatch(/└ app\.js/)
        expect(text).toMatch(/2 files, 2 B/)
        expect(text).not.toMatch(/Cleaned previous output/)
    })

    it.each([6, 8])("skips the manifest when config disables offline snapshots on Vite %i", async (major) => {
        toolchain.major = major
        disableOfflineSnapshots()
        const text = await runSuccessfulBuild()
        expect(text).toContain("Skipped offline manifest (OFFLINE_SNAPSHOTS_ENABLE is false)")
        expect(spawned).toHaveLength(2)
        expect(text).not.toMatch(/Client {2}/)
    })
})

describe("catalyst build compatibility on Vite 6", () => {
    it("starts the plain manifest child after both bundles settle and times that step", async () => {
        let now = 0
        vi.spyOn(Date, "now").mockImplementation(() => now)
        let finishServer: () => void = () => {}
        steps.server.wait = new Promise((resolve) => (finishServer = resolve))
        steps.manifest.run = () => (now = 2000 + 505)

        const built = runSuccessfulBuild()
        try {
            await vi.waitFor(() => expect(lifecycle).toContain("client:close"))
            expect(lifecycle).not.toContain("manifest:spawn")
        } finally {
            now = 2000
            finishServer()
        }
        const text = await built
        expect(lifecycle.indexOf("manifest:spawn")).toBeGreaterThan(lifecycle.indexOf("server:close"))
        expect(spawned[2].stdio).toEqual(["inherit", "pipe", "pipe"])
        expect(text).toMatch(/Generated offline manifest {2}505ms/)
    })

    it("does not start the manifest or remove partial output when a bundle fails", async () => {
        const partial = path.join(appDir, "build", "server.js")
        steps.server.run = () => {
            mkdirSync(path.dirname(partial))
            writeFileSync(partial, "server files")
        }
        steps.client = { output: "client failure\n", code: 4 }

        expect(await runBuild()).toBe(4)
        expect(readFileSync(partial, "utf8")).toBe("server files")
        expect(spawned).toHaveLength(2)
    })

    it.each(["CLI", "env"])("cleans the config folder only with a %s output override", async (source) => {
        const configDir = path.join(appDir, "build")
        const overrideDir = path.join(appDir, "outX")
        mkdirSync(configDir)
        mkdirSync(overrideDir)
        writeFileSync(path.join(configDir, "stale.js"), "old")
        writeFileSync(path.join(overrideDir, "keep.js"), "not cleaned")
        const args = source === "CLI" ? ["BUILD_OUTPUT_PATH=outX"] : []
        if (source === "env") vi.stubEnv("BUILD_OUTPUT_PATH", "outX")

        const text = await runSuccessfulBuild(args)
        expect(text).toContain("Cleaned previous output")
        expect(text).not.toContain("Client  outX/")
        expect(existsSync(configDir)).toBe(false)
        expect(existsSync(path.join(overrideDir, "keep.js"))).toBe(true)
        for (const { env } of spawned) {
            expect(env.BUILD_OUTPUT_PATH).toBe("outX")
            expect(JSON.parse(env.filterKeys as string).includes("BUILD_OUTPUT_PATH")).toBe(source === "CLI")
        }
    })
})

describe("catalyst build success on Vite 8", () => {
    beforeEach(() => {
        toolchain.major = 8
    })

    it("collects the manifest concurrently but publishes only after both bundles, in the child's directory", async () => {
        const buildDir = path.join(appDir, "reported-by-child")
        const routes = [{ pattern: "/about", regex: "^/about(?:/.*)?$" }]
        const manifestFile = path.join(buildDir, "catalyst-offline-manifest.json")
        let now = 0
        vi.spyOn(Date, "now").mockImplementation(() => now)
        let finishBundles: () => void = () => {}
        steps.server.wait = steps.client.wait = new Promise((resolve) => (finishBundles = resolve))
        steps.manifest.message = { type: "offline-manifest", buildDir, routes }
        steps.manifest.run = () => (now = 505)

        const built = runSuccessfulBuild()
        try {
            await vi.waitFor(() => expect(lifecycle).toContain("manifest:close"))
            expect(lifecycle).toEqual(["server:spawn", "client:spawn", "manifest:spawn", "manifest:close"])
            expect(spawned[2].stdio).toEqual(["inherit", "pipe", "pipe", "ipc"])
            expect(existsSync(manifestFile)).toBe(false)
        } finally {
            now = 2000
            finishBundles()
        }
        const text = await built
        expect(text).not.toMatch(/Client {2}/)
        expect(text).toMatch(/Built client and server bundles/)
        expect(text).toMatch(/Generating offline manifest/)
        expect(text).toMatch(/Generated offline manifest {2}505ms/)
        expect(JSON.parse(readFileSync(manifestFile, "utf8")).routes).toEqual(routes)
        expect(existsSync(path.join(buildDir, "catalyst-sw.js"))).toBe(true)
    })

    it("uses the BUILD_OUTPUT_PATH argument for the clean, children, and asset table", async () => {
        vi.stubEnv("BUILD_OUTPUT_PATH", "from-env")
        const defaultDir = path.join(appDir, "build")
        const buildDir = path.join(appDir, "outX")
        mkdirSync(defaultDir)
        mkdirSync(buildDir)
        writeFileSync(path.join(defaultDir, "keep.js"), "leave alone")
        writeFileSync(path.join(buildDir, "stale.js"), "old")
        steps.client.run = () => {
            mkdirSync(buildDir, { recursive: true })
            writeFileSync(path.join(buildDir, "app.js"), "console.log(1)")
        }

        const text = await runSuccessfulBuild(["BUILD_OUTPUT_PATH=outX"])
        expect(text).toContain("Cleaned previous output")
        expect(text).toMatch(/Client {2}outX\//)
        expect(text).toContain("app.js")
        expect(text).not.toContain("stale.js")
        expect(existsSync(path.join(buildDir, "stale.js"))).toBe(false)
        expect(existsSync(path.join(defaultDir, "keep.js"))).toBe(true)
        expect(existsSync(path.join(buildDir, "catalyst-offline-manifest.json"))).toBe(true)
        expect(spawned.map(({ env }) => env.BUILD_OUTPUT_PATH)).toEqual(["outX", "outX", "outX"])
    })
})

describe("catalyst build manifest failures on Vite 8", () => {
    beforeEach(() => {
        toolchain.major = 8
    })

    it("reports the original manifest spawn error after close", async () => {
        const spawnError = Object.assign(new Error("spawn node ENOENT"), { code: "ENOENT" })
        steps.manifest = { output: "", code: 0, spawnError }

        expect(await runBuild()).toBe(1)
        expect(lifecycle).toContain("manifest:close")
        expect(spawnError).toMatchObject({ code: "ENOENT", label: "Offline manifest step", output: "" })
        const text = plain(stderr)
        expect(text).toContain("error PROCESS-003  offline manifest")
        expect(text).toContain("spawn node ENOENT")
    })

    it.each([
        {
            message: { type: "progress" },
            output: "",
            detail: "Offline manifest step exited without a result",
        },
        {
            message: { type: "offline-manifest", routes: {} },
            output: "No route list was returned\n",
            detail: "No route list was returned",
        },
    ])("rejects exit 0 without a usable manifest ($message.type)", async ({ message, output, detail }) => {
        const buildDir = path.join(appDir, "build")
        steps.client.run = () => mkdirSync(buildDir)
        steps.manifest = {
            output,
            code: 0,
            // Simulate an untrusted IPC payload, not the mock's default valid result.
            message: { buildDir, ...message } as unknown as Step["message"],
        }

        expect(await runBuild()).toBe(1)
        const text = plain(stderr)
        expect(text).toContain("error PROCESS-003  offline manifest")
        expect(text).toContain(detail)
        expect(existsSync(buildDir)).toBe(false)
    })

    it("writes the manifest child's complete transcript to stderr under --verbose", async () => {
        const output = [
            "Loading app routes",
            "Failed to generate Catalyst offline manifest: Error: boom in getRoutes",
            `    at getRoutes (${appDir}/src/js/routes/utils.js:4:2)`,
        ]
        steps.manifest = { output: output.join("\n") + "\n", code: 1 }

        expect(await runBuild(["--verbose"])).toBe(1)
        const [summary, full] = plain(stderr).split("  Full output:\n")
        expect(summary).toContain("error PROCESS-003  offline manifest")
        expect(summary).toContain("Error: boom in getRoutes")
        expect(summary).not.toContain(output[0])
        expect(summary.trimEnd().split("\n").at(-1)).toBe(`  PROCESS-003  ·  ${getDocUrl("PROCESS-003")}`)
        expect(full).toBe(output.map((line) => `  │ ${line}`).join("\n") + "\n\n")
    })
})
