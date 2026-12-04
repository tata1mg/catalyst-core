// The doctor tool against the real catalyst-core/doctor build (dist/, made by
// `npm run prepare`, which root `npm ci` runs).
const fs = require("fs")
const os = require("os")
const path = require("path")
const { init, handle_doctor }: typeof import("../tools/doctor.js") = require("../tools/doctor.js")

const CATALYST_CORE = path.join(__dirname, "..", "..")
const CLEAN_APP = path.join(CATALYST_CORE, "test", "doctor", "fixtures", "clean-app")
const ROOT_MODULES = path.join(CATALYST_CORE, "..", "..", "node_modules")

const apps: string[] = []

function app(catalystCore: string | null) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-doctor-"))
    apps.push(dir)
    fs.cpSync(CLEAN_APP, dir, { recursive: true })
    if (catalystCore) {
        fs.mkdirSync(path.join(dir, "node_modules"))
        fs.symlinkSync(catalystCore, path.join(dir, "node_modules", "catalyst-core"), "dir")
        for (const name of ["react", "react-dom", "react-router"])
            fs.symlinkSync(path.join(ROOT_MODULES, name), path.join(dir, "node_modules", name), "dir")
    }
    return dir
}

function fakeCatalystCore(exports: Record<string, string>) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-doctor-core-"))
    apps.push(dir)
    const pkg = {
        name: "catalyst-core",
        version: "0.3.0",
        type: "module",
        exports,
    }
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify(pkg))
    return dir
}

function editConfig(dir: string, edit: (config: any) => void) {
    const file = path.join(dir, "config", "config.json")
    const config = JSON.parse(fs.readFileSync(file, "utf8"))
    edit(config)
    fs.writeFileSync(file, JSON.stringify(config))
}

beforeAll(() => {
    if (!fs.existsSync(path.join(CATALYST_CORE, "dist", "doctor", "index.js"))) {
        throw new Error("dist/doctor is missing: run npm run prepare in packages/catalyst-core")
    }
})

afterEach(() => {
    for (const dir of apps.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

describe("doctor tool", () => {
    it("returns the failing code with its remediation and docs link", async () => {
        const dir = app(CATALYST_CORE)
        editConfig(dir, (config) => delete config.NODE_SERVER_HOSTNAME)

        const result = await handle_doctor({ project_path: dir })

        if ("error" in result) throw new Error(result.error)
        const failed = result.findings.filter((f) => f.status === "fail" && f.severity === "error")
        expect(failed.map((f) => f.code)).toEqual(["PREFLIGHT-003"])
        expect(failed[0]).toMatchObject({ severity: "error", file: "config/config.json" })
        expect(failed[0].remediation).toBeTruthy()
        expect(failed[0].docUrl).toContain("PREFLIGHT-003.md")
        expect(result.summary).toMatchObject({ total: result.findings.length, failed: 1, unknown: 0 })
    })

    it("defaults to the project the server runs in", async () => {
        const dir = app(CATALYST_CORE)
        fs.writeFileSync(path.join(dir, "config", "config.json"), "{ not json")
        init({ dir })

        const result = await handle_doctor()

        if ("error" in result) throw new Error(result.error)
        const errors = result.findings.filter((f) => f.status === "fail" && f.severity === "error")
        expect(errors.map((f) => f.code)).toEqual(["PREFLIGHT-001"])
    })

    it("runs deep checks only when deep is exactly true", async () => {
        const stub = fakeCatalystCore({ "./doctor": "./doctor.js" })
        fs.writeFileSync(
            path.join(stub, "doctor.js"),
            "export const runDoctor = async (root, options) => ({ findings: [], summary: {}, options })"
        )
        const dir = app(stub)
        const deepOf = async (args: object) =>
            ((await handle_doctor({ project_path: dir, ...args })) as any).options.deep

        expect(await deepOf({})).toBe(false)
        expect(await deepOf({ deep: "true" })).toBe(false)
        expect(await deepOf({ deep: true })).toBe(true)
    })

    const PACKAGE_JSON = { "./package.json": "./package.json" }
    it.each<{ what: string; exports: Record<string, string>; says: RegExp }>([
        {
            what: "predates doctor",
            exports: PACKAGE_JSON,
            says: /^catalyst-core 0\.3\.0 in .* predates catalyst doctor/,
        },
        {
            what: "predates doctor and hides package.json",
            exports: { ".": "./index.js" },
            says: /^catalyst-core in .* predates catalyst doctor/,
        },
        {
            what: "exports doctor but is unbuilt",
            exports: { ...PACKAGE_JSON, "./doctor": "./dist/doctor/index.js" },
            says: /^catalyst-core 0\.3\.0 in .* build is missing/,
        },
    ])("tells the developer what to do when catalyst-core $what", async ({ exports, says }) => {
        const result = await handle_doctor({ project_path: app(fakeCatalystCore(exports)) })

        expect(result).toEqual({ error: expect.stringMatching(says) })
    })

    it("asks for npm install when catalyst-core is missing", async () => {
        const result = await handle_doctor({ project_path: app(null) })

        expect(result).toEqual({ error: expect.stringContaining("not installed") })
    })
})
