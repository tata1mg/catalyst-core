// RFC(devtools-mcp): tests for plan_browser_debug (tools/browser.js) against a
// throwaway Catalyst project on disk. The dev server is never running here, so the
// probe reports `up: false` — that's part of what we assert.
const fs = require("fs")
const os = require("os")
const path = require("path")
const browser: typeof import("../tools/browser.js") = require("../tools/browser.js")

function makeProject(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-mcp-browser-"))
    const write = (rel: string, content: string) => {
        fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
        fs.writeFileSync(path.join(dir, rel), content)
    }
    write(
        "package.json",
        JSON.stringify({
            name: "app",
            dependencies: { "catalyst-core": "1.0.2" },
            _moduleAliases: { "@containers": "src/js/containers" },
        })
    )
    // Port 1 is never a dev server, so the probe fails fast.
    write("config/config.json", JSON.stringify({ NODE_SERVER_HOSTNAME: "localhost", NODE_SERVER_PORT: 1, API_URL: "https://api.example.com" }))
    write(
        "src/js/routes/index.js",
        `import { split } from "catalyst-core"
const Home = split(() => import("@containers/Home/Home"))
import Products from "@containers/Products/Products"
const routes = [
    { path: "/", end: true, component: Home },
    { path: "/products", component: Products, children: [{ path: ":id", component: Products }] },
]
export default routes
`
    )
    write(
        "src/js/containers/Home/Home.js",
        `import { useCurrentRouteData } from "catalyst-core"
const Home = () => { const { deals } = useCurrentRouteData(); return <TopDeals items={deals} /> }
Home.serverFetcher = async () => ({ result: { deals: [] } })
export default Home
`
    )
    write("src/js/components/TopDeals.js", `export const TopDeals = () => <h2>Top deals</h2>\n`)
    write("src/js/containers/Products/Products.js", `export default function Products() { return null }\n`)
    return dir
}

let project: string
beforeAll(() => {
    project = makeProject()
    browser.init(null)
})
afterAll(() => fs.rmSync(project, { recursive: true, force: true }))

describe("plan_browser_debug", () => {
    it("requires query", async () => {
        const r = await browser.handle_plan_browser_debug({ project_path: project })
        expect(r.error).toMatch(/query is required/)
    })

    it("widget example: route, component file, static finding, directions (not tool calls)", async () => {
        const r = await browser.handle_plan_browser_debug({
            query: "the Top deals widget on the homepage is not populating",
            playbook: "WIDGET_DATA_MISMATCH",
            route: "homepage",
            element_hint: "Top deals",
            project_path: project,
        })
        expect(r.playbook).toBe("WIDGET_DATA_MISMATCH")
        expect(r.confidence).toBe("given")
        expect(r.target?.route).toBe("/")
        expect(r.target?.component_file).toBe("src/js/containers/Home/Home.js")
        expect(r.static_findings?.route_data_usage?.invalid_keys).toEqual(["deals"])
        expect(r.static_findings?.route_data_usage?.has_server_fetcher).toBe(true)
        expect(r.static_findings?.candidate_files).toContain(path.join("src", "js", "components", "TopDeals.js"))
        // Directions say what to check; no Chrome DevTools tool names.
        const text = JSON.stringify(r.directions)
        expect(text).not.toMatch(/evaluate_script|take_snapshot|list_network_requests|new_page/)
        expect(text).toMatch(/Top deals/)
        expect(r.observer).toMatch(/get_runtime_snapshot/)
        expect(r.target?.dev_server.up).toBe(false)
        expect(r.preconditions?.join(" ")).toMatch(/npm run start/)
    })

    it("url: keeps the query string; route key hint gets the index prefix for routes with children", async () => {
        const r = await browser.handle_plan_browser_debug({
            query: "some error is coming",
            url: "http://localhost:1/products?cat=shoes&sort=asc",
            project_path: project,
        })
        expect(r.target?.route).toBe("/products")
        // generateRouteKey HTML-escapes the query (sanitize-html), so & is &amp;.
        expect(r.target?.route_key_hint).toBe("index/products?cat=shoes&amp;sort=asc")
        expect(r.target?.read_only).toBe(false)
    })

    // RFC(devtools-mcp): nested routes — found while testing on examples/webmcpcooldemo.
    it("nested route resolves to the child component; parent key hint has the index prefix", async () => {
        const r = await browser.handle_plan_browser_debug({ query: "page is empty", url: "http://localhost:1/products/42", project_path: project })
        expect(r.target?.route).toBe("/products/:id")
        expect(r.target?.route_key_hint).toBe("/products/42")
        expect((r.target as any)?.parent_route_key_hint).toBe("index/products")
    })

    it("non-local host is read-only and not probed", async () => {
        const r = await browser.handle_plan_browser_debug({ query: "page broken", url: "https://www.example.com/", project_path: project })
        expect(r.target?.read_only).toBe(true)
        expect(r.target?.dev_server.probed).toBe(false)
    })

    it("error_text rules pick the playbook and fill the hint", async () => {
        const r = await browser.handle_plan_browser_debug({
            query: "error on page",
            error_text: "TypeError: Cannot read properties of undefined (reading 'map')",
            route: "/",
            project_path: project,
        })
        expect(r.playbook).toBe("WIDGET_DATA_MISMATCH")
        expect(r.confidence).toBe("error_text")
        expect(r.hints?.[0].hint).toMatch(/'map'/)
    })

    it("vague query falls back to TRIAGE with decide rules", async () => {
        const r = await browser.handle_plan_browser_debug({ query: "it's acting weird", route: "/", project_path: project })
        expect(r.playbook).toBe("TRIAGE")
        expect(r.decide?.length).toBeGreaterThan(0)
    })

    it("unknown path suggests BLANK_PAGE and lists route candidates", async () => {
        const r = await browser.handle_plan_browser_debug({ query: "page is blank", route: "/nope", project_path: project })
        expect(r.target?.route_match).toBe("none")
        expect(r.alternatives).toContain("BLANK_PAGE")
        expect(r.target?.route_candidates).toContain("/products")
    })

    it("shared Catalyst notes are expanded", async () => {
        const r = await browser.handle_plan_browser_debug({ query: "x", playbook: "DATA_NOT_LOADING", route: "/", project_path: project })
        expect(r.catalyst_notes?.join(" ")).toMatch(/serialises to \{\}/)
        expect(r.catalyst_notes?.join(" ")).not.toMatch(/\{\{note:/)
    })
})
