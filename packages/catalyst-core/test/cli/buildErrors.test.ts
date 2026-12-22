import { createRequire } from "module"
import { describe, expect, it } from "vitest"
import { bundleActionFor, bundleCodeFor } from "../../src/cli/bundleCode.mjs"
import { ERROR_CODES, getDefinition } from "../../src/errors/registry.js"
import { bundlerCases, loadBundlerFixture } from "./bundlerTestInputs"

import type buildErrorsModule from "../../src/cli/buildErrors.js"
import type hintsModule from "../../src/cli/hints.js"
import { onPlatform } from "../onPlatform"

// buildErrors.js pulls the real compiler errors out of a native or Vite build
// transcript; hints.js maps the failures we understand to a next step. Both
// are CommonJS and required by diagnostic.js, so they are required here too
// (one copy per file for v8 coverage).
const load = createRequire(import.meta.url)
const { extractBuildErrors, outputTail, MAX_ERRORS }: typeof buildErrorsModule = load(
    "../../src/cli/buildErrors.js"
)
const { hintFor }: typeof hintsModule = load("../../src/cli/hints.js")

const ESC = String.fromCharCode(27)

describe("extractBuildErrors (native)", () => {
    it("reads Kotlin, Swift/clang, javac and linker errors with their positions", () => {
        const output = [
            "> Task :app:compileDebugKotlin",
            "e: file:///app/android/Main.kt:12:5 Unresolved reference: bar",
            "/app/ios/View.swift:7:3: error: cannot find 'baz' in scope",
            "/app/android/Main.java:40: error: ';' expected",
            "ld: error: undefined symbol _main",
        ].join("\n")
        expect(extractBuildErrors(output)).toEqual([
            { file: "/app/android/Main.kt", line: 12, column: 5, message: "Unresolved reference: bar" },
            { file: "/app/ios/View.swift", line: 7, column: 3, message: "cannot find 'baz' in scope" },
            { file: "/app/android/Main.java", line: 40, column: undefined, message: "';' expected" },
            {
                file: undefined,
                line: undefined,
                column: undefined,
                message: "ld: error: undefined symbol _main",
            },
        ])
    })

    it("skips summary noise, strips colour and reports a repeated error once", () => {
        const output = [
            "FAILURE: Build failed with an exception.",
            "Execution failed for task ':app:compileDebugKotlin'.",
            `${ESC}[31me: /app/Main.kt:1:1 Boom${ESC}[0m`,
            "e: /app/Main.kt:1:1 Boom",
            "",
        ].join("\n")
        expect(extractBuildErrors(output)).toEqual([
            { file: "/app/Main.kt", line: 1, column: 1, message: "Boom" },
        ])
    })

    it("stops at the cap", () => {
        const output = Array.from(
            { length: MAX_ERRORS + 3 },
            (_, i) => `/a/F${i}.swift:1:1: error: e${i}`
        ).join("\n")
        expect(extractBuildErrors(output)).toHaveLength(MAX_ERRORS)
    })

    it("falls back to gradle's What went wrong block, preferring the innermost cause", () => {
        const output = [
            "* What went wrong:",
            "Could not determine the dependencies of task ':app:compileDebugJavaWithJavac'.",
            "> Could not resolve all task dependencies.",
            "   > SDK location not found. Define a valid SDK location with ANDROID_HOME.",
            "",
            "* Try:",
        ].join("\n")
        expect(extractBuildErrors(output)).toEqual([{ message: "SDK location not found." }])
    })

    it("uses the first line of the block when there is no > cause", () => {
        const output = "* What went wrong:\nA problem occurred configuring project ':app'.\n* Try:\n"
        expect(extractBuildErrors(output)).toEqual([
            { message: "A problem occurred configuring project ':app'." },
        ])
    })

    it("finds nothing in empty output or an empty What went wrong block", () => {
        expect(extractBuildErrors("")).toEqual([])
        expect(extractBuildErrors(undefined)).toEqual([])
        expect(extractBuildErrors("* What went wrong:\n\n* Try:")).toEqual([])
        expect(extractBuildErrors("BUILD SUCCESSFUL in 2s")).toEqual([])
    })
})

// Vite 6 (Rollup) uses the pattern extraction. These cases pin its output.
describe("extractBuildErrors (vite)", () => {
    it("points an unresolvable import at the file that imported it", () => {
        const output =
            "[vite]: Rollup failed. [plugin:vite:load-fallback] Could not load /app/src/missing.js (imported by src/App.js): ENOENT"
        expect(extractBuildErrors(output, { toolchain: "vite" })).toEqual([
            {
                file: "src/App.js",
                line: undefined,
                column: undefined,
                message: "Could not load /app/src/missing.js",
            },
        ])
    })

    it("reads resolve and esbuild transform failures", () => {
        const output = [
            'Failed to resolve entry for package "lodash".',
            "src/Home.js:3:14: ERROR: Unexpected token",
        ].join("\n")
        expect(extractBuildErrors(output, { toolchain: "vite" })).toEqual([
            {
                file: undefined,
                line: undefined,
                column: undefined,
                message: 'Failed to resolve entry for package "lodash"',
            },
            { file: "src/Home.js", line: 3, column: 14, message: "Unexpected token" },
        ])
    })

    it("reads a Rollup unresolved relative import", () => {
        expect(
            extractBuildErrors('Could not resolve "./missing" from "../../src/App.js"', {
                toolchain: "vite",
            })
        ).toEqual([
            {
                file: "../../src/App.js",
                line: undefined,
                column: undefined,
                message: 'Could not resolve "./missing"',
            },
        ])
    })

    it("does not treat a non-Rollup location line as an error", () => {
        expect(extractBuildErrors('foo (1:2): "x" is fine', { toolchain: "vite" })).toEqual([])
    })

    it("points a missing named export at the importing line", () => {
        const output =
            '../../src/Header.js (3:9): "Link" is not exported by "node_modules/catalyst-core/dist/index.jsx", imported by "../../src/Header.js".'
        expect(extractBuildErrors(output, { toolchain: "vite" })).toEqual([
            {
                file: "../../src/Header.js",
                line: 3,
                column: 9,
                message: '"Link" is not exported by "node_modules/catalyst-core/dist/index.jsx"',
            },
        ])
    })

    it("reads Vite's error during build block when no pattern matches", () => {
        const vite = (output: string) => extractBuildErrors(output, { toolchain: "vite" })
        const rollup = [
            "vite v6.4.6 building for production...",
            `${ESC}[31m✗${ESC}[39m Build failed in 263ms`,
            `${ESC}[31merror during build:${ESC}[39m   `,
            '[vite]: Rollup failed to resolve import "not-a-real-pkg" from "/abs/app/src/js/containers/Home/Home.js".  ',
            "This is most likely unintended because it can break your application at runtime.",
            "If you do want to externalize this module explicitly add it to",
            "`build.rollupOptions.external`",
            "    at viteLog (file:///abs/app/node_modules/vite/dist/node/chunks/dep.js:46345:15)",
            "    at onwarn (file:///abs/app/node_modules/vite/dist/node/chunks/dep.js:46000:5)",
        ].join("\n")
        expect(vite(rollup)).toEqual([
            {
                message:
                    '[vite]: Rollup failed to resolve import "not-a-real-pkg" from "/abs/app/src/js/containers/Home/Home.js".',
                details: [
                    "This is most likely unintended because it can break your application at runtime.",
                    "If you do want to externalize this module explicitly add it to",
                    "`build.rollupOptions.external`",
                ].join("\n"),
            },
        ])
        expect(hintFor(vite(rollup)[0].message).hint).toBe(
            "Check the path, or install the package with npm install not-a-real-pkg."
        )

        // Sass reports the same error three times; only the first copy is kept.
        const frame = [
            "    ╷",
            "421 │ .broken { color: $nope; }",
            "    │                  ^^^^^",
            "    ╵",
            "  ../../src/js/containers/Home/Home.module.scss 421:18  root stylesheet",
        ]
        const sass = [
            "error during build:",
            "[vite:css] [sass] Undefined variable.",
            ...frame,
            "file: /abs/app/src/js/containers/Home/Home.module.scss",
            "",
            "[sass] Undefined variable.",
            ...frame,
            "",
            "Error: Undefined variable.",
            ...frame,
            "    at _wrapJsFunctionForAsync_closure.$protected (/abs/app/node_modules/sass/sass.dart.js:5024:15)",
        ].join("\n")
        expect(vite(sass)).toEqual([
            {
                message: "[vite:css] [sass] Undefined variable.",
                details: [...frame, "file: /abs/app/src/js/containers/Home/Home.module.scss"].join("\n"),
            },
        ])

        // A config that throws has no detail beyond its message.
        const config = [
            "failed to load config from /abs/app/node_modules/catalyst-core/dist/vite/vite.config.client.js",
            "error during build:",
            "Error: boom in buildConfig",
            "    at file:///abs/app/buildConfig.js:5:7",
        ].join("\n")
        expect(vite(config)).toEqual([{ message: "Error: boom in buildConfig", details: undefined }])

        // esbuild's transform error still matches its pattern, inside the block.
        const esbuild = [
            "src/old/Stale.js:1:1: ERROR: from an earlier log, not this failure",
            "error during build:",
            "[vite-plugin-jsx-in-js] Transform failed with 1 error:",
            '/abs/app/src/js/containers/Home/Home.js:7:6: ERROR: Expected identifier but found "="',
            "file: /abs/app/src/js/containers/Home/Home.js:7:6",
            "    at failureErrorWithLog (/abs/app/node_modules/esbuild/lib/main.js:1467:15)",
        ].join("\n")
        expect(vite(esbuild)).toEqual([
            {
                file: "/abs/app/src/js/containers/Home/Home.js",
                line: 7,
                column: 6,
                message: 'Expected identifier but found "="',
            },
        ])
    })

    it("finds nothing without the marker, and the tail drops stack frames", () => {
        const output = [
            "<--- Last few GCs --->",
            "FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory",
            "    at Module._compile (node:internal/modules/cjs/loader:1554:14)",
            "    at node:internal/main/run_main_module:36:49",
        ].join("\n")
        expect(extractBuildErrors(output, { toolchain: "vite" })).toEqual([])
        expect(outputTail(output)).toBe(
            "<--- Last few GCs --->\nFATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory"
        )
    })
})

describe.each([{ major: 8, bundler: "rolldown" }] as const)(
    "captured Vite $major output",
    ({ major, bundler }) => {
        it.each(bundlerCases)("extracts $kind from $scenario", (scenario) => {
            const [cause, ...rest] = extractBuildErrors(loadBundlerFixture(major, scenario.scenario), {
                toolchain: "vite",
                bundler,
            })
            expect(rest).toHaveLength(0)
            expect(cause.kind).toBe(scenario.kind)
            expect(bundleCodeFor(cause.kind)).toBe(scenario.code)
            expect(cause.message).toMatch(scenario.message)
            expect(cause.message).not.toMatch(/^Build failed with \d+ errors?:$/)
            const file = "rawFile" in scenario ? scenario.rawFile : scenario.file
            expect(cause.file?.replace(/^(?:\/fixture\/|(?:\.\.\/)+)/, "")).toBe(file)
            if (scenario.kind === "missing-export" || scenario.kind === "unresolved-import") {
                expect(cause.line).toBeUndefined() // The build recovers it from the importer, not the report.
            } else {
                const line = "rawLine" in scenario ? scenario.rawLine : scenario.line
                expect(cause.line).toBe(typeof line === "object" ? line[major] : line)
            }
            if ("column" in scenario) expect(cause.column).toBe(scenario.column[major])
            expect(cause.details || "").not.toMatch(/(?:rollup|rolldown)Options\.external/)
            if (scenario.scenario === "s09-sass-error") {
                expect(cause.details).toContain("color: $undefined-color;")
                expect(cause.details).not.toContain("Error: Undefined variable")
            }
        })
    }
)

const rolldownErrors = (output: string) =>
    extractBuildErrors(output, { toolchain: "vite", bundler: "rolldown" })

describe("Vite 8 build extraction edge cases", () => {
    it("points a load-fallback error at the importer", () => {
        const output =
            "[vite]: Rollup failed. [plugin:vite:load-fallback] Could not load /app/src/missing.js (imported by src/App.js): ENOENT"
        expect(rolldownErrors(output)).toEqual([
            { kind: "unresolved-import", file: "src/App.js", message: "Could not load /app/src/missing.js" },
        ])
    })

    it("recognises esbuild and a package entry error without an error report marker", () => {
        const output = [
            'Failed to resolve entry for package "lodash".',
            "src/Home.js:3:14: ERROR: Unexpected token",
        ].join("\n")
        expect(rolldownErrors(output)).toEqual([
            {
                kind: "unresolved-import",
                message: 'Failed to resolve entry for package "lodash".',
                file: undefined,
            },
            { kind: "syntax", file: "src/Home.js", line: 3, column: 15, message: "Unexpected token" },
        ])
    })

    it("keeps distinct Rolldown entries even after a stack, and dedupes a repeated one", () => {
        const raw = loadBundlerFixture(8, "s07-syntax-js")
        const entry = raw.slice(raw.indexOf("[builtin:vite-transform]"))
        const [first, second, ...rest] = rolldownErrors(
            [
                "error during build:",
                "Build failed with 3 errors:",
                entry,
                entry.replaceAll("broken.js", "other.js"),
                entry,
            ].join("\n")
        )
        expect(rest).toHaveLength(0)
        expect(first.file).toMatch(/broken\.js$/)
        expect(second.file).toMatch(/other\.js$/)
        expect(first.message).toBe(second.message)
        expect(first.kind).toBe("syntax")
    })

    it("ignores compiler-looking lines before the failure and preserves a future error's headline", () => {
        const output = [
            "[EVAL] Use of direct eval is strongly discouraged.",
            "    ╭─[ ../lottie-web/build/player/lottie.js:14422:33 ]",
            "src/old/Stale.js:1:1: ERROR: from an earlier log, not this failure",
            ESC + "[31merror during build:" + ESC + "[0m",
            "Build failed with 1 error:",
            "[FUTURE_ERROR] New failure shape",
            "  extra context",
            "    at fn (file:///fixture/buildConfig.js:5:7)",
        ].join("\n")
        expect(rolldownErrors(output)).toEqual([
            { kind: "unknown", message: "[FUTURE_ERROR] New failure shape", details: "  extra context" },
        ])
        expect(bundleCodeFor(rolldownErrors(output)[0].kind)).toBe("BUNDLE-000")
    })

    it("keeps file context without trusting the line of an unknown Rolldown error", () => {
        const raw = loadBundlerFixture(8, "s07-syntax-js").replace(
            "[builtin:vite-transform]",
            "[FUTURE_ERROR]"
        )
        const [cause] = rolldownErrors(raw)
        expect(cause.kind).toBe("unknown")
        expect(cause.file).toMatch(/src\/js\/utils\/broken\.js$/)
        expect(cause.line).toBeUndefined()
        expect(cause.message).toBe("[FUTURE_ERROR] Unexpected token")
    })

    it("recognises the PARSE_ERROR in Vite 8.4.2's JSX-in-JS transform report", () => {
        const output = loadBundlerFixture(8, "e2-syntax-after-jsx")
        const [cause, ...rest] = rolldownErrors(output)
        expect(rest).toHaveLength(0)
        expect(cause).toEqual({
            kind: "syntax",
            file: "../../src/js/pages/Home/Home.js",
            line: 60,
            column: 16,
            message: "Unexpected token",
            sourceLine: "const broken = ;",
        })
        expect(bundleCodeFor(cause.kind)).toBe("BUNDLE-003")
    })

    it("tolerates the older standalone Rolldown PARSE_ERROR", () => {
        const output = [
            "error during build:",
            "Build failed with 1 error:",
            ESC + "[31m[PARSE_ERROR] " + ESC + "[0mUnexpected token",
            "    ╭─[ ../../src/App.js:82:16 ]",
            " 82 │ const broken = ;",
            "────╯",
        ].join("\n")
        expect(rolldownErrors(output)).toEqual([
            {
                kind: "syntax",
                file: "../../src/App.js",
                line: 82,
                column: 16,
                message: "Unexpected token",
                sourceLine: "const broken = ;",
            },
        ])
    })

    it("finds nothing without the marker, and the tail drops stack frames", () => {
        const output = [
            "<--- Last few GCs --->",
            "FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory",
            "    at Module._compile (node:internal/modules/cjs/loader:1554:14)",
            "    at node:internal/main/run_main_module:36:49",
        ].join("\n")
        expect(rolldownErrors(output)).toEqual([])
        expect(outputTail(output)).toBe(
            "<--- Last few GCs --->\nFATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory"
        )
    })
})

describe("bundler registry advice", () => {
    const code = ERROR_CODES.BUNDLE_UNRESOLVED_IMPORT
    const authored = getDefinition(code).suggestedAction

    it("adds an install command for a package subpath without replacing the authored action", () => {
        expect(bundleActionFor(code, "@scope/pkg/subpath")).toBe(
            `${authored} For a missing npm package, run npm install @scope/pkg.`
        )
    })

    it("does not give install commands for aliases, paths or URLs", () => {
        for (const specifier of [
            "@api/client",
            "./missing",
            "/app/missing",
            "#internal",
            "https://foo.invalid/lib",
        ]) {
            expect(bundleActionFor(code, specifier, { "@api": "src/api" })).toBe(authored)
        }
    })
})

describe("outputTail", () => {
    it("keeps the last lines that carry evidence, without gradle's boilerplate", () => {
        const output = [
            "line 1",
            "line 2",
            `${ESC}[33mline 3${ESC}[0m`,
            "* Try:",
            "> Run with --stacktrace option to get the stack trace.",
            "> Get more help at https://help.gradle.org.",
            "BUILD FAILED in 4s",
            "",
        ].join("\n")
        expect(outputTail(output)).toBe("line 1\nline 2\nline 3")
        expect(outputTail(output, 1)).toBe("line 3")
        expect(outputTail("")).toBe("")
    })
})

describe("hintFor", () => {
    it("explains an unresolved import as a missing alias or package", () => {
        expect(hintFor('Failed to resolve import "@api/client" from "src/App.js"')).toEqual({
            hint: "@api is not an alias in package.json _moduleAliases and not an installed package. Add the alias, install the package, or import with a relative path.",
            docs: "https://catalyst.1mg.com/errors/unresolved-import",
        })
        expect(hintFor("Failed to resolve import 'lodash'").hint).toBe(
            "Check the path, or install the package with npm install lodash."
        )
    })

    it("keeps the legacy hint and docs for a relative import", () => {
        expect(hintFor('Failed to resolve import "./missing"')).toEqual({
            hint: "Check the path, or install the package with npm install ./missing.",
            docs: "https://catalyst.1mg.com/errors/unresolved-import",
        })
    })

    it("names the busy port when it can, and still helps when it cannot", () => {
        const busy = "listen EADDRINUSE: address already in use :::3005"
        expect(onPlatform("darwin", () => hintFor(busy).hint)).toBe(
            "Something is already on port 3005. Free it with `lsof -ti :3005 | xargs kill`, or set NODE_SERVER_PORT in config/config.json."
        )
        expect(onPlatform("win32", () => hintFor(busy).hint)).toBe(
            "Something is already on port 3005. Free it with `netstat -ano | findstr :3005, then taskkill /PID <pid> /T /F`, or set NODE_SERVER_PORT in config/config.json."
        )
        expect(hintFor("EADDRINUSE").hint).toBe(
            "Something is already on that port. Stop it, or set NODE_SERVER_PORT in config/config.json."
        )
    })

    it("names NODE_SERVER_HOSTNAME when the server cannot bind its address", () => {
        expect(hintFor("listen EADDRNOTAVAIL: address not available 10.255.255.1:3005").hint).toBe(
            "NODE_SERVER_HOSTNAME 10.255.255.1 is not an address of this machine; set it to localhost (or this machine's address) in config/config.json."
        )
        expect(hintFor("listen EADDRNOTAVAIL: address not available fe80::1:3005").hint).toMatch(
            /^NODE_SERVER_HOSTNAME fe80::1 is not/
        )
        expect(hintFor("listen EADDRNOTAVAIL").hint).toMatch(/^NODE_SERVER_HOSTNAME is not an address/)
        // An outgoing connection is not the server's own address.
        expect(hintFor("connect EADDRNOTAVAIL 10.0.0.1:443")).toBeNull()
    })

    it("covers the native setup failures it understands", () => {
        expect(hintFor("Unknown AVD name [Pixel_9]").hint).toMatch(/emulator -list-avds/)
        expect(hintFor("Command not found: adb ").hint).toBe(
            "adb is not on PATH. Install it, or correct the path in config/config.json."
        )
        expect(hintFor("No provisioning profile matches").hint).toMatch(/signing team/)
        expect(hintFor("No booted simulator found").hint).toMatch(/boot a device/)
        expect(hintFor("ANDROID_HOME is not set").hint).toMatch(/sdkPath/)
    })

    it("stays silent rather than guess", () => {
        expect(hintFor("Something unexpected happened")).toBeNull()
        expect(hintFor("")).toBeNull()
        expect(hintFor(undefined)).toBeNull()
    })
})

describe("extractBuildErrors on Windows paths", () => {
    it("reads a Kotlin error's file URL as a path, with its drive and its spaces", () => {
        const [error] = extractBuildErrors(
            "e: file:///C:/Users/First%20Last/app/Foo.kt:12:5 Unresolved reference: bar\n"
        )
        expect(error).toEqual({
            file: "C:/Users/First Last/app/Foo.kt",
            line: 12,
            column: 5,
            message: "Unresolved reference: bar",
        })
    })

    it("does not take a drive letter for the end of the file name", () => {
        const [javac] = extractBuildErrors("C:\\app\\Foo.java:12: error: cannot find symbol\n")
        expect(javac).toMatchObject({ file: "C:\\app\\Foo.java", line: 12, message: "cannot find symbol" })

        const [clang] = extractBuildErrors("D:\\app\\Foo.c:3:9: fatal error: no such file\n")
        expect(clang).toMatchObject({ file: "D:\\app\\Foo.c", line: 3, column: 9, message: "no such file" })
    })

    it("keeps a whole Windows path in Vite's messages", () => {
        const [esbuild] = extractBuildErrors("C:\\app\\src\\App.js:3:10: ERROR: Expected ';'\n", {
            toolchain: "vite",
        })
        expect(esbuild).toMatchObject({ file: "C:\\app\\src\\App.js", line: 3, column: 10 })

        const [loadError] = extractBuildErrors(
            "[vite:load-fallback] Could not load C:\\app\\x.js (imported by C:\\app\\y.js): ENOENT\n",
            { toolchain: "vite" }
        )
        expect(loadError.message).toBe("Could not load C:\\app\\x.js")
        expect(loadError.file).toBe("C:\\app\\y.js")
    })

    it("still reads POSIX paths the same way", () => {
        const [kotlin] = extractBuildErrors("e: file:///app/Foo.kt:1:2 Boom\n")
        expect(kotlin.file).toBe("/app/Foo.kt")
    })
})
