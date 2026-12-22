import { createRequire } from "node:module"
import { describe, expect, it } from "vitest"
import { loadBundlerFixture } from "./bundlerTestInputs"

import type viteBuildErrorsModule from "../../src/cli/viteBuildErrors.js"

// Use the same native CommonJS instance the CLI requires.
const load = createRequire(import.meta.url)
const { extractViteErrors }: typeof viteBuildErrorsModule = load("../../src/cli/viteBuildErrors.js")

describe("extractViteErrors", () => {
    it("converts a Rollup syntax headline to a one-based column and keeps the matching source row", () => {
        const output = loadBundlerFixture(6, "s07-syntax-js")

        expect(extractViteErrors(output, "rollup", 5)).toStrictEqual([
            {
                kind: "syntax",
                message: "Unexpected token `=`. Expected yield, an identifier, [ or {",
                file: "/fixture/src/js/utils/broken.js",
                line: 1,
                column: 7,
                sourceLine: "const = ;",
            },
        ])
    })

    it("preserves a Rolldown plugin diagnostic whose details start with RolldownError, not Error:", () => {
        // Vite 8.4.2 output from a transform plugin calling this.error(message, position).
        const frame = [
            "RolldownError: Routes must export an array",
            "1: export const routes = {}",
            "                         ^",
        ]
        const output = [
            "error during build:",
            "Build failed with 1 error:",
            "",
            "[plugin check-routes] /fixture/src/entry.js:1:22",
            ...frame,
            "    at error (file:///fixture/node_modules/rolldown/dist/shared/logs-BmjKpAoD.mjs:192:24)",
        ].join("\n")

        expect(extractViteErrors(output, "rolldown", 5)).toStrictEqual([
            {
                kind: "plugin",
                message: "[plugin check-routes] /fixture/src/entry.js:1:22",
                file: undefined,
                details: frame.join("\n"),
            },
        ])
    })

    it.each([
        { hook: "transform", file: "/fixture/src/routes.js" },
        { hook: "buildStart", file: undefined },
    ])("extracts an explicit Rollup plugin failure from the $hook hook", ({ hook, file }) => {
        const output = [
            "error during build:",
            "[plugin:check-routes] Routes must export an array",
            ...(file ? [`file: ${file}`] : []),
            `    at Object.${hook} (file:///fixture/buildConfig.js:11:13)`,
        ].join("\n")

        expect(extractViteErrors(output, "rollup", 5)).toStrictEqual([
            {
                kind: "plugin",
                message: "[check-routes] Routes must export an array",
                file,
                sourceLine: undefined,
                details: undefined,
            },
        ])
    })

    it("starts a separate cause for an untagged resolver error after a blank line", () => {
        // Combine two captured entries into a single Rolldown aggregate report.
        const [tagged] = loadBundlerFixture(8, "s10-css-missing-import").split("\n\n      at ")
        const resolver = loadBundlerFixture(8, "s02-unresolved-package")
        const output = [
            tagged.replace("Build failed with 1 error:", "Build failed with 2 errors:"),
            resolver.slice(resolver.indexOf("  Error: [vite]:")),
        ].join("\n\n")

        expect(extractViteErrors(output, "rolldown", 5)).toStrictEqual([
            {
                kind: "unresolved-import",
                message: "Could not resolve './missing.css' in ../../src/js/pages/Home/Home.js",
                file: "../../src/js/pages/Home/Home.js",
                specifier: "./missing.css",
                sourceLine: 'import "./missing.css";',
            },
            {
                kind: "unresolved-import",
                message:
                    '[vite]: Rolldown failed to resolve import "no-such-package-xyz" from "/fixture/src/js/pages/Home/Home.js".',
                file: "/fixture/src/js/pages/Home/Home.js",
                specifier: "no-such-package-xyz",
                sourceLine: undefined,
            },
        ])
    })
})
