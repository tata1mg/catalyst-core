import { EventEmitter } from "node:events"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import path from "node:path"
import { PassThrough } from "node:stream"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type themeModule from "../../src/cli/theme.js"

// Required, the way build.js itself loads it, so v8 coverage sees one copy.
const theme: typeof themeModule = createRequire(import.meta.url)("../../src/cli/theme.js")

// build.js runs on import, so each test re-imports it against a throwaway app
// with the preflight stubbed and spawn faked: every step "runs" by printing
// the given output and exiting with the given code.
vi.mock("../../src/scripts/preflight.js", () => ({
    runStaticPreflightOrExit: () => {},
    writeBuildInfo: () => {},
}))

// `spawnError` makes the step fail to start at all; `run` stands in for what
// the step writes to disk.
type Step = { output: string; code: number; spawnError?: Error; run?: () => void }
const steps: Record<"server" | "client" | "manifest", Step> = {
    server: { output: "", code: 0 },
    client: { output: "", code: 0 },
    manifest: { output: "", code: 0 },
}

// Every spawn the build makes, in order: the vite CLI arguments and the env.
const spawned = vi.hoisted(() => [] as { args: string[]; env: Record<string, string | undefined> }[])

vi.mock("child_process", async (importOriginal) => {
    const actual = await importOriginal<typeof import("child_process")>()
    const spawn = (
        _cmd: string,
        args: string[],
        options: { env?: Record<string, string | undefined> } = {}
    ) => {
        spawned.push({ args, env: options.env || {} })
        const name = args.includes("--ssr")
            ? "server"
            : args.some((arg) => arg.includes("generateOfflineManifest"))
              ? "manifest"
              : "client"
        const child = Object.assign(new EventEmitter(), {
            stdout: new PassThrough(),
            stderr: new PassThrough(),
        })
        const step = steps[name]
        setImmediate(() => {
            if (step.spawnError) return child.emit("error", step.spawnError)
            step.run?.()
            child.stderr.write(step.output)
            setImmediate(() => child.emit("close", step.code))
        })
        return child
    }
    return { ...actual, default: { ...actual, spawn }, spawn }
})

const plain = (text: string) => text.replace(theme.ANSI, "")

// The shape esbuild prints (default Vite 6 toolchain): 0-based column.
const esbuildParseError = "src/js/App.js:3:10: ERROR: Expected ';' but found 'x'\n"

// The shape Vite 8 (opt-in, --vite8) prints when Rolldown fails to parse a
// file: 1-based column in the code frame.
const rolldownParseError = [
    "error during build:",
    "Build failed with 1 error:",
    "",
    "[PARSE_ERROR] Expected ';' but found 'x'",
    "    ╭─[ src/js/App.js:3:10 ]",
    "",
].join("\n")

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
    appDir = mkdtempSync(path.join(tmpdir(), "catalyst-build-"))
    mkdirSync(path.join(appDir, "config"))
    writeFileSync(path.join(appDir, "config", "config.json"), JSON.stringify({ BUILD_OUTPUT_PATH: "build" }))
    writeFileSync(path.join(appDir, "package.json"), JSON.stringify({ name: "fixture-app" }))
    process.env.PWD = appDir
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
})

afterEach(() => {
    vi.restoreAllMocks()
    process.argv = originalArgv
    process.env.PWD = originalPwd
    rmSync(appDir, { recursive: true, force: true })
})

describe("catalyst build failure output", () => {
    it("reports both bundles when only one bundle's error is recognised", async () => {
        steps.server = { output: esbuildParseError, code: 1 }
        steps.client = { output: "something the patterns do not know\n", code: 1 }

        expect(await runBuild()).toBe(1)
        const text = plain(stderr)
        expect(text).toMatch(/Expected ';' but found 'x'/)
        expect(text).toMatch(/The client bundle failed/)
        expect(text).toMatch(/something the patterns do not know/)
        expect(text).toMatch(/Run with --verbose for the full bundler output/)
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

describe("catalyst build error columns per toolchain", () => {
    // The caret is 1-based: esbuild's 0-based column moves by one, Rolldown's does not.
    it("shows esbuild's column + 1 on the default toolchain", async () => {
        steps.server = { output: esbuildParseError, code: 1 }

        expect(await runBuild()).toBe(1)
        expect(plain(stderr)).toMatch(/\bat\s+\S*App\.js:3:11/)
    })

    it("shows Rolldown's column as-is with --vite8", async () => {
        steps.server = { output: rolldownParseError, code: 1 }

        expect(await runBuild(["--vite8"])).toBe(1)
        const text = plain(stderr)
        expect(text).toMatch(/Expected ';' but found 'x'/)
        expect(text).toMatch(/\bat\s+\S*App\.js:3:10/)
    })

    it("does not read Rolldown's report on the default toolchain", async () => {
        steps.server = { output: rolldownParseError, code: 1 }

        expect(await runBuild()).toBe(1)
        // Vite 6 never prints this shape; it falls back to the raw report, as on main.
        const text = plain(stderr)
        expect(text).toMatch(/Build failed with 1 error:/)
        expect(text).not.toMatch(/\bat\s+\S*App\.js:3/)
    })
})

describe("catalyst build toolchain", () => {
    const bundles = () => spawned.filter(({ args }) => args.includes("build"))
    const filterKeys = (env: Record<string, string | undefined>) => JSON.parse(env.filterKeys || "[]")

    it("runs both bundles on Vite 6 by default, with Vite's default config loader", async () => {
        steps.server = { output: esbuildParseError, code: 1 }

        expect(await runBuild()).toBe(1)
        expect(bundles()).toHaveLength(2)
        for (const { args, env } of bundles()) {
            expect(args).not.toContain("--configLoader")
            // Absent, as in a run before the opt-in existed, even when a CATALYST_VITE=8 argument asked for it.
            expect(env.CATALYST_VITE).toBeUndefined()
            // A CATALYST_VITE key in config.json must not reach the bundles.
            expect(filterKeys(env)).toEqual(expect.arrayContaining(["CATALYST_VITE"]))
        }
        expect(plain(stdout)).not.toMatch(/vite 8/)
    })

    it("keeps a build without --vite8 off a CATALYST_VITE=8 exported in the shell", async () => {
        // The flag is the only switch. The children get a blank CATALYST_VITE, so
        // the node loader sends none of their imports to the Vite 8 aliases.
        vi.stubEnv("CATALYST_VITE", "8")
        try {
            steps.server = { output: esbuildParseError, code: 1 }

            expect(await runBuild()).toBe(1)
            expect(bundles()).toHaveLength(2)
            for (const { args, env } of bundles()) {
                expect(args).not.toContain("--configLoader")
                expect(env.CATALYST_VITE).toBeUndefined()
            }
            expect(plain(stdout)).not.toMatch(/vite 8/)
        } finally {
            vi.unstubAllEnvs()
        }
    })

    it("keeps a build without --vite8 off a CATALYST_VITE=8 argument", async () => {
        // The commands read KEY=value arguments as environment overrides; this one cannot pick the toolchain.
        steps.server = { output: esbuildParseError, code: 1 }

        expect(await runBuild(["CATALYST_VITE=8"])).toBe(1)
        expect(bundles()).toHaveLength(2)
        for (const { args, env } of bundles()) {
            expect(args).not.toContain("--configLoader")
            expect(env.CATALYST_VITE).toBeUndefined()
        }
        expect(plain(stdout)).not.toMatch(/vite 8/)
    })

    it("registers the module loader through NODE_OPTIONS, and nothing else, in a default build", async () => {
        steps.server = { output: esbuildParseError, code: 1 }

        expect(await runBuild()).toBe(1)
        for (const { env } of bundles())
            expect(env.NODE_OPTIONS).toMatch(/^--import data:text\/javascript,\S+$/)
    })

    // Every KEY=value argument replaces the environment's value. With the
    // loader gone, a Vite 8 run would hand its plugins catalyst-core's Vite 6.
    // The registration goes first, so a --import preload the user adds runs through it.
    it("keeps the module loader first under --vite8 when a NODE_OPTIONS argument is given", async () => {
        steps.server = { output: rolldownParseError, code: 1 }

        expect(await runBuild(["--vite8", "NODE_OPTIONS=--no-warnings"])).toBe(1)
        expect(bundles()).toHaveLength(2)
        for (const { env } of bundles()) {
            expect(env.NODE_OPTIONS).toMatch(/^--import data:text\/javascript,\S+ --no-warnings$/)
        }
    })

    // arrayToObject stops at a second "=", and the usual value has one.
    it("keeps the whole of a NODE_OPTIONS argument under --vite8, whatever it contains", async () => {
        steps.server = { output: rolldownParseError, code: 1 }

        expect(await runBuild(["--vite8", "NODE_OPTIONS=--max-old-space-size=4096"])).toBe(1)
        for (const { env } of bundles()) {
            expect(env.NODE_OPTIONS).toMatch(/^--import data:text\/javascript,\S+ --max-old-space-size=4096$/)
        }
    })

    // Recorded, not endorsed: this is what 1.3.3 does and a default build keeps
    // it, because only a Vite 8 run cannot do without the loader.
    it("leaves a default build's NODE_OPTIONS argument as 1.3.3 treats it: it replaces the loader registration", async () => {
        steps.server = { output: esbuildParseError, code: 1 }

        expect(await runBuild(["NODE_OPTIONS=--no-warnings"])).toBe(1)
        for (const { env } of bundles()) expect(env.NODE_OPTIONS).toBe("--no-warnings")
    })

    it("adds nothing after the loader registration for an empty NODE_OPTIONS argument under --vite8", async () => {
        steps.server = { output: rolldownParseError, code: 1 }

        expect(await runBuild(["--vite8", "NODE_OPTIONS="])).toBe(1)
        for (const { env } of bundles())
            expect(env.NODE_OPTIONS).toMatch(/^--import data:text\/javascript,\S+$/)
    })

    it("gives the last NODE_OPTIONS argument, as the other KEY=value arguments do", async () => {
        steps.server = { output: rolldownParseError, code: 1 }

        expect(
            await runBuild(["--vite8", "NODE_OPTIONS=--no-deprecation", "NODE_OPTIONS=--no-warnings"])
        ).toBe(1)
        for (const { env } of bundles()) {
            expect(env.NODE_OPTIONS).toMatch(/^--import data:text\/javascript,\S+ --no-warnings$/)
        }
    })

    it("runs both bundles on the Vite 8 alias with the native config loader under --vite8", async () => {
        steps.server = { output: rolldownParseError, code: 1 }

        expect(await runBuild(["--vite8"])).toBe(1)
        expect(bundles()).toHaveLength(2)
        for (const { args, env } of bundles()) {
            const viteFolder = path.join(path.dirname(args[0]), "..")
            expect(path.basename(viteFolder)).toBe("catalyst-vite8")
            expect(JSON.parse(readFileSync(path.join(viteFolder, "package.json"), "utf8")).version).toMatch(
                /^8\./
            )
            expect(args.slice(-2)).toEqual(["--configLoader", "native"])
            expect(env.CATALYST_VITE).toBe("8")
            expect(filterKeys(env)).toEqual(expect.arrayContaining(["CATALYST_VITE"]))
        }
        expect(plain(stdout)).toMatch(/production, vite 8/)
    })
})

describe("catalyst build failure reporting", () => {
    it("reports one cause once when it broke both bundles", async () => {
        steps.server = { output: esbuildParseError, code: 1 }
        steps.client = { output: esbuildParseError, code: 1 }

        expect(await runBuild()).toBe(1)
        const text = plain(stderr)
        expect(text.match(/Expected ';' but found 'x'/g)).toHaveLength(1)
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

describe("catalyst build success output", () => {
    async function runSuccessfulBuild(argv: string[] = []) {
        void runBuild(argv)
        await vi.waitFor(() => expect(plain(stdout)).toMatch(/Built in/))
        return plain(stdout)
    }

    it("cleans the previous output, surfaces bundle warnings, and lists the assets", async () => {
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
        // The manifest step runs after the bundles, so it stands in for
        // what they wrote.
        steps.manifest = {
            output: "",
            code: 0,
            run: () => {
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
            },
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

    it("closes the table on its last row and skips it when nothing was produced", async () => {
        steps.manifest = {
            output: "",
            code: 0,
            run: () => {
                mkdirSync(path.join(appDir, "build", "server"), { recursive: true })
                writeFileSync(path.join(appDir, "build", "app.js"), "console.log(1)")
                writeFileSync(path.join(appDir, "build", "server", "a.js"), "1")
                writeFileSync(path.join(appDir, "build", "server", "b.js"), "2")
            },
        }
        const text = await runSuccessfulBuild()
        expect(text).toMatch(/└ app\.js/)
        expect(text).toMatch(/2 files, 2 B/)
        expect(text).not.toMatch(/Cleaned previous output/)
    })

    it("prints no asset table when the build wrote nothing", async () => {
        const text = await runSuccessfulBuild()
        expect(text).not.toMatch(/Client {2}/)
        expect(text).toMatch(/Built client and server bundles/)
        expect(text).toMatch(/Generated offline manifest/)
    })
})
