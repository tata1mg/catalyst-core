import { describe, it, expect, afterEach } from "vitest"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "fs"
import { tmpdir } from "os"
import path from "path"
import { fileURLToPath } from "url"
import { runDoctor } from "../../src/doctor/index.js"
import { doctorReport } from "../../src/doctor/render.js"
import { HOOKS, resolveHookFile } from "../../src/doctor/checks/hooks.js"
import { loadInChild } from "../../src/doctor/checks/hooksDeep.js"

const CLEAN_APP = fileURLToPath(new URL("./fixtures/clean-app", import.meta.url))
const ROOT_MODULES = fileURLToPath(new URL("../../../../node_modules", import.meta.url))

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
        id: "F07",
        what: "getRoutes = [] (not a function)",
        expect: ["PREFLIGHT-019"],
        apply: (app) =>
            app.write(
                "src/js/routes/utils.js",
                `import routes from "./index.js"\nexport const preparedRoutes = () => []\nexport const getRoutes = []\n`
            ),
    },
    {
        id: "F08",
        what: "getRoutes export removed",
        expect: ["PREFLIGHT-018"],
        apply: (app) =>
            app.write(
                "src/js/routes/utils.js",
                `import routes from "./index.js"\nexport const preparedRoutes = () => []\n`
            ),
    },
    {
        id: "F09",
        what: "server/server.js has no addMiddlewares export",
        expect: ["PREFLIGHT-012"],
        apply: (app) => app.write("server/server.js", `export function addMiddleware(app) {}\n`),
    },
    {
        id: "F10",
        what: "server/server.js deleted",
        expect: ["PREFLIGHT-012"],
        apply: (app) => app.rm("server/server.js"),
    },
    {
        id: "F11",
        what: "_moduleAliases has the restricted @catalyst-custom",
        expect: ["PREFLIGHT-008"],
        apply: (app) =>
            app.json("package.json", (pkg) => (pkg._moduleAliases["@catalyst-custom"] = "src/custom")),
    },
    {
        id: "F12",
        what: "preServerInit = 123",
        expect: ["PREFLIGHT-011"],
        apply: (app) => app.write("server/index.js", `export const preServerInit = 123\n`),
    },
    {
        id: "F13",
        what: "store default export = 123",
        expect: ["PREFLIGHT-017"],
        apply: (app) => app.write("src/js/store/index.js", `export default 123\n`),
    },
    {
        id: "F14",
        what: "server/document.js default = 123",
        expect: ["PREFLIGHT-021"],
        apply: (app) => app.write("server/document.js", `export default 123\n`),
    },
    {
        id: "F16",
        what: "server/document.js deleted (every GET 500s)",
        expect: ["PREFLIGHT-020"],
        apply: (app) => app.rm("server/document.js"),
    },
    {
        id: "F17",
        what: "server/document.js default = class component (the handler calls it as a function)",
        expect: ["PREFLIGHT-021"],
        apply: (app) => app.write("server/document.js", CLASS_DOCUMENT),
    },
]

const CLASS_DOCUMENT = `import React from "react"
class Document extends React.Component { render() { return <html><body /></html> } }
export default Document
`

const fault = (id: string) => FAULTS.find((f) => f.id === id)!

const ROUTES_HEAD = `import routes from "./index.js"\n`
const IMPL = `${ROUTES_HEAD}export const getRoutes = () => routes\n`

// Export shapes that are hard to read without running the file, with what the
// real loader sees (expect) and whether the static check can tell (staticKnows).
// From the prototype's q1-edges run, except E09: a class document is
// PREFLIGHT-021 because the handler calls it as a function.
type Edge = Fault & { hook: string; staticKnows: boolean; loads?: false }
const EDGES: Edge[] = [
    {
        id: "E01",
        what: "imported binding re-exported",
        hook: "hook-getRoutes",
        expect: [],
        staticKnows: true,
        apply: (app) => {
            app.write("src/js/routes/impl.js", IMPL)
            app.write(
                "src/js/routes/utils.js",
                `import { getRoutes as g } from "./impl.js"\nexport const preparedRoutes = () => []\nexport const getRoutes = g\n`
            )
        },
    },
    {
        id: "E02",
        what: "export {x} from a relative file",
        hook: "hook-getRoutes",
        expect: [],
        staticKnows: true,
        apply: (app) => {
            app.write("src/js/routes/impl.js", IMPL)
            app.write(
                "src/js/routes/utils.js",
                `export const preparedRoutes = () => []\nexport { getRoutes } from "./impl.js"\n`
            )
        },
    },
    {
        id: "E03",
        what: "export * from a relative file",
        hook: "hook-getRoutes",
        expect: [],
        staticKnows: true,
        apply: (app) => {
            app.write("src/js/routes/impl.js", IMPL)
            app.write(
                "src/js/routes/utils.js",
                `export const preparedRoutes = () => []\nexport * from "./impl.js"\n`
            )
        },
    },
    {
        id: "E04",
        what: "routes/utils.ts with TS syntax",
        hook: "hook-getRoutes",
        expect: [],
        staticKnows: true,
        apply: (app) => {
            app.rm("src/js/routes/utils.js")
            app.write(
                "src/js/routes/utils.ts",
                `${ROUTES_HEAD}type R = { path: string }[]\nexport const preparedRoutes = (): R => []\nexport const getRoutes = (): R => routes as R\n`
            )
        },
    },
    {
        id: "E05",
        what: "getRoutes wrapped in a call",
        hook: "hook-getRoutes",
        expect: [],
        staticKnows: false,
        apply: (app) =>
            app.write(
                "src/js/routes/utils.js",
                `${ROUTES_HEAD}const once = (f) => f\nexport const preparedRoutes = () => []\nexport const getRoutes = once(() => routes)\n`
            ),
    },
    {
        id: "E06",
        what: "preServerInit inside export default {}",
        hook: "hook-preServerInit",
        expect: [],
        staticKnows: true,
        apply: (app) => app.write("server/index.js", `export default { preServerInit: () => {} }\n`),
    },
    {
        id: "E07",
        what: "CommonJS server/server.js",
        hook: "hook-addMiddlewares",
        expect: ["PREFLIGHT-012"],
        staticKnows: true,
        apply: (app) => app.write("server/server.js", `module.exports = { addMiddlewares(app) {} }\n`),
    },
    {
        id: "E08",
        what: "document = React.memo(Doc)",
        hook: "hook-document",
        expect: ["PREFLIGHT-021"],
        staticKnows: false,
        apply: (app) =>
            app.write(
                "server/document.js",
                `import React from "react"\nfunction Document() { return <html><body /></html> }\nexport default React.memo(Document)\n`
            ),
    },
    {
        id: "E09",
        what: "document is a class component",
        hook: "hook-document",
        expect: ["PREFLIGHT-021"],
        staticKnows: true,
        apply: (app) => app.write("server/document.js", CLASS_DOCUMENT),
    },
    {
        id: "E10",
        what: "store default = an imported function",
        hook: "hook-store",
        expect: [],
        staticKnows: false,
        apply: (app) =>
            app.write(
                "src/js/store/index.js",
                `import { createStore } from "redux"\nexport default createStore\n`
            ),
    },
    {
        id: "E11",
        what: "routes/utils.js syntax error",
        hook: "hook-getRoutes",
        expect: [],
        staticKnows: false,
        loads: false,
        apply: (app) => app.write("src/js/routes/utils.js", `export const getRoutes = () => {\n`),
    },
    {
        id: "E12",
        what: "routes/utils.jsx",
        hook: "hook-getRoutes",
        expect: [],
        staticKnows: true,
        apply: (app) => {
            app.rm("src/js/routes/utils.js")
            app.write(
                "src/js/routes/utils.jsx",
                `${ROUTES_HEAD}export const preparedRoutes = () => []\nexport const getRoutes = () => routes\n`
            )
        },
    },
    {
        id: "E13",
        what: "conditional export",
        hook: "hook-preServerInit",
        expect: ["PREFLIGHT-011"],
        staticKnows: false,
        apply: (app) =>
            app.write("server/index.js", `export const preServerInit = process.env.NOPE ? () => {} : 42\n`),
    },
    {
        id: "E14",
        what: "document wrapped in a HOC that returns a function",
        hook: "hook-document",
        expect: [],
        staticKnows: false,
        apply: (app) =>
            app.write(
                "server/document.js",
                `const withX = (C) => (p) => <C {...p} />\nfunction Document() { return <html><body /></html> }\nexport default withX(Document)\n`
            ),
    },
    {
        id: "E15",
        what: "getRoutes taken from an object by destructuring, then exported",
        hook: "hook-getRoutes",
        expect: [],
        staticKnows: false,
        apply: (app) =>
            app.write(
                "src/js/routes/utils.js",
                `const { getRoutes, ...rest } = { getRoutes: () => [] }\nlet x\nfor (x of []);\nexport const preparedRoutes = () => []\nexport { getRoutes, rest }\n`
            ),
    },
    {
        id: "E16",
        what: "getRoutes destructured from an array in the export",
        hook: "hook-getRoutes",
        expect: [],
        staticKnows: false,
        apply: (app) =>
            app.write(
                "src/js/routes/utils.js",
                `export const preparedRoutes = () => []\nexport const [getRoutes = () => [], ...rest] = []\n`
            ),
    },
    {
        id: "E17",
        what: "preServerInit = 0n",
        hook: "hook-preServerInit",
        expect: ["PREFLIGHT-010"],
        staticKnows: true,
        apply: (app) => app.write("server/index.js", `export const preServerInit = 0n\n`),
    },
    {
        id: "E18",
        what: "preServerInit = null",
        hook: "hook-preServerInit",
        expect: ["PREFLIGHT-010"],
        staticKnows: true,
        apply: (app) => app.write("server/index.js", `export const preServerInit = null\n`),
    },
    {
        id: "E19",
        what: "preServerInit = a template string with text",
        hook: "hook-preServerInit",
        expect: ["PREFLIGHT-011"],
        staticKnows: true,
        apply: (app) => app.write("server/index.js", "export const preServerInit = `init`\n"),
    },
    {
        id: "E20",
        what: "preServerInit = a template string of expressions only",
        hook: "hook-preServerInit",
        expect: ["PREFLIGHT-011"],
        staticKnows: false,
        apply: (app) => app.write("server/index.js", "const a = 1\nexport const preServerInit = `${a}`\n"),
    },
    {
        id: "E21",
        what: "preServerInit = undefined",
        hook: "hook-preServerInit",
        expect: [],
        staticKnows: true,
        apply: (app) => app.write("server/index.js", `export const preServerInit = undefined\n`),
    },
    {
        id: "E22",
        what: "getRoutes imported from a path without its extension",
        hook: "hook-getRoutes",
        expect: [],
        staticKnows: true,
        apply: (app) => {
            app.write("src/js/routes/impl.js", IMPL)
            app.write(
                "src/js/routes/utils.js",
                `import { getRoutes as g } from "./impl"\nexport const preparedRoutes = () => []\nexport const getRoutes = g\n`
            )
        },
    },
    {
        id: "E23",
        what: "CommonJS routes/utils.js",
        hook: "hook-getRoutes",
        expect: [],
        staticKnows: false,
        loads: false,
        apply: (app) => app.write("src/js/routes/utils.js", `module.exports = { getRoutes: () => [] }\n`),
    },
    {
        id: "E24",
        what: "default-exported document function reassigned to a number",
        hook: "hook-document",
        expect: ["PREFLIGHT-021"],
        staticKnows: false,
        apply: (app) =>
            app.write("server/document.js", `export default function Document() {}\nDocument = 1\n`),
    },
    {
        id: "E25",
        what: "routes/utils.ts exports getRoutes as an enum",
        hook: "hook-getRoutes",
        expect: ["PREFLIGHT-019"],
        staticKnows: false,
        apply: (app) => {
            app.rm("src/js/routes/utils.js")
            app.write(
                "src/js/routes/utils.ts",
                `export const preparedRoutes = () => []\nexport enum getRoutes { A }\n`
            )
        },
    },
]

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

describe("static hook check on hard export shapes", () => {
    it.each(EDGES)("$id ($what)", async (edge) => {
        const { findings } = await runDoctor(brokenApp(edge))
        const hook = findings.find((f) => f.id === edge.hook)!

        if (edge.staticKnows) {
            expect(hook.status).toBe(edge.expect.length ? "fail" : "pass")
            expect(failingCodes(findings)).toEqual(edge.expect)
        } else {
            expect(hook.status).toBe("unknown")
            expect(hook.message).toContain("catalyst doctor --deep")
            expect(failingCodes(findings)).toEqual([])
        }
    })
})

describe("catalyst doctor --deep", () => {
    // Loads each app through node-loader and Vite, so it needs the packages the
    // shapes import.
    function loadableApp(fault: Fault) {
        const dir = brokenApp(fault)
        mkdirSync(path.join(dir, "node_modules"), { recursive: true })
        for (const name of ["react", "react-dom", "redux"]) {
            rmSync(path.join(dir, "node_modules", name), { recursive: true, force: true })
            symlinkSync(path.join(ROOT_MODULES, name), path.join(dir, "node_modules", name))
        }
        return dir
    }

    it.each([...EDGES, fault("F00")])(
        "$id ($what) reports what the loader sees",
        async (edge: Fault & Partial<Edge>) => {
            const { findings } = await runDoctor(loadableApp(edge), { deep: true })

            expect(findings.filter((f) => f.id.startsWith("hook-"))).toHaveLength(5)
            if (edge.loads === false) {
                const hook = findings.find((f) => f.id === edge.hook)!
                expect(hook.status).toBe("unknown")
                expect(hook.message).toContain("could not be loaded")
            } else {
                expect(findings.filter((f) => f.status !== "pass" && f.status !== "fail")).toEqual([])
            }
            expect(failingCodes(findings)).toEqual(edge.expect)
        },
        30_000
    )

    it("keeps the static failure when the file also fails to load", async () => {
        const brokenImport: Fault = {
            id: "F07+import",
            what: "F07 with an import that does not resolve",
            expect: ["PREFLIGHT-019"],
            apply: (app) =>
                app.write("src/js/routes/utils.js", `import "./missing.js"\nexport const getRoutes = []\n`),
        }
        const { findings } = await runDoctor(loadableApp(brokenImport), { deep: true })

        expect(failingCodes(findings)).toEqual(["PREFLIGHT-019"])
    }, 30_000)

    it("stops a hook file that ignores SIGTERM and never finishes loading", async () => {
        const stuck: Fault = {
            id: "stuck",
            what: "server/index.js handles SIGTERM and never settles",
            expect: [],
            apply: (app) =>
                app.write(
                    "server/index.js",
                    `process.on("SIGTERM", () => {})\nsetInterval(() => {}, 1000)\nawait new Promise(() => {})\nexport const preServerInit = () => {}\n`
                ),
        }
        const dir = loadableApp(stuck)
        const hook = HOOKS.find((h) => h.id === "hook-preServerInit")!
        const file = resolveHookFile(dir, hook)

        await expect(
            loadInChild(
                dir,
                [{ id: hook.id, file, exportName: hook.exportName, loadedBy: hook.loadedBy }],
                1000
            )
        ).rejects.toThrow(/stopped by SIGKILL$/)
    }, 30_000)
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
