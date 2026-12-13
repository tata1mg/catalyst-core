import { createRequire } from "module"
import { describe, expect, it } from "vitest"

import type buildErrorsModule from "../../src/cli/buildErrors.js"
import type hintsModule from "../../src/cli/hints.js"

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

describe("extractBuildErrors (Vite 8, Rolldown)", () => {
    // Shapes copied from a real Vite 8.3.8 build of a broken app (colour codes,
    // stack frames and the import-path help trimmed).
    it("reads Rolldown errors, with a line only where it matches the file on disk", () => {
        const output = [
            "error during build:",
            "Build failed with 1 error:",
            "",
            "[plugin vite-plugin-jsx-in-js] /app/src/js/components/SEO/SEO.js",
            "Error: Transform failed with 1 error:",
            "",
            `${ESC}[31m[PARSE_ERROR] ${ESC}[0mUnexpected token`,
            "    ╭─[ ../../src/js/components/SEO/SEO.js:82:16 ]",
            "    │",
            " 82 │ const broken = ;",
            "────╯",
            "[UNRESOLVED_IMPORT] Could not resolve './missing' in ../../src/js/App.js",
            "     ╭─[ ../../src/js/App.js:126:23 ]",
            "  errors: [Getter/Setter]",
        ].join("\n")
        expect(extractBuildErrors(output, { toolchain: "vite", bundler: "rolldown" })).toEqual([
            { file: "../../src/js/components/SEO/SEO.js", line: 82, column: 16, message: "Unexpected token" },
            // Rolldown positions this against the transformed module, not the
            // file on disk, so only the file is kept.
            {
                file: "../../src/js/App.js",
                line: undefined,
                column: undefined,
                message: "Could not resolve './missing' in ../../src/js/App.js",
            },
        ])
    })

    // Shape of a real Vite 8.3.8 build with two broken files (`export const = 1` in a.js and b.js).
    it("keeps the same Rolldown message from two different files, and drops a repeat of one", () => {
        const output = [
            "error during build:",
            "Build failed with 3 errors:",
            "",
            "[PARSE_ERROR] Unexpected token",
            "   ╭─[ a.js:1:14 ]",
            "   │",
            " 1 │ export const = 1",
            "───╯",
            "",
            "[PARSE_ERROR] Unexpected token",
            "   ╭─[ b.js:1:14 ]",
            "   │",
            " 1 │ export const = 1",
            "───╯",
            "",
            "[PARSE_ERROR] Unexpected token",
            "   ╭─[ a.js:1:14 ]",
        ].join("\n")
        expect(extractBuildErrors(output, { toolchain: "vite", bundler: "rolldown" })).toEqual([
            { file: "a.js", line: 1, column: 14, message: "Unexpected token" },
            { file: "b.js", line: 1, column: 14, message: "Unexpected token" },
        ])
    })

    it("does not mistake Rolldown warnings printed before the failure for errors", () => {
        const output = [
            "[EVAL] Use of direct `eval` function is strongly discouraged.",
            "       ╭─[ ../lottie-web/build/player/lottie.js:14422:33 ]",
            "[INEFFECTIVE_DYNAMIC_IMPORT] src/a.js is dynamically imported by src/b.js but also statically imported by src/c.js.",
            "error during build:",
            "[PARSE_ERROR] Unexpected token",
            "    ╭─[ src/App.js:3:14 ]",
        ].join("\n")
        expect(extractBuildErrors(output, { toolchain: "vite", bundler: "rolldown" })).toEqual([
            { file: "src/App.js", line: 3, column: 14, message: "Unexpected token" },
        ])
    })

    it("reads a Rolldown transform error inside Vite's error during build block", () => {
        const rolldownErrors = (output: string) =>
            extractBuildErrors(output, { toolchain: "vite", bundler: "rolldown" })
        // A Rolldown transform error is still read with its location, inside the block.
        const rolldown = [
            "[PARSE_ERROR] from an earlier log, not this failure",
            "    ╭─[ ../../src/old/Stale.js:1:1 ]",
            "error during build:",
            "[plugin vite-plugin-jsx-in-js] /abs/app/src/js/containers/Home/Home.js",
            "Error: Transform failed with 1 error:",
            "",
            "[PARSE_ERROR] Expected identifier",
            "   ╭─[ ../../src/js/containers/Home/Home.js:7:6 ]",
            "    at transformWithOxc (file:///abs/app/node_modules/vite/dist/node/chunks/config.js:1:1)",
        ].join("\n")
        expect(rolldownErrors(rolldown)).toEqual([
            {
                file: "../../src/js/containers/Home/Home.js",
                line: 7,
                column: 6,
                message: "Expected identifier",
            },
        ])
    })

    it("leaves Rolldown's [CODE] lines alone on Vite 6", () => {
        const output = [
            "error during build:",
            "[PARSE_ERROR] Unexpected token",
            "    ╭─[ src/App.js:3:14 ]",
        ].join("\n")
        expect(extractBuildErrors(output, { toolchain: "vite" })).toEqual([
            { message: "[PARSE_ERROR] Unexpected token", details: "    ╭─[ src/App.js:3:14 ]" },
        ])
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

    it("names the busy port when it can, and still helps when it cannot", () => {
        expect(hintFor("listen EADDRINUSE: address already in use :::3005").hint).toBe(
            "Something is already on port 3005. Free it with `lsof -ti :3005 | xargs kill`, or set NODE_SERVER_PORT in config/config.json."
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
