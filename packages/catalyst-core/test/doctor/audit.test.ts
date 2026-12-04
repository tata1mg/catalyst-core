import { describe, it, expect, afterEach } from "vitest"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "fs"
import { tmpdir } from "os"
import path from "path"
import { fileURLToPath } from "url"
import { matchRoutes } from "react-router"
import { AUDIT_CHECK } from "../../src/doctor/checks/audit.js"
import { createProject } from "../../src/doctor/checks/index.js"

const REPO = fileURLToPath(new URL("../../../../", import.meta.url))
const TEMPLATES = path.join(REPO, "packages/create-catalyst-app/templates")
const ALIASES = JSON.stringify({ _moduleAliases: { "@containers": "src/js/containers" } })

const scratch: string[] = []
afterEach(() => {
    for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function app(files: Record<string, string>) {
    const dir = mkdtempSync(path.join(tmpdir(), "catalyst-audit-"))
    scratch.push(dir)
    for (const [rel, text] of Object.entries({ "package.json": ALIASES, ...files })) {
        mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
        writeFileSync(path.join(dir, rel), text)
    }
    return dir
}

const audit = async (dir: string) => AUDIT_CHECK.run(createProject(dir, {}))

/** "CODE file:line" for each failure, sorted. */
async function problems(files: Record<string, string>) {
    const findings = await audit(app(files))
    return findings
        .filter((f) => f.status === "fail")
        .map((f) => `${f.code} ${f.file}:${f.line}`)
        .sort()
}

const ROUTES = "src/js/routes/index.js"

// The prototype's planted app: eight planted mistakes, of which the two
// "absolute child repeats its parent" ones are legal React Router and must stay quiet.
const PLANTED = {
    "src/js/containers/ClientOk/ClientOk.ts":
        "export default function ClientOk() { return null }\n" +
        "ClientOk.serverFetcher = async ({ searchParams }: any) => ({ page: searchParams.page })\n",
    "src/js/containers/Direct/Direct.js":
        "const Direct = () => <div />\n" +
        'Direct.serverFetcher = async ({ searchParams }) => searchParams.get("q")\n' +
        "export default Direct\n",
    "src/js/containers/Lazy/Lazy.jsx":
        "const Lazy = () => <div />\n" +
        "Lazy.serverFetcher = async (props) => {\n" +
        '    const page = props.searchParams.get("page")\n' +
        "    return { page }\n" +
        "}\n" +
        'Lazy.clientFetcher = async ({ searchParams }) => searchParams.get("page")\n' +
        "export default Lazy\n",
    "src/js/containers/Plain/Plain.js": "const Plain = () => <div />\nexport default Plain\n",
    "src/js/containers/Renamed/Renamed.tsx":
        "const Renamed = (): JSX.Element => <div />\n" +
        "async function serverData({ searchParams: sp }: { searchParams: Record<string, string> }) {\n" +
        '    return sp.has("x")\n' +
        "}\n" +
        "Renamed.serverFetcher = serverData\n" +
        "export default Renamed\n",
    "src/js/pages/Meta.jsx":
        'const Meta = () => <div />\nMeta.setMetaData = () => [<title key="t">x</title>]\nexport default Meta\n',
    [ROUTES]: `import { split } from "catalyst-core"
import { Navigate } from "react-router"
import Direct from "@containers/Direct/Direct"
import Plain from "@containers/Plain/Plain"
import Meta from "../pages/Meta"
const Lazy = split(() => import("@containers/Lazy/Lazy"))
const Renamed = split(() => import("@containers/Renamed/Renamed"))
const ClientOk = split(() => import("@containers/ClientOk/ClientOk"))

const routes = [
    { path: "/direct", component: Direct },
    { path: "/plain", component: Plain },
    { path: "/meta", element: <Meta /> },
    {
        path: "/dashboard",
        component: Lazy,
        children: [
            { path: "", element: <Navigate to="/dashboard/renamed" replace /> },
            { path: "/settings", component: Renamed },
            { path: "/dashboard/client", component: ClientOk },
            { path: "nested", component: Plain },
        ],
    },
    { path: "/", component: Plain, children: [{ path: "/abs", component: Plain }] },
]
export default routes
`,
}

describe("source audit", () => {
    it("reports each planted mistake at its file and line", async () => {
        expect(await problems(PLANTED)).toEqual([
            `AUDIT-001 ${ROUTES}:11`,
            `AUDIT-001 ${ROUTES}:13`,
            `AUDIT-002 ${ROUTES}:19`,
            "AUDIT-003 src/js/containers/Direct/Direct.js:2",
            "AUDIT-003 src/js/containers/Lazy/Lazy.jsx:3",
            "AUDIT-003 src/js/containers/Renamed/Renamed.tsx:3",
        ])
    })

    it("gives each finding its registry code, doc URL and location in the details", async () => {
        const findings = await audit(app(PLANTED))
        const direct = findings.find((f) => f.code === "AUDIT-003" && f.file?.endsWith("Direct.js"))!
        expect(direct).toMatchObject({
            id: "source-audit",
            status: "fail",
            severity: "error",
            category: "AUDIT",
        })
        expect(direct.docUrl).toMatch(/\/errors\/AUDIT\/AUDIT-003\.md$/)
        expect(direct.details).toMatch(/^src\/js\/containers\/Direct\/Direct\.js:2: /)
    })

    it("passes an app with nothing to report", async () => {
        const findings = await audit(app({ [ROUTES]: "export default []\n" }))
        expect(findings).toMatchObject([
            { status: "pass", message: "src/: 1 files audited, no problems found" },
        ])
    })

    it("names a file it cannot parse instead of skipping it", async () => {
        const findings = await audit(
            app({
                "src/js/pages/Broken.js":
                    "const Broken = () => <div>\nBroken.serverFetcher = ({ searchParams }) => 1\n",
            })
        )
        expect(findings).toMatchObject([{ status: "unknown", file: "src/js/pages/Broken.js", line: 2 }])
        expect(findings[0].message).toMatch(/^src\/js\/pages\/Broken\.js: not audited, it does not parse/)
    })

    it("does not parse a file no rule reads", async () => {
        expect(await audit(app({ "src/js/utils/broken.js": "const x = (\n" }))).toMatchObject([
            { status: "pass" },
        ])
    })

    it("skips an app without src/", async () => {
        expect(await audit(app({}))).toMatchObject([{ status: "skip" }])
    })
})

describe("AUDIT-003: serverFetcher calls a URLSearchParams method", () => {
    const page = (fetcher: string) => ({ "src/js/pages/Page.js": `const Page = () => null\n${fetcher}\n` })

    it.each([
        [
            "a destructured default",
            'Page.serverFetcher = async ({ searchParams = {} }) => searchParams.get("q")',
        ],
        ["getAll", 'Page.serverFetcher = async ({ searchParams }) => searchParams.getAll("q")'],
        [
            "an optional member before the call",
            'Page.serverFetcher = async ({ searchParams }) => searchParams?.get("q")',
        ],
        [
            "destructuring in the body",
            'Page.serverFetcher = async (props) => { const { searchParams } = props; return searchParams.has("q") }',
        ],
        [
            "a chained assignment",
            'Page.serverFetcher = Page.clientFetcher = ({ searchParams }) => searchParams.get("q")',
        ],
        [
            "a function expression",
            'Page.serverFetcher = async function ({ searchParams }) { return searchParams.get("q") }',
        ],
        [
            "a const arrow referenced by name",
            'const load = ({ searchParams }) => searchParams.get("q")\nPage.serverFetcher = load',
        ],
    ])("reports %s", async (_, fetcher) => {
        expect(await problems(page(fetcher))).toEqual(["AUDIT-003 src/js/pages/Page.js:2"])
    })

    it.each([
        [
            "a call that is itself optional",
            'Page.serverFetcher = async ({ searchParams }) => searchParams.get?.("q")',
        ],
        ["clientFetcher", 'Page.clientFetcher = async ({ searchParams }) => searchParams.get("q")'],
        ["plain property access", "Page.serverFetcher = async ({ searchParams }) => searchParams.q"],
        [
            "a URLSearchParams declared inside",
            'Page.serverFetcher = async ({ searchParams }) => { if (1) { const searchParams = new URLSearchParams("q=1"); return searchParams.get("q") } }',
        ],
        ["another object's get", 'Page.serverFetcher = async ({ searchParams, store }) => store.get("q")'],
    ])("ignores %s", async (_, fetcher) => {
        expect(await problems(page(fetcher))).toEqual([])
    })
})

describe("AUDIT-001: a route page's fetchers or metadata never run", () => {
    const pages = {
        "src/js/containers/Page/Page.js":
            "export const Header = () => null\n" +
            "const Page = () => null\n" +
            "Page.serverFetcher = async () => ({})\n" +
            "export default Page\n",
        "src/js/containers/Meta/Meta.js":
            "const Meta = () => null\nMeta.setMetaData = () => []\nexport default Meta\n",
        "src/js/containers/Wrapped/Wrapped.js":
            'import { connect } from "react-redux"\n' +
            "const Wrapped = () => null\n" +
            "Wrapped.clientFetcher = async () => ({})\n" +
            "export default connect(() => ({}))(Wrapped)\n",
    }
    const routes = (head: string, route: string) => ({
        ...pages,
        [ROUTES]: `${head}\nexport default [\n    ${route},\n]\n`,
    })
    const LINE = `AUDIT-001 ${ROUTES}:3`

    it.each([
        [
            "a direct import as component",
            'import Page from "@containers/Page/Page"',
            '{ path: "/", component: Page }',
        ],
        [
            "a direct import as Component",
            'import Page from "@containers/Page/Page"',
            '{ path: "/", Component: Page }',
        ],
        [
            "a split page as element",
            'const Page = split(() => import("@containers/Page/Page"))',
            '{ path: "/", element: <Page /> }',
        ],
        [
            "setMetaData on a split Component",
            'const Meta = split(() => import("@containers/Meta/Meta"))',
            '{ path: "/", Component: Meta }',
        ],
        [
            "setMetaData on an element",
            'import Meta from "../containers/Meta/Meta"',
            '{ path: "/", element: <Meta /> }',
        ],
        [
            "a HOC-wrapped default export",
            'import Wrapped from "@containers/Wrapped/Wrapped"',
            '{ path: "/", component: Wrapped }',
        ],
        [
            "a page defined in the routes file",
            "const Local = () => null; Local.serverFetcher = () => ({})",
            '{ path: "/", component: Local }',
        ],
        [
            "component winning over element",
            'import Page from "@containers/Page/Page"',
            '{ path: "/", element: <div />, component: Page }',
        ],
    ])("reports %s", async (_, head, route) => {
        expect(await problems(routes(head, route))).toEqual([LINE])
    })

    it.each([
        [
            "a split page as component",
            'const Page = split(() => import("@containers/Page/Page"))',
            '{ path: "/", component: Page }',
        ],
        [
            "setMetaData on a direct component",
            'import Meta from "@containers/Meta/Meta"',
            '{ path: "/", component: Meta }',
        ],
        [
            "a split Component without setMetaData",
            'const Page = split(() => import("@containers/Page/Page"))',
            '{ path: "/", Component: Page }',
        ],
        [
            "another export of the page's file",
            'import { Header } from "@containers/Page/Page"',
            '{ path: "/", component: Header }',
        ],
        ["a package import", 'import Page from "some-package"', '{ path: "/", component: Page }'],
        [
            "a spread that may hold the component",
            'import Page from "@containers/Page/Page"\nconst base = {}',
            "{ ...base, element: <Page /> }",
        ],
    ])("ignores %s", async (_, head, route) => {
        expect(await problems(routes(head, route))).toEqual([])
    })
})

describe("AUDIT-002: an absolute child path outside its parent", () => {
    type Route = { path?: string; children?: Route[] }
    const throwsInReactRouter = (routes: Route[]) => {
        try {
            matchRoutes(routes, "/")
            return false
        } catch {
            return true
        }
    }

    // Each tree starts under an absolute path, so its full path is known.
    it.each<[string, Route[]]>([
        ["outside the parent", [{ path: "/dashboard", children: [{ path: "/settings" }] }]],
        ["repeating the parent", [{ path: "/dashboard", children: [{ path: "/dashboard/client" }] }]],
        ["under the root", [{ path: "/", children: [{ path: "/abs" }] }]],
        [
            "below a relative child",
            [{ path: "/a", children: [{ path: "b", children: [{ path: "/a/b/c" }] }] }],
        ],
        [
            "skipping a relative child",
            [{ path: "/a", children: [{ path: "b", children: [{ path: "/a/c" }] }] }],
        ],
        [
            "the parent itself under an empty path",
            [{ path: "/a", children: [{ path: "", children: [{ path: "/a" }] }] }],
        ],
        ["under a pathless route", [{ path: "/a", children: [{ children: [{ path: "/a/b" }] }] }]],
        ["below an optional segment", [{ path: "/a/:id?", children: [{ path: "/b" }] }]],
        ["an optional child", [{ path: "/a", children: [{ path: "/b/:id?" }] }]],
        ["two levels down", [{ path: "/a", children: [{ path: "/a/b", children: [{ path: "/a/c" }] }] }]],
    ])("matches React Router for a child %s", async (_, tree) => {
        const found = await problems({ [ROUTES]: `export default ${JSON.stringify(tree)}\n` })
        expect(found.length > 0).toBe(throwsInReactRouter(tree))
        expect(found.every((p) => p.startsWith("AUDIT-002 "))).toBe(true)
    })

    it.each([
        [
            "a relative chain whose mount point is unknown",
            '[{ path: "dashboard", children: [{ path: "/settings" }] }]',
        ],
        [
            "a parent path that is not a literal",
            'const BASE = "/a"\nexport const r = [{ path: BASE, children: [{ path: "/b" }] }]',
        ],
        [
            "a parent spread that may hold the path",
            'const base = { path: "/a" }\nexport const r = [{ ...base, children: [{ path: "/b" }] }]',
        ],
    ])("does not judge %s", async (_, source) => {
        const text = source.includes("export") ? source : `export default ${source}\n`
        expect(await problems({ [ROUTES]: text })).toEqual([])
    })

    it("reads only files under src/js/routes/", async () => {
        const nav = `export default [{ path: "/a", children: [{ path: "/b" }] }]\n`
        expect(await problems({ "src/js/nav.js": nav })).toEqual([])
        expect(await problems({ "src/js/routes/admin/nav.js": nav })).toEqual([
            "AUDIT-002 src/js/routes/admin/nav.js:1",
        ])
    })
})

describe("apps that work today", () => {
    const examples = readdirSync(path.join(REPO, "examples")).filter((name) =>
        existsSync(path.join(REPO, "examples", name, "src"))
    )
    const templates = ["none-js", "none-ts", "redux-js", "redux-ts", "rtk-js", "rtk-ts"]

    it("finds the six example apps", () => {
        expect(examples).toHaveLength(6)
    })

    it.each(examples)("examples/%s has no findings", async (name) => {
        const findings = await audit(path.join(REPO, "examples", name))
        expect(findings.map((f) => f.status)).toEqual(["pass"])
    })

    it.each(templates)("the %s template has no findings", async (variant) => {
        const dir = mkdtempSync(path.join(tmpdir(), "catalyst-audit-template-"))
        scratch.push(dir)
        cpSync(path.join(TEMPLATES, "common/src"), path.join(dir, "src"), { recursive: true })
        cpSync(path.join(TEMPLATES, variant, "src"), path.join(dir, "src"), { recursive: true })
        cpSync(path.join(TEMPLATES, variant, "package.json"), path.join(dir, "package.json"))
        const findings = await audit(dir)
        expect(findings.map((f) => f.status)).toEqual(["pass"])
    })
})
