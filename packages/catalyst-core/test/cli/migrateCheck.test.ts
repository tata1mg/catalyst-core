import { spawnSync } from "node:child_process"
import fs from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, describe, expect, it, vi } from "vitest"

import type scannerModule from "../../src/cli/migrateCheck.js"

const { scanApp }: typeof scannerModule = createRequire(import.meta.url)("../../src/cli/migrateCheck.js")
const cli = fileURLToPath(new URL("../../src/scripts/migrate.js", import.meta.url))
const appDirs: string[] = []

function writeFiles(root: string, files: Record<string, string>) {
    for (const [file, contents] of Object.entries(files)) {
        const dest = path.join(root, file)
        fs.mkdirSync(path.dirname(dest), { recursive: true })
        fs.writeFileSync(dest, contents)
    }
}

function app(files: Record<string, string> = {}) {
    const dir = fs.mkdtempSync(path.join(tmpdir(), "catalyst-migrate-"))
    appDirs.push(dir)
    writeFiles(dir, files)
    return dir
}

function runCli(cwd: string, args: string[]) {
    return spawnSync(process.execPath, [cli, ...args], {
        cwd,
        env: { ...process.env, PWD: path.dirname(cwd), NO_COLOR: "1" },
        encoding: "utf8",
    })
}

afterEach(() => {
    vi.restoreAllMocks()
    for (const dir of appDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

describe("migrate check source rules", () => {
    it("locates raw JSX text, including arrows and a UTF-8 prefix, but ignores other parse failures", async () => {
        const dir = app({
            "src/view.js": "export const view = (\n    <p>é > } -> >> =></p>\n)",
            "src/view.jsx": "export const view = <p>></p>",
            "src/view.cjs": "module.exports = <p>}</p>",
            "src/view.mjs": "export default <p>></p>",
            "src/view.tsx": "export const view = <p>></p>",
            "src/no-jsx.ts": "export const view = <p>></p>",
            "src/broken.js": "export const broken = <div>",
            "src/escaped.jsx": 'export const view = <p title="=>">&gt; {"}"} {"->"}</p>',
        })
        const { findings, scanned } = await scanApp(dir, null)
        expect(scanned).toBe(8)
        const shape = findings.map(({ file, line, column, rule, severity }) => ({
            file,
            line,
            column,
            rule,
            severity,
        }))
        expect(shape).toEqual([
            { file: "src/view.cjs", line: 1, column: 21, rule: "jsx-text", severity: "error" },
            ...[10, 12, 15, 17, 18, 21].map((column) => ({
                file: "src/view.js",
                line: 2,
                column,
                rule: "jsx-text",
                severity: "error",
            })),
            { file: "src/view.jsx", line: 1, column: 24, rule: "jsx-text", severity: "error" },
            { file: "src/view.mjs", line: 1, column: 19, rule: "jsx-text", severity: "error" },
            { file: "src/view.tsx", line: 1, column: 24, rule: "jsx-text", severity: "error" },
        ])
        expect(findings[0].fix).toBe('Write {"}"} or &rbrace; instead.')
        expect(findings[1].fix).toBe('Write {">"} or &gt; instead.')
        expect(findings[1].message).toContain("esbuild (Vite 6) accepts it with a warning")
        expect(findings.at(-1).message).toContain("esbuild (Vite 6) also rejects it in TSX")
    })

    it("uses esbuild's direct-eval diagnostic, not a string match, and exits 0 for info alone", () => {
        const dir = app({
            "src/eval.ts": [
                "export function run(code: string) {",
                "    return eval(code)",
                "}",
                "export const indirect = (code: string) => (0, eval)(code)",
                "export const indirectToo = (code: string) => globalThis.eval(code)",
            ].join("\n"),
        })
        const result = runCli(dir, ["check", "--json"])
        expect(result.status).toBe(0)
        expect(result.stderr).toBe("")
        expect(JSON.parse(result.stdout)).toEqual([
            {
                file: "src/eval.ts",
                line: 2,
                column: 12,
                rule: "direct-eval",
                severity: "info",
                message: expect.stringContaining("Using direct eval with a bundler is not recommended"),
                fix: expect.stringContaining("new Function(args, body)"),
            },
        ])
    })

    it.each([
        ["6.4.6", ["vite/node_modules/esbuild", "catalyst-core/node_modules/esbuild"], "error"],
        ["6.4.6", ["esbuild"], "warning"],
        ["8.4.2", ["catalyst-core/node_modules/esbuild"], "error"],
        ["8.4.2", ["vite/node_modules/esbuild"], "warning"],
        ["8.4.2", ["esbuild"], "warning"],
    ] as const)(
        "resolves esbuild from the right location for Vite %s with %j",
        (version, installs, severity) => {
            const dir = app({
                "vite-plugin.mjs": 'import { transformWithEsbuild } from "vite"\n',
                "node_modules/vite/package.json": JSON.stringify({ version }),
                "node_modules/vite/index.js": 'throw new Error("Do not execute Vite")',
                ...Object.fromEntries(
                    installs.map((dir) => [
                        `node_modules/${dir}/index.js`,
                        'throw new Error("Do not execute esbuild")',
                    ])
                ),
            })
            const result = runCli(dir, ["check", "--json"])
            expect(result.status).toBe(1)
            expect(result.stderr).toBe("")
            expect(JSON.parse(result.stdout)).toEqual([
                {
                    file: "vite-plugin.mjs",
                    line: 1,
                    column: 10,
                    rule: "transform-with-esbuild",
                    severity,
                    message: expect.stringContaining(severity === "error" ? "not resolvable" : "deprecated"),
                    fix: expect.stringContaining('import { version } from "vite"'),
                },
            ])
        }
    )

    it("locates ModuleInfo AST reads and destructuring without treating every ast property as ModuleInfo", async () => {
        const dir = app({
            "plugin.ts": [
                'import type { ModuleInfo } from "rollup"',
                "export const fromType = (mod: ModuleInfo) => mod.ast",
                "export default {",
                "    buildEnd() { return this.getModuleInfo(idFor(x))?.ast },",
                "    moduleParsed(info) { return info.ast },",
                "    load(id) {",
                "        const { ast: tree } = this.getModuleInfo(id)",
                "        const other = { ast: 0 }",
                "        return tree || other.ast",
                "    },",
                "}",
                "export const otherPlugin = { moduleParsed: ({ ast }) => ast }",
            ].join("\n"),
        })
        const { findings } = await scanApp(dir, null)
        expect(
            findings.map(({ file, line, column, severity, rule }) => [file, line, column, severity, rule])
        ).toEqual(
            [
                [2, 50],
                [4, 55],
                [5, 38],
                [7, 17],
                [12, 47],
            ].map(([line, column]) => ["plugin.ts", line, column, "error", "module-info-ast"])
        )
        expect(findings[0].message).toContain("UNSUPPORTED: ModuleInfo#ast")
        expect(findings[0].fix).toContain("this.parse(code)")
    })

    it("locates the legacy config keys and distinguishes object-form manualChunks from functions", async () => {
        const dir = app({
            "buildConfig.js": [
                "export default {",
                "    configResolved() {},",
                "    esbuild: {",
                '        "drop": ["console"],',
                '        legalComments: "inline",',
                '        banner: "/* header */",',
                '        footer: "/* footer */",',
                '        define: { drop: "true", banner: "false" },',
                "    },",
                "    build: { rollupOptions: { output: [",
                '        { manualChunks({ id }) {}, legalComments: "inline" },',
                '        { manualChunks: { vendor: ["react"] } },',
                "    ] } },",
                "    optimizeDeps: { esbuildOptions: {} },",
                "}",
            ].join("\n"),
            "ordinary.js": 'export const other = { esbuild: { drop: ["console"] }, manualChunks: {} }',
        })
        const { findings } = await scanApp(dir, null)
        expect(
            findings.map(({ file, line, column, severity, rule }) => [file, line, column, severity, rule])
        ).toEqual(
            [
                [4, 9, "warning"],
                [5, 9, "warning"],
                [6, 9, "warning"],
                [7, 9, "warning"],
                [11, 11, "warning"],
                [11, 36, "warning"],
                [12, 11, "error"],
                [14, 21, "warning"],
            ].map(([line, column, severity]) => [
                "buildConfig.js",
                line,
                column,
                severity,
                "vite-config-option",
            ])
        )
        expect(findings.map(({ fix }) => fix)).toEqual([
            expect.stringContaining("minify.compress.dropConsole"),
            expect.stringContaining("output.comments.legal"),
            expect.stringContaining("output.postBanner"),
            expect.stringContaining("output.postFooter"),
            expect.stringContaining("output.codeSplitting.groups"),
            expect.stringContaining("output.comments.legal"),
            expect.stringContaining("output.codeSplitting.groups"),
            expect.stringContaining("optimizeDeps.rolldownOptions"),
        ])
    })

    it.each([
        {
            shape: "factory config arrow",
            source: 'export default () => ({ name: "a", config: () => ({ esbuild: { drop: ["console"] } }) })',
            fixes: [["dropConsole"]],
        },
        {
            shape: "mutating config method",
            source: 'export default { name: "a", config(c) { c.esbuild = { drop: ["console"] }; return c } }',
            fixes: [["dropConsole"]],
        },
        {
            shape: "Catalyst client plugin config method",
            source: 'module.exports = { clientPlugins: [{ name: "x", config() { return { esbuild: { drop: ["console", "debugger"] } } } }] }',
            fixes: [["dropConsole", "dropDebugger"]],
        },
        {
            shape: "named plugin config arrow with banner and footer",
            source: 'export const p = { name: "a", config: () => ({ esbuild: { banner: "/* x */", footer: "/* y */" } }) }',
            fixes: [["output.postBanner"], ["output.postFooter"]],
        },
        {
            shape: "config method with drop and legal comments",
            source: 'export default function stripConsole() { return { name: "strip-console", config() { return { esbuild: { drop: ["console", "debugger"], legalComments: "inline" } } } } }',
            fixes: [["dropConsole", "dropDebugger"], ["output.comments.legal"]],
        },
        {
            shape: "async config method",
            source: 'export default { name: "a", async config() { return { esbuild: { drop: ["console"] } } } }',
            fixes: [["dropConsole"]],
        },
    ])("finds esbuild options with only a $shape as a Vite marker", async ({ source, fixes }) => {
        const { findings } = await scanApp(app({ "plugin.js": source }), null)
        expect(findings).toMatchObject(
            fixes.map(() => ({ file: "plugin.js", rule: "vite-config-option", severity: "warning" }))
        )
        for (const [i, replacements] of fixes.entries()) {
            for (const replacement of replacements) expect(findings[i].fix).toContain(replacement)
        }
    })

    it("does not treat config calls or option variables as literal Vite plugin options", async () => {
        const dir = app({
            "ordinary.js":
                'if (enabled) { config() }; export default { esbuild: { drop: ["console"] } }; // config: () => ({})',
            "indirect.js":
                'const opts = { drop: ["console"] }; export default { name: "a", config() { return { esbuild: opts } } }',
        })
        const { findings } = await scanApp(dir, null)
        expect(findings).toEqual([])
    })
})

describe("migrate check CLI", () => {
    it("scans a clean app with no Vite installed, skipping configured output, excluded dirs and large files", () => {
        const invalidJsx = "export const bad = <p>></p>"
        const dir = app({
            "config/config.json": '{"BUILD_OUTPUT_PATH":"out/generated/"}',
            "src/clean.js": [
                'throw new Error("Do not execute app source")',
                "// transformWithEsbuild; moduleParsed(info) { return info.ast }; rollupOptions: { manualChunks: {} }",
                'const sample = "transformWithEsbuild configResolved esbuild: { drop: [] }"',
                "const matcher = /transformWithEsbuild|manualChunks/",
                'export const ok = <p>{"->"} &rbrace;</p>',
            ].join("\n"),
            "buildConfig.js":
                'throw new Error("Do not execute buildConfig"); export default { esbuild: { drop: ["console"] } }; /* generateBundle */',
            "out/generated/view.js": invalidJsx,
            "dist/view.js": invalidJsx,
            "coverage/view.js": invalidJsx,
            "public/view.js": invalidJsx,
            "node_modules/pkg/view.js": invalidJsx,
            ".git/view.js": invalidJsx,
            ".hidden/view.js": invalidJsx,
            "src/oversized.js": `${invalidJsx}\n//${"x".repeat(1_500_000)}`,
        })
        const listing = fs.readdirSync(dir, { recursive: true }).sort()
        const result = runCli(dir, ["check"])
        expect(result.status).toBe(0)
        expect(result.stderr).toBe("")
        expect(result.stdout).toContain("vite: not installed")
        expect(result.stdout).toMatch(/0 errors, 0 warnings, 0 info — scanned 2 files in \d+\.\d+ s/)
        expect(fs.readdirSync(dir, { recursive: true }).sort()).toEqual(listing)
        const json = runCli(dir, ["check", "--json"])
        expect(json.status).toBe(0)
        expect(json.stdout).toBe("[]\n")
        expect(json.stderr).toBe("")
        expect(fs.readdirSync(dir, { recursive: true }).sort()).toEqual(listing)
    })

    it("uses the default build output and can read a >1 MiB source without esbuild temp writes", async () => {
        const dir = app({
            "src/view.js": `export const view = <p>></p>\n//${"x".repeat(1024 * 1024)}`,
            "build/view.js": "export const bad = <p>}</p>",
        })
        const listing = fs.readdirSync(dir, { recursive: true }).sort()
        const asyncWrite = vi.spyOn(fs, "writeFile")
        const syncWrite = vi.spyOn(fs, "writeFileSync")
        const { scanned, findings } = await scanApp(dir, null)
        expect(scanned).toBe(1)
        expect(findings).toMatchObject([
            { file: "src/view.js", line: 1, column: 24, severity: "error", rule: "jsx-text" },
        ])
        expect(asyncWrite).not.toHaveBeenCalled()
        expect(syncWrite).not.toHaveBeenCalled()
        expect(fs.readdirSync(dir, { recursive: true }).sort()).toEqual(listing)
    })

    it.each([[], ["unknown"], ["check", "--unknown"]].map((args) => ({ args })))(
        "exits 2 for invalid arguments: $args",
        ({ args }) => {
            const result = runCli(app(), args)
            expect(result.status).toBe(2)
            expect(result.stdout).toBe("")
            expect(result.stderr).toContain("Usage: catalyst migrate check [--json]")
        }
    )

    it("exits 2 for an internal scan failure, without contaminating JSON stdout", () => {
        const result = runCli(app({ "config/config.json": "not JSON" }), ["check", "--json"])
        expect(result.status).toBe(2)
        expect(result.stdout).toBe("")
        expect(result.stderr).toContain("Migration check failed:")
    })
})
