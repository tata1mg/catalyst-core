import { describe, it, expect, afterEach } from "vitest"
import {
    cpSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    renameSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from "fs"
import { tmpdir } from "os"
import path from "path"
import { fileURLToPath } from "url"
import { runDoctor } from "../../src/doctor/index.js"
import { doctorReport } from "../../src/doctor/render.js"
import { HOOKS, resolveHookFile } from "../../src/doctor/checks/hooks.js"
import { loadInChild } from "../../src/doctor/checks/hooksDeep.js"
import { failed } from "../../src/doctor/finding.js"
import { CONFIG_CHECKS } from "../../src/doctor/checks/config.js"
import { createError, ERROR_CODES } from "../../src/errors/index.js"

const CLEAN_APP = fileURLToPath(new URL("./fixtures/clean-app", import.meta.url))
const ROOT_MODULES = fileURLToPath(new URL("../../../../node_modules", import.meta.url))
const CATALYST_CORE = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"))

type App = {
    dir: string
    write: (rel: string, text: string) => void
    rm: (rel: string) => void
    json: (rel: string, edit: (value: any) => void) => void
}
// expect lists failing codes; a warning-severity one is written "CODE warning".
// passes names a check that must run and pass. env is the environment doctor
// sees, empty unless given.
type Fault = {
    id: string
    what: string
    expect: string[]
    passes?: string
    node?: string
    env?: Record<string, string>
    apply: (app: App) => void
}

const pkgJson = (fields: object) => JSON.stringify(fields, null, 4)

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
        id: "F03",
        what: "Node 20.15.1 (catalyst-core engines >=22.12)",
        expect: ["PREFLIGHT-023"],
        node: "v20.15.1",
        apply: () => {},
    },
    {
        id: "F04",
        what: "app on react 18.3.1 while catalyst-core keeps its own react 19.0.0",
        expect: ["PREFLIGHT-024", "PREFLIGHT-025"],
        apply: (app) => {
            app.json("package.json", (pkg) => (pkg.dependencies.react = "^18.3.1"))
            app.json("node_modules/react/package.json", (react) => (react.version = "18.3.1"))
            app.write(
                "node_modules/catalyst-core/node_modules/react/package.json",
                pkgJson({ name: "react", version: "19.0.0" })
            )
        },
    },
    {
        id: "F05",
        what: "react-router not installed",
        expect: ["PREFLIGHT-026", "PREFLIGHT-026"],
        apply: (app) => app.rm("node_modules/react-router"),
    },
    {
        id: "F06",
        what: "express-static-gzip declared by the app but not installed",
        expect: ["PREFLIGHT-026", "PREFLIGHT-026"],
        apply: (app) => {
            app.json("package.json", (pkg) => (pkg.dependencies["express-static-gzip"] = "^2.1.7"))
            app.rm("node_modules/express-static-gzip")
        },
    },
    {
        id: "F18",
        what: "catalyst-core linked from a workspace at a version outside the app's range",
        expect: ["PREFLIGHT-024 warning"],
        apply: (app) => {
            app.json("package.json", (pkg) => (pkg.dependencies["catalyst-core"] = "1.0.0"))
            renameSync(path.join(app.dir, "node_modules/catalyst-core"), path.join(app.dir, "packages-core"))
            symlinkSync("../packages-core", path.join(app.dir, "node_modules/catalyst-core"))
        },
    },
    {
        id: "F22",
        what: "catalyst-core linked from a workspace that has its own react",
        expect: ["PREFLIGHT-025"],
        apply: (app) => {
            renameSync(path.join(app.dir, "node_modules/catalyst-core"), path.join(app.dir, "workspace-core"))
            symlinkSync("../workspace-core", path.join(app.dir, "node_modules/catalyst-core"))
            app.write(
                "workspace-core/node_modules/react/package.json",
                pkgJson({ name: "react", version: "19.0.0" })
            )
        },
    },
    {
        id: "F19",
        what: "catalyst-core resolves redux 5.0.1 but declares ^4.2.1",
        expect: ["PREFLIGHT-024"],
        apply: (app) => app.json("node_modules/redux/package.json", (redux) => (redux.version = "5.0.1")),
    },
    {
        id: "F20",
        what: "package.json asks for react-router ^7.20.0 but 7.18.2 is installed",
        expect: ["PREFLIGHT-024"],
        apply: (app) => app.json("package.json", (pkg) => (pkg.dependencies["react-router"] = "^7.20.0")),
    },
    {
        id: "I427",
        what: "#427: catalyst-core 0.3.0-beta.3 depended on react-helmet-async 1.3.0, whose peer range excludes React 19",
        expect: ["PREFLIGHT-024 warning"],
        apply: (app) => {
            app.json("node_modules/catalyst-core/package.json", (core) => {
                core.dependencies["react-helmet-async"] = "^1.3.0"
            })
            app.write(
                "node_modules/react-helmet-async/package.json",
                pkgJson({
                    name: "react-helmet-async",
                    version: "1.3.0",
                    peerDependencies: { react: "^16.6.0 || ^17.0.0 || ^18.0.0" },
                })
            )
        },
    },
    {
        id: "F21",
        what: "a catalyst-core dependency survives only nested under another package, as esbuild did after npm prune in #539",
        expect: ["PREFLIGHT-026"],
        apply: (app) => {
            app.rm("node_modules/sass")
            app.write(
                "node_modules/vite/node_modules/sass/package.json",
                pkgJson({ name: "sass", version: "1.89.2" })
            )
        },
    },
    {
        id: "I514",
        what: "#514: react-redux 9's optional peer redux ^5 is installed at 4.2.1; an absent optional peer stays quiet",
        expect: ["PREFLIGHT-024 warning"],
        apply: (app) =>
            app.write(
                "node_modules/react-redux/package.json",
                pkgJson({
                    name: "react-redux",
                    version: "9.3.0",
                    peerDependencies: { redux: "^5.0.0", "@types/react-absent": "^19" },
                    peerDependenciesMeta: {
                        redux: { optional: true },
                        "@types/react-absent": { optional: true },
                    },
                })
            ),
    },
    {
        id: "I26",
        what: "#26: an edited config.json whose port and client key list the server and build cannot use",
        expect: ["PREFLIGHT-027", "PREFLIGHT-027"],
        apply: (app) =>
            app.json("config/config.json", (config) => {
                config.NODE_SERVER_PORT = "30o5"
                config.CLIENT_ENV_VARIABLES = "API_URL"
            }),
    },
    {
        id: "F23",
        what: 'CSP_NONCE_ENABLE is the string "true", which leaves CSP nonces off',
        expect: ["PREFLIGHT-027 warning"],
        apply: (app) => app.json("config/config.json", (config) => (config.CSP_NONCE_ENABLE = "true")),
    },
    {
        id: "F28",
        what: "NODE_SERVER_PORT is -1",
        expect: ["PREFLIGHT-027"],
        apply: (app) => app.json("config/config.json", (config) => (config.NODE_SERVER_PORT = -1)),
    },
    {
        id: "I296",
        what: "#296: config.json sets PORT 3000 while the platform set PORT=8080",
        expect: ["PREFLIGHT-028 warning"],
        env: { PORT: "8080" },
        apply: (app) => app.json("config/config.json", (config) => (config.PORT = "3000")),
    },
    {
        id: "F24",
        what: "config.json repeats the environment's PORT, and sets NODE_ENV, which the CLI always sets",
        expect: [],
        passes: "config-env-shadow",
        env: { PORT: "3000", NODE_ENV: "production" },
        apply: (app) =>
            app.json("config/config.json", (config) => {
                config.PORT = 3000
                config.NODE_ENV = "development"
            }),
    },
    {
        id: "I299",
        what: "#299: deployed with NODE_SERVER_HOSTNAME 0.0.0.0 and PUBLIC_STATIC_ASSET_URL left at http://localhost:3005",
        expect: ["PREFLIGHT-029 warning"],
        apply: (app) => app.json("config/config.json", (config) => (config.NODE_SERVER_HOSTNAME = "0.0.0.0")),
    },
    {
        id: "F25",
        what: 'served on 0.0.0.0 with PUBLIC_STATIC_ASSET_URL "", so asset URLs are relative',
        expect: [],
        passes: "config-asset-url",
        apply: (app) =>
            app.json("config/config.json", (config) => {
                config.NODE_SERVER_HOSTNAME = "0.0.0.0"
                config.PUBLIC_STATIC_ASSET_URL = ""
            }),
    },
    {
        id: "F26",
        what: "CSP_NONCE_ENABLED, a lower-case otel_enable and NODE_SERVER_HOST in config.json",
        expect: ["PREFLIGHT-030 warning", "PREFLIGHT-030 warning", "PREFLIGHT-030 warning"],
        apply: (app) =>
            app.json("config/config.json", (config) => {
                config.CSP_NONCE_ENABLED = true
                config.otel_enable = true
                config.NODE_SERVER_HOST = "localhost"
            }),
    },
    {
        id: "F27",
        what: "app keys API_CONFIG, DB_CONFIG and LOGGER_CONFIG, which only resemble AI_CONFIG",
        expect: [],
        passes: "config-key-spelling",
        apply: (app) =>
            app.json("config/config.json", (config) => {
                config.API_CONFIG = {}
                config.DB_CONFIG = {}
                config.LOGGER_CONFIG = {}
            }),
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
    {
        id: "F15",
        what: "three at once: config key missing, getRoutes not a function, react-router not installed",
        expect: ["PREFLIGHT-003", "PREFLIGHT-019", "PREFLIGHT-026", "PREFLIGHT-026"],
        apply: (app) => {
            app.json("config/config.json", (config) => delete config.BUILD_OUTPUT_PATH)
            app.write(
                "src/js/routes/utils.js",
                `export const preparedRoutes = () => []\nexport const getRoutes = {}\n`
            )
            app.rm("node_modules/react-router")
        },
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
    const write = (rel: string, text: string) => {
        mkdirSync(path.dirname(at(rel)), { recursive: true })
        writeFileSync(at(rel), text)
    }
    // node_modules holds the real catalyst-core package.json and, for each
    // package it declares, a stub at the lowest version in range.
    write("node_modules/catalyst-core/package.json", pkgJson(CATALYST_CORE))
    for (const [name, range] of Object.entries({
        ...CATALYST_CORE.dependencies,
        ...CATALYST_CORE.peerDependencies,
    }) as [string, string][]) {
        write(`node_modules/${name}/package.json`, pkgJson({ name, version: range.replace(/^[\^~>=]+/, "") }))
    }
    fault.apply({
        dir,
        write,
        rm: (rel) => rmSync(at(rel), { recursive: true, force: true }),
        json: (rel, edit) => {
            const value = JSON.parse(readFileSync(at(rel), "utf8"))
            edit(value)
            writeFileSync(at(rel), JSON.stringify(value, null, 4))
        },
    })
    return dir
}

const failingCodes = (findings: { status: string; code: string | null; severity: string }[]) =>
    findings
        .filter((f) => f.status === "fail")
        .map((f) => (f.severity === "warning" ? `${f.code} warning` : f.code))

async function runOn(fault: Fault) {
    const dir = brokenApp(fault)
    const env = fault.env ?? {}
    if (!fault.node) return runDoctor(dir, { env })
    const real = Object.getOwnPropertyDescriptor(process, "version")!
    Object.defineProperty(process, "version", { ...real, value: fault.node })
    try {
        return await runDoctor(dir, { env })
    } finally {
        Object.defineProperty(process, "version", real)
    }
}

afterEach(() => {
    for (const dir of apps.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("catalyst doctor faults", () => {
    it.each(FAULTS)("$id ($what) reports $expect", async (fault) => {
        const result = await runOn(fault)

        expect(failingCodes(result.findings).sort()).toEqual([...fault.expect].sort())
        if (fault.passes) {
            expect(result.findings).toContainEqual(
                expect.objectContaining({ id: fault.passes, status: "pass" })
            )
        }
        const errors = fault.expect.filter((code) => !code.endsWith(" warning"))
        expect(doctorReport(result, []).exitCode).toBe(errors.length > 0 ? 1 : 0)
    })

    it("F00 passes every check", async () => {
        const { findings, summary } = await runOn(fault("F00"))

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
        const result = await runOn(both)

        expect(failingCodes(result.findings).sort()).toEqual(["PREFLIGHT-003", "PREFLIGHT-008"])
        expect(result.summary.failed).toBe(2)
    })
})

describe("static hook check on hard export shapes", () => {
    it.each(EDGES)("$id ($what)", async (edge) => {
        const { findings } = await runDoctor(brokenApp(edge), { env: {} })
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
            const { findings } = await runDoctor(loadableApp(edge), { deep: true, env: {} })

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
        const { findings } = await runDoctor(loadableApp(brokenImport), { deep: true, env: {} })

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

// Configs of the example apps, the create-catalyst-app template and the docs
// site: each config row must pass on every one of them.
const REPO = fileURLToPath(new URL("../../../../", import.meta.url))
const EXAMPLE_CONFIGS = [
    "examples/catalyst-core-test/config/config.json",
    "examples/webmcp-poc/config/config.template.json",
    "examples/useai/config/config.template.json",
    "examples/error-catalog/config/config.template.json",
    "packages/create-catalyst-app/templates/common/config/config.json",
    "docs/config/config_template.json",
]

const CONFIG_ROWS = ["config-values", "config-env-shadow", "config-asset-url", "config-key-spelling"]

describe("config checks on example app configs", () => {
    it.each(EXAMPLE_CONFIGS)("%s passes every config check", async (rel) => {
        const config = JSON.parse(readFileSync(path.join(REPO, rel), "utf8"))
        const project = {
            root: path.dirname(path.join(REPO, rel)),
            readJson: () => ({ value: config, error: null }),
            resolvePackage: () => null,
            env: {},
        }

        const findings = (await Promise.all(CONFIG_CHECKS.map((check) => check.run(project)))).flat()

        expect(findings.map((f) => [f.id, f.status])).toEqual(CONFIG_ROWS.map((id) => [id, "pass"]))
    })
})

describe("doctorReport", () => {
    it("prints each failure with its fix and docs link, and exits 1", async () => {
        const { output, exitCode } = doctorReport(await runOn(fault("F01")), [])

        expect(output).toContain("PREFLIGHT-003")
        expect(output).toContain("NODE_SERVER_HOSTNAME key not found inside config.json")
        expect(output).toContain("Add the missing key to config.json")
        expect(output).toContain("errors/PREFLIGHT/PREFLIGHT-003.md")
        expect(exitCode).toBe(1)
    })

    it("tells a mismatched react/react-dom pair to move to catalyst-core's react", async () => {
        const { output } = doctorReport(await runOn(fault("F04")), [])

        const text = output.replace(/\x1b\[[0-9;]*m/g, "").replace(/\s+/g, " ")
        const react = CATALYST_CORE.dependencies.react
        expect(text).toContain("react 18.3.1 and react-dom 19.0.0 are installed")
        expect(text).toContain(`npm install react@${react} react-dom@${react}`)
        expect(text).toContain(
            "catalyst-core loads react 19.0.0 from node_modules/catalyst-core/node_modules/react"
        )
    })

    it("blames the link when a linked catalyst-core brings its own react", async () => {
        const { output } = doctorReport(await runOn(fault("F22")), [])

        const text = output.replace(/\x1b\[[0-9;]*m/g, "").replace(/\s+/g, " ")
        expect(text).toMatch(
            /catalyst-core is linked from \S+workspace-core, so it loads react from that tree/
        )
    })

    it("names a key that shadows the environment without printing either value", async () => {
        const leak: Fault = {
            id: "I296-secret",
            what: "an API key in both config.json and the environment",
            expect: [],
            env: { OPENAI_API_KEY: "sk-from-env" },
            apply: (app) =>
                app.json("config/config.json", (config) => (config.OPENAI_API_KEY = "sk-from-config")),
        }
        const result = await runOn(leak)

        for (const argv of [[], ["--json"], ["--debug"]]) {
            const { output } = doctorReport(result, argv)
            expect(output).toContain("OPENAI_API_KEY")
            expect(output).not.toMatch(/sk-from-(env|config)/)
        }
    })

    it("names the Catalyst key a misspelt one was meant to be", async () => {
        const { output } = doctorReport(await runOn(fault("F26")), [])

        const text = output.replace(/\x1b\[[0-9;]*m/g, "").replace(/\s+/g, " ")
        expect(text).toContain(
            "has CSP_NONCE_ENABLED, which Catalyst does not read. Did you mean CSP_NONCE_ENABLE?"
        )
        expect(text).toContain("has otel_enable, which Catalyst does not read. Did you mean OTEL_ENABLE?")
        expect(text).toContain(
            "has NODE_SERVER_HOST, which Catalyst does not read. Did you mean NODE_SERVER_HOSTNAME?"
        )
    })

    it("labels a warning-severity failure as a warning and exits 0", () => {
        const check = {
            id: "some-check",
            tier: "doctor" as const,
            severity: "warning" as const,
            run: () => [],
        }
        const finding = failed(check, createError(ERROR_CODES.PREFLIGHT_CONFIG_KEY_MISSING))
        const summary = { total: 1, failed: 0, warnings: 1, unknown: 0 }

        const { output, exitCode } = doctorReport({ findings: [finding], summary }, [])

        const plain = output.replace(/\x1b\[[0-9;]*m/g, "")
        expect(plain).toContain("warning PREFLIGHT-003  some-check")
        expect(plain).not.toMatch(/\berror\b/)
        expect(exitCode).toBe(0)
    })

    it("prints {findings, summary} as JSON under --json", async () => {
        const result = await runOn(fault("F11"))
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
