import { describe, it, expect, afterEach } from "vitest"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs"
import { tmpdir } from "os"
import path from "path"
import { fileURLToPath } from "url"
import { runDoctor } from "../../src/doctor/index.js"
import { doctorReport } from "../../src/doctor/render.js"

const CLEAN_APP = fileURLToPath(new URL("./fixtures/clean-app", import.meta.url))

type App = {
    dir: string
    write: (rel: string, text: string) => void
    rm: (rel: string) => void
    json: (rel: string, edit: (value: any) => void) => void
}
type Fault = { id: string; what: string; expect: string[]; apply: (app: App) => void }

const FAULTS: Fault[] = [
    { id: "F00", what: "clean app", expect: [], apply: () => {} },
    {
        id: "F01",
        what: "config.json missing NODE_SERVER_HOSTNAME",
        expect: ["PREFLIGHT-003"],
        apply: (app) => app.json("config/config.json", (config) => delete config.NODE_SERVER_HOSTNAME),
    },
    {
        id: "F02",
        what: "config.json is not valid JSON",
        expect: ["PREFLIGHT-001"],
        apply: (app) => app.write("config/config.json", '{ "NODE_SERVER_PORT": 3005,, }'),
    },
    {
        id: "F11",
        what: "_moduleAliases has the restricted @catalyst-custom",
        expect: ["PREFLIGHT-008"],
        apply: (app) =>
            app.json("package.json", (pkg) => (pkg._moduleAliases["@catalyst-custom"] = "src/custom")),
    },
]

const fault = (id: string) => FAULTS.find((f) => f.id === id)!

const apps: string[] = []

function brokenApp(fault: Fault) {
    const dir = mkdtempSync(path.join(tmpdir(), `doctor-${fault.id}-`))
    apps.push(dir)
    cpSync(CLEAN_APP, dir, { recursive: true })
    const at = (rel: string) => path.join(dir, rel)
    fault.apply({
        dir,
        write: (rel, text) => {
            mkdirSync(path.dirname(at(rel)), { recursive: true })
            writeFileSync(at(rel), text)
        },
        rm: (rel) => rmSync(at(rel), { recursive: true, force: true }),
        json: (rel, edit) => {
            const value = JSON.parse(readFileSync(at(rel), "utf8"))
            edit(value)
            writeFileSync(at(rel), JSON.stringify(value, null, 4))
        },
    })
    return dir
}

const failingCodes = (findings: { status: string; code: string | null }[]) =>
    findings.filter((f) => f.status === "fail").map((f) => f.code)

afterEach(() => {
    for (const dir of apps.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("catalyst doctor faults", () => {
    it.each(FAULTS)("$id ($what) reports $expect", async (fault) => {
        const result = await runDoctor(brokenApp(fault))

        expect(failingCodes(result.findings).sort()).toEqual([...fault.expect].sort())
        expect(doctorReport(result, []).exitCode).toBe(fault.expect.length > 0 ? 1 : 0)
    })

    it("F00 passes every check", async () => {
        const { findings, summary } = await runDoctor(brokenApp(fault("F00")))

        expect(findings.length).toBeGreaterThan(0)
        expect(findings.every((f) => f.status === "pass")).toBe(true)
        expect(summary).toEqual({ total: findings.length, failed: 0, warnings: 0, unknown: 0 })
    })

    it("reports every problem in one run", async () => {
        const both: Fault = {
            id: "F01+F11",
            what: "F01 and F11 together",
            expect: [],
            apply: (app) => (fault("F01").apply(app), fault("F11").apply(app)),
        }
        const result = await runDoctor(brokenApp(both))

        expect(failingCodes(result.findings).sort()).toEqual(["PREFLIGHT-003", "PREFLIGHT-008"])
        expect(result.summary.failed).toBe(2)
    })
})

describe("doctorReport", () => {
    it("prints each failure with its fix and docs link, and exits 1", async () => {
        const { output, exitCode } = doctorReport(await runDoctor(brokenApp(fault("F01"))), [])

        expect(output).toContain("PREFLIGHT-003")
        expect(output).toContain("NODE_SERVER_HOSTNAME key not found inside config.json")
        expect(output).toContain("Add the missing key to config.json")
        expect(output).toContain("errors/PREFLIGHT/PREFLIGHT-003.md")
        expect(exitCode).toBe(1)
    })

    it("prints {findings, summary} as JSON under --json", async () => {
        const result = await runDoctor(brokenApp(fault("F11")))
        const { output, exitCode } = doctorReport(result, ["--json"])

        const parsed = JSON.parse(output)
        expect(parsed.summary).toEqual({ total: parsed.findings.length, failed: 1, warnings: 0, unknown: 0 })
        expect(parsed.findings).toContainEqual(
            expect.objectContaining({
                kind: "check",
                status: "fail",
                severity: "error",
                code: "PREFLIGHT-008",
                file: "package.json",
                docUrl: expect.stringMatching(/PREFLIGHT-008\.md$/),
            })
        )
        expect(exitCode).toBe(1)
    })
})
