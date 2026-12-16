import { EventEmitter } from "node:events"
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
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
// Each spawned step in order, with the env it was given.
let spawned: { name: string; env: Record<string, string> }[] = []
const steps: Record<"server" | "client" | "manifest", Step> = {
    server: { output: "", code: 0 },
    client: { output: "", code: 0 },
    manifest: { output: "", code: 0 },
}

vi.mock("child_process", async (importOriginal) => {
    const actual = await importOriginal<typeof import("child_process")>()
    const spawn = (_cmd: string, args: string[], options: { env: Record<string, string> }) => {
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
        spawned.push({ name, env: options.env })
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
    steps.manifest.run = () => writeManifest([])
    spawned = []
})

// What the real manifest step leaves for the build to read.
function writeManifest(routes: object[]) {
    mkdirSync(path.join(appDir, "build"), { recursive: true })
    writeFileSync(path.join(appDir, "build", "catalyst-offline-manifest.json"), JSON.stringify({ routes }))
}

afterEach(() => {
    vi.restoreAllMocks()
    process.argv = originalArgv
    process.env.PWD = originalPwd
    rmSync(appDir, { recursive: true, force: true })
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
        expect(text).toContain("at src/Header.js:1:10")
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
        expect(text).toContain("at src/App.js:3:21")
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
        expect(text).toContain("at src/Dynamic.js:4:34")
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
        expect(text).toContain("at src/Linked.js:1:18")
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
        expect(text).toContain("at src/js/containers/Home/Home.js:2:17")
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

describe("catalyst build failure reporting", () => {
    it("reports one cause once when it broke both bundles", async () => {
        const error = "src/js/App.js:3:10: ERROR: Expected ';' but found 'x'\n"
        steps.server = { output: error, code: 1 }
        steps.client = { output: error, code: 1 }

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
        steps.server = { output: "[plugin vite:reporter] dynamic import will not move module\n", code: 0 }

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
        steps.client = {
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

    it("gives the client bundle the offline route count from the manifest", async () => {
        steps.manifest.run = () => writeManifest([{ pattern: "/", regex: "^/$" }])
        await runSuccessfulBuild()
        const names = spawned.map((step) => step.name)
        expect(names.indexOf("manifest")).toBeLessThan(names.indexOf("client"))
        expect(spawned.find((step) => step.name === "client")?.env.CATALYST_OFFLINE_ROUTE_COUNT).toBe("1")
    })

    it("prints no asset table when the build wrote nothing", async () => {
        const text = await runSuccessfulBuild()
        expect(text).not.toMatch(/Client {2}/)
        expect(text).toMatch(/Built client and server bundles/)
        expect(text).toMatch(/Generated offline manifest/)
    })
})
