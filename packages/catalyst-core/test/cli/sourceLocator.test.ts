import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { bundleCodeFor } from "../../src/cli/bundleCode.mjs"
import { locateImport, locateQuotedLine, matchesSourceLine } from "../../src/cli/sourceLocator.mjs"
import { loadBundlerFixture } from "./bundlerTestInputs"

const { extractBuildErrors }: typeof import("../../src/cli/buildErrors.js") = createRequire(import.meta.url)(
    "../../src/cli/buildErrors.js"
)

let cwd: string
let file: string

beforeEach(() => {
    cwd = mkdtempSync(path.join(tmpdir(), "catalyst-source-locator-"))
    file = path.join(cwd, "Home.js")
})

afterEach(() => rmSync(cwd, { recursive: true, force: true }))

const locate = (source: string, cause: Parameters<typeof locateImport>[1]) => {
    writeFileSync(file, source)
    return locateImport(file, cause, "rollup")
}

describe("recovering an authored import line", () => {
    it("finds E1 on source line 60, not the captured Rolldown line 63", () => {
        const report = loadBundlerFixture(8, "e1-missing-export")
        expect(report).toContain("Home.js:63:10")
        const [cause] = extractBuildErrors(report, { toolchain: "vite", bundler: "rolldown" })
        expect(cause.kind).toBe("missing-export")
        expect(bundleCodeFor(cause.kind)).toBe("BUNDLE-001")
        expect(cause.file).toBe("../../src/js/pages/Home/Home.js")
        expect(cause.line).toBeUndefined()

        const jsx = "const Home = () => (\n    <main>\n        <p>Hello</p>\n    </main>\n)\n"
        const source =
            jsx +
            "\n".repeat(60 - jsx.split("\n").length) +
            'import { notThereAtBottom } from "../../utils/dogApi"\n'
        expect(locate(source, cause)).toBe(60)
    })

    it("finds the specifier on a multi-line CRLF import", () => {
        expect(
            locate(["import {", "    thing,", "} from", '    "missing"', ""].join("\r\n"), {
                specifier: "missing",
            })
        ).toBe(4)
    })

    it("locates the original binding of an aliased name on a multi-line import", () => {
        expect(
            locate('import {\n    other,\n    thing as local,\n} from "./exports"\n', {
                binding: "thing",
                exporter: path.join(cwd, "exports.js"),
            })
        ).toBe(3)
    })

    it("returns no line when two imports match the same specifier", () => {
        expect(
            locate('import x from "missing"\nimport y from "missing"\n', { specifier: "missing" })
        ).toBeUndefined()
    })

    it("uses a uniquely quoted source line, ignoring whitespace and the added semicolon", () => {
        expect(
            locate('import x from "missing"\nimport  y from "missing"\n', {
                specifier: "missing",
                sourceLine: ' import y from "missing"; ',
            })
        ).toBe(2)
        expect(
            locate('import "missing"\nimport "missing"\n', {
                specifier: "missing",
                sourceLine: 'import "missing";',
            })
        ).toBeUndefined()
    })

    it("disambiguates two default imports using the named exporter", () => {
        expect(
            locate('import a from "./other"\nimport b from "./exports"\n', {
                binding: "default",
                exporter: path.join(cwd, "exports.js"),
            })
        ).toBe(2)
    })

    it("rejects unrelated bindings and safely skips text that looks like an import", () => {
        expect(
            locate('import { thing } from "./other"\n', {
                binding: "thing",
                exporter: path.join(cwd, "exports.js"),
            })
        ).toBeUndefined()
        expect(
            locate('/*\nimport "missing"\n*/\nconst text = `import "missing"`\n', {
                specifier: "missing",
            })
        ).toBeUndefined()
    })

    it("finds a literal dynamic import and a named re-export", () => {
        expect(locate('const load = () => import("missing")\n', { specifier: "missing" })).toBe(1)
        expect(
            locate('export { thing as alias } from "./exports"\n', {
                binding: "thing",
                exporter: path.join(cwd, "exports.js"),
            })
        ).toBe(1)
    })

    it("returns no line for a missing importer or invalid source", () => {
        expect(locateImport(file, { specifier: "missing" }, "rollup")).toBeUndefined()
        expect(locate('import "missing"\nconst = ;\n', { specifier: "missing" })).toBeUndefined()
    })

    it("finds a Sass source line only when the original snippet is unique", () => {
        writeFileSync(file, ".broken {\n    color: $undefined-color;\n}\n")
        expect(locateQuotedLine(file, "  color: $undefined-color;")).toBe(2)
        writeFileSync(file, "a {\n  color: $undefined-color;\n}\nb {\n  color: $undefined-color;\n}\n")
        expect(locateQuotedLine(file, "color: $undefined-color;")).toBeUndefined()
    })

    it("can verify a compiler frame against a source line without trusting a shifted frame", () => {
        writeFileSync(file, "const Home = () => <div />\nconst broken = ;\n")
        expect(matchesSourceLine(file, 1, "const broken = ;")).toBe(false)
        expect(matchesSourceLine(file, 2, "const broken = ;")).toBe(true)
    })
})
