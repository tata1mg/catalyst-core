import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, it } from "vitest"

import type scannerModule from "../../src/cli/migrateCheck.js"

const { scanApp }: typeof scannerModule = createRequire(import.meta.url)("../../src/cli/migrateCheck.js")
let appRoot: string

function writeFixture(file: string, contents: string) {
    const dest = path.join(appRoot, file)
    mkdirSync(path.dirname(dest), { recursive: true })
    writeFileSync(dest, contents)
}

beforeEach(() => {
    appRoot = mkdtempSync(path.join(tmpdir(), "catalyst-migrate-patterns-"))
})

afterEach(() => {
    rmSync(appRoot, { recursive: true, force: true })
})

it("warns at both the import and the call when Vite 8 can resolve its nested esbuild", async () => {
    writeFixture(
        "plugin.js",
        [
            'import { transformWithEsbuild } from "vite"',
            "export const transform = (code, id) => transformWithEsbuild(code, id)",
        ].join("\n")
    )
    writeFixture(
        "node_modules/vite/node_modules/esbuild/index.js",
        'throw new Error("Do not execute esbuild")'
    )

    const { findings, scanned } = await scanApp(appRoot, {
        major: 8,
        packageJson: path.join(appRoot, "node_modules/vite/package.json"),
    })

    expect(scanned).toBe(1)
    expect(findings).toMatchObject(
        [1, 2].map((line) => ({
            file: "plugin.js",
            line,
            rule: "transform-with-esbuild",
            severity: "warning",
            message: expect.stringContaining("esbuild is resolvable"),
            fix: expect.stringContaining("transformWithOxc"),
        }))
    )
})

it("reports dotted assignments to both legacy options with the corresponding replacements", async () => {
    writeFixture(
        "buildConfig.js",
        [
            "const config = {}",
            'config.optimizeDeps.esbuildOptions = { target: "es2020" }',
            'config.build.rollupOptions.output.legalComments = "none"',
        ].join("\n")
    )

    const { findings } = await scanApp(appRoot, null)
    expect(findings).toMatchObject([
        {
            file: "buildConfig.js",
            line: 2,
            rule: "vite-config-option",
            severity: "warning",
            fix: expect.stringContaining("optimizeDeps.rolldownOptions"),
        },
        {
            file: "buildConfig.js",
            line: 3,
            rule: "vite-config-option",
            severity: "warning",
            fix: expect.stringContaining("output.comments.legal"),
        },
    ])
})

it("ignores migration markers inside a regex and distinguishes an object wrapped in parens from an arrow", async () => {
    writeFixture(
        "buildConfig.js",
        [
            String.raw`const ignored = /transformWithEsbuild|\{manualChunks:/`,
            "export default { build: { rollupOptions: { output: [",
            '    { manualChunks: ({ vendor: ["react"] }) },',
            '    { manualChunks: (id) => id.includes("react") ? "vendor" : undefined },',
            "] } } }",
        ].join("\n")
    )

    const { findings } = await scanApp(appRoot, null)
    expect(findings).toMatchObject([
        {
            line: 3,
            rule: "vite-config-option",
            severity: "error",
            message: expect.stringContaining("object-form"),
        },
        {
            line: 4,
            rule: "vite-config-option",
            severity: "warning",
            message: expect.stringContaining("function-form"),
        },
    ])
})

it("reports only direct eval and counts a multibyte prefix in text columns", async () => {
    writeFixture(
        "eval.ts",
        [
            "export function run(é: string) { return eval(é) }",
            "export const indirect = (code: string) => (0, eval)(code)",
            "export const member = (code: string) => globalThis.eval(code)",
        ].join("\n")
    )

    const { findings } = await scanApp(appRoot, null)
    expect(findings).toMatchObject([
        { file: "eval.ts", line: 1, column: 41, rule: "direct-eval", severity: "info" },
    ])
})
