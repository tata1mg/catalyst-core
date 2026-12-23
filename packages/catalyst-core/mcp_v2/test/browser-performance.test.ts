// Tier 1 tests for plan_browser_debug and performance_check (PR #687): report
// sandboxing, adapters, compare_with, recipes, route parsing, playbook choice, intent.
const fs = require("fs")
const os = require("os")
const path = require("path")

const { readReportFile, detectFormat, toNormalized } = require("../lib/report-adapters/detect.js")
const { fromLighthouse } = require("../lib/report-adapters/lighthouse.js")
const { fromPsi } = require("../lib/report-adapters/psi.js")
const { fromWpt } = require("../lib/report-adapters/wpt.js")
const { evalCondition } = require("../lib/recipe-engine.js")
const perf = require("../tools/performance.js")
const browser = require("../tools/browser.js")
const { choosePlaybook } = browser
const { parseRoutes, resolveTarget, staticFindings, buildProjectContext, routeUsesSplit } = require("../lib/browser-context.js")
const { makeProjectHelpers } = require("../lib/helpers.js")

function tmpProject(files: Record<string, string>) {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mcp687-")))
    for (const [rel, text] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true })
        fs.writeFileSync(path.join(root, rel), text)
    }
    return root
}

// ── report_path sandbox ──────────────────────────────────────────────────────

// confirm_site is remembered on disk: keep every test out of the package directory.
beforeAll(() => {
    process.env.CATALYST_MCP_SITES_FILE = path.join(tmpProject({}), "sites.json")
})

describe("readReportFile", () => {
    const report = JSON.stringify({ metrics: { lcp: 1000 } })

    it("reads a .json report inside the project root", () => {
        const root = tmpProject({ "reports/a.json": report })
        expect(readReportFile("reports/a.json", root).reports[0].metrics.lcp).toBe(1000)
    })

    it("rejects ../ escapes and absolute paths outside the root", () => {
        const root = tmpProject({ "a.json": report })
        const outside = tmpProject({ "secret.json": report })
        expect(readReportFile(path.relative(root, path.join(outside, "secret.json")), root).error).toMatch(/inside the project root/)
        expect(readReportFile(path.join(outside, "secret.json"), root).error).toMatch(/inside the project root/)
    })

    it("rejects a symlink that points outside the root", () => {
        const root = tmpProject({})
        const outside = tmpProject({ "secret.json": report })
        fs.symlinkSync(path.join(outside, "secret.json"), path.join(root, "link.json"))
        expect(readReportFile("link.json", root).error).toMatch(/inside the project root/)
    })

    it("rejects non-json files and missing files", () => {
        const root = tmpProject({ "a.txt": "x" })
        expect(readReportFile("a.txt", root).error).toMatch(/\.json/)
        expect(readReportFile("nope.json", root).error).toMatch(/not found/)
    })
})

// ── Lighthouse TTFB ──────────────────────────────────────────────────────────

describe("fromLighthouse ttfb", () => {
    const lhr = (extra = {}) => ({
        lighthouseVersion: "13.0.0",
        finalUrl: "https://shop.example/",
        configSettings: { formFactor: "mobile" },
        audits: {
            "server-response-time": { numericValue: 200 },
            "largest-contentful-paint": { numericValue: 3000 },
            ...extra,
        },
    })

    it("uses the navigation TTFB from the LCP breakdown, not server-response-time", () => {
        const r = fromLighthouse(
            lhr({
                "lcp-breakdown-insight": {
                    details: { items: [{ items: [{ subpart: "timeToFirstByte", duration: 2200 }] }] },
                },
            })
        )
        expect(r.metrics.ttfb).toBe(2200)
    })

    it("reads direct LCP phase rows alongside nested groups", () => {
        const r = fromLighthouse(lhr({
            "lcp-breakdown-insight": { details: { items: [
                { subpart: "timeToFirstByte", duration: 1200 },
                { items: [{ phase: "resource load delay", timing: 350 }] },
                { label: "resource load duration", duration: 500 },
                { subpart: "elementRenderDelay", duration: 950 },
            ] } },
        }))
        expect(r.metrics.ttfb).toBe(1200)
        expect(r.metrics.lcp_phases).toEqual({ ttfb: 1200, load_delay: 350, load_time: 500, render_delay: 950 })
    })

    it("falls back to server-response-time with a note when there is no breakdown", () => {
        const r = fromLighthouse(lhr())
        expect(r.metrics.ttfb).toBe(200)
        expect(r.notes.join(" ")).toMatch(/excludes redirects/)
    })
})

// ── WebPageTest ──────────────────────────────────────────────────────────────

describe("fromWpt", () => {
    const step = (o = {}) => ({
        TTFB: 400,
        firstContentfulPaint: 900,
        LargestContentfulPaint: 2800,
        CumulativeLayoutShift: 0.05,
        TotalBlockingTime: 150,
        SpeedIndex: 2000,
        bytesIn: 2048 * 1024,
        requests: [
            { url: "https://x/app.js", req_type: "Script", b_in: 512 * 1024 },
            { url: "https://x/a.png", req_type: "Image", b_in: 100 * 1024 },
        ],
        ...o,
    })
    const exportJson = (steps: any[]) => ({
        data: {
            testUrl: "https://shop.example/product",
            screenWidth: 412,
            medians: { TTFB: 1, FCP: 1, LCP: 2, CLS: 1, TBT: 1, SI: 1 },
            runs: { 1: { firstView: { steps: [steps[0]] } }, 2: { firstView: { steps: [steps[1]] } } },
        },
    })

    it("is detected from data.medians + data.runs", () => {
        expect(detectFormat(exportJson([step(), step()]))).toBe("wpt")
    })

    it("reads each metric from the run that medians points at", () => {
        const r = fromWpt(exportJson([step({ TTFB: 400 }), step({ LargestContentfulPaint: 3300 })]), { build: "prod" })
        expect(r.kind).toBe("lab")
        expect(r.build).toBe("prod")
        expect(r.profile).toBe("mobile")
        expect(r.url).toBe("https://shop.example/product")
        expect(r.metrics.ttfb).toBe(400)
        expect(r.metrics.lcp).toBe(3300)
        expect(r.metrics.js_kb).toBe(512)
        expect(r.metrics.requests).toBe(2)
        expect(r.metrics.transfer_kb).toBe(2048)
        expect(r.largest_assets[0].url).toBe("https://x/app.js")
        expect(r.metrics.speed_index).toBe(2000)
    })

    it("refuses the classic jsonResult.php shape instead of guessing", () => {
        expect(fromWpt({ data: { median: { firstView: {} } } }).error).toMatch(/classic/)
        expect(toNormalized({ data: { median: { firstView: {} } } }).error).toMatch(/classic/)
    })
})

// ── PSI build override ───────────────────────────────────────────────────────

describe("performance_check analyze stage", () => {
    const root = tmpProject({
        "config/config.json": JSON.stringify({ NODE_SERVER_PORT: 3005 }),
        "package.json": JSON.stringify({ name: "app", version: "1.0.0" }),
        "src/js/routes/index.js": `
import Home from "@containers/Home"
import Product from "@containers/Product"
const routes = [{ path: "/", component: Home }, { path: "/product", component: Product }]
export default routes`,
    })

    beforeAll(() => perf.init({ dir: root }))

    const lab = (url: string, lcp: number, extra = {}) => ({
        source: "t", kind: "lab", build: "prod", url, profile: "mobile", metrics: { lcp, lcp_phases: null }, ...extra,
    })
    const call = (args: any) => perf.handle_performance_check({ project_path: root, ...args })

    it("build:'dev' only changes lab reports, never field data", async () => {
        const out = await call({
            report: [
                lab("http://localhost:3005/", 1000, { build: "unknown" }),
                { source: "psi", kind: "field", build: "prod", url: "https://shop.example/", metrics: { lcp: 3000 } },
            ],
            build: "dev",
            confirm_site: "shop.example",
        })
        expect(out.results.find((r: any) => r.kind === "lab").build).toBe("dev")
        expect(out.results.find((r: any) => r.kind === "field").build).toBe("prod")
    })

    it("does not pair a home report with a product report in compare_with", async () => {
        const out = await call({
            report: lab("http://localhost:3005/product", 3000),
            compare_with: lab("http://localhost:3005/", 1000),
        })
        expect(out.delta).toEqual([])
        expect(out.notes.join(" ")).toMatch(/no earlier lab report/)
    })

    it("pairs the same page and profile", async () => {
        const out = await call({
            report: lab("http://localhost:3005/product", 2000),
            compare_with: [lab("http://localhost:3005/", 1000), lab("http://localhost:3005/product", 3000)],
        })
        expect(out.delta[0].metrics.lcp).toMatchObject({ before: 3000, after: 2000, direction: "improved" })
    })

    it("rejects compare_with without a primary report", async () => {
        expect(await call({ compare_with: lab("http://localhost:3005/", 1000) })).toEqual({
            stage: null, error: "compare_with needs report or report_path",
        })
    })

    it("refuses multiple exact earlier reports and explains the ambiguity", async () => {
        const url = "http://localhost:3005/product"
        const earlier = [lab(url, 1000), lab(url, 2000)]
        expect(perf.pickBefore(earlier, lab(url, 1100))).toBeNull()
        const out = await call({ report: lab(url, 1100), compare_with: earlier })
        expect(out.delta).toEqual([])
        expect(out.notes).toContain(`compare_with: 2 earlier lab reports match ${url}; pass exactly one`)
    })

    it("requires a trusted or standalone Catalyst project as the report root", async () => {
        const report = lab("http://localhost:3005/", 1000)
        const standalone = tmpProject({
            "package.json": JSON.stringify({ dependencies: { "catalyst-core": "1.4.1" } }),
            "config/config.json": "{}",
        })
        for (const project_path of [path.parse(root).root, tmpProject({ "package.json": "{}" })]) {
            expect(await call({ project_path, report })).toMatchObject({ stage: "analyze", error: expect.stringMatching(/project_path.*Catalyst/) })
        }
        for (const project_path of [root, path.join(root, "src"), standalone]) {
            expect((await call({ project_path, report })).results).toHaveLength(1)
        }
    })

    it("uses lab evidence from the same host and path only", async () => {
        const field = { source: "psi", kind: "field", url: "http://localhost:3005/product", metrics: { lcp: 4500 } }
        const foreignLab = lab("http://127.0.0.1:3005/product", 900)
        const localLab = lab(field.url, 4000)
        expect((await call({ report: [field, foreignLab] })).results[0].facts.lab_lcp_good).toBeNull()
        expect((await call({ report: [field, foreignLab, localLab] })).results[0].facts.lab_lcp_good).toBe(false)
    })

    it("does not pair the same path on different hosts", () => {
        expect(perf.pickBefore([lab("https://www.shop.example/", 1)], lab("https://docs.shop.example/", 1))).toBeNull()
    })

    it("pickBefore refuses an ambiguous match", () => {
        const a = lab("http://x/a", 1)
        const b = lab("http://x/b", 1)
        expect(perf.pickBefore([a, b], { ...lab(null as any, 1), url: null })).toBeNull()
    })

    it("a good lab LCP on / does not make /product's field data look lab-good", async () => {
        const out = await call({
            report: [
                { source: "psi", kind: "field", build: "prod", url: "http://localhost:3005/product", metrics: { lcp: 4500 } },
                lab("http://localhost:3005/", 900),
            ],
        })
        const field = out.results.find((r: any) => r.kind === "field")
        expect(field.facts.lab_lcp_good).toBeNull()
        expect(field.findings.map((f: any) => f.recipe)).not.toContain("field-vs-lab-gap")
    })

    it("a report for another site gets no route facts from this project", async () => {
        const out = await call({ report: lab("https://other.example/", 1000, { metrics: { js_kb: 900, lcp: 1000 } }), foreign_report: true })
        expect(out.results[0].facts.route).toBeNull()
        expect(out.notes.join(" ")).toMatch(/not this project's site/)
        expect(out.results[0].findings.map((f: any) => f.recipe)).not.toContain("large-js-no-split")
    })

    it("reports a finding for JS between 350 and 700 KB", async () => {
        const out = await call({ report: lab("http://localhost:3005/product", 1000, { metrics: { js_kb: 532, lcp: 1000 } }) })
        const f = out.results[0].findings.find((x: any) => x.recipe.startsWith("large-js"))
        expect(f).toBeTruthy()
        expect(f.severity).toBe("needs-improvement")
    })

    it("gives a finding for a poor LCP with no dominant phase", async () => {
        const out = await call({
            report: lab("http://localhost:3005/", 5100, {
                metrics: { lcp: 5100, lcp_phases: { ttfb: 700, load_delay: 600, load_time: 700, render_delay: 700 } },
            }),
        })
        expect(out.results[0].findings.map((f: any) => f.recipe)).toContain("lcp-slow-no-dominant-phase")
    })

    it("report_path outside the project root is refused", async () => {
        const out = await call({ report_path: "/etc/hosts.json" })
        expect(out.error).toMatch(/inside the project root|not found/)
    })
})

describe("performance_check asks which site a report is for", () => {
    const root = tmpProject({
        "config/config.json": JSON.stringify({ NODE_SERVER_PORT: 3005, API_URL: "https://api.staging.shop.example/", WEBVIEW_CONFIG: { BASE: "https://staging.shop.example" } }),
        "package.json": JSON.stringify({ name: "app", version: "1.0.0" }),
        "src/js/routes/index.js": `import Home from "@containers/Home"\nimport Product from "@containers/Product"\nconst routes = [{ path: "/", component: Home }, { path: "/product", component: Product }]\nexport default routes`,
    })
    const report = (url: string) => ({ source: "t", kind: "lab", build: "prod", url, profile: "mobile", metrics: { lcp: 3000 } })
    const call = (a: any) => perf.handle_performance_check({ project_path: root, ...a })
    let sitesFile = ""
    beforeAll(() => {
        sitesFile = path.join(tmpProject({}), "sites.json")
        process.env.CATALYST_MCP_SITES_FILE = sitesFile
        perf.init({ dir: root })
    })
    it("asks instead of rating a host nobody has vouched for", async () => {
        const out = await call({ report: report("https://catalyst.shop.example/") })
        expect(out.status).toBe("needs_confirmation")
        expect(out.report_hosts).toEqual(["catalyst.shop.example"])
        expect(out.known_hosts).toContain("localhost")
        // config.json hosts are listed apart, not as "this project is known as"
        expect(out.known_hosts).not.toContain("staging.shop.example")
        expect(out.config_hosts).toContain("staging.shop.example")
        expect(out.results).toBeUndefined()
        expect(out.how_to_continue.join(" ")).toMatch(/confirm_site/)
    })

    it("accepts local hosts and config.json hosts without asking (they are hints)", async () => {
        expect((await call({ report: report("http://localhost:3005/") })).status).toBeUndefined()
        expect((await call({ report: report("https://staging.shop.example/") })).status).toBeUndefined()
    })

    it("confirm_site maps findings and is remembered for the next call", async () => {
        const first = await call({ report: report("https://www.shop.example/"), confirm_site: "www.shop.example" })
        expect(first.status).toBeUndefined()
        expect(first.results).toHaveLength(1)
        expect(first.remembered).toBe(true)
        expect(JSON.parse(fs.readFileSync(sitesFile, "utf8"))[root]).toContain("www.shop.example")
        const again = await call({ report: report("https://www.shop.example/") })
        expect(again.status).toBeUndefined()
    })

    it("foreign_report rates the numbers but gives no file recommendations", async () => {
        const out = await call({ report: report("https://other.example/"), foreign_report: true })
        expect(out.results[0].ratings.lcp.rating).not.toBe("good")
        expect(out.results[0].facts.route).toBeNull()
    })

    it("says which hosts differ in compare_with", async () => {
        const out = await call({
            report: report("http://localhost:3005/"),
            compare_with: report("https://www.shop.example/"),
        })
        expect(out.notes.join(" ")).toMatch(/different sites/)
    })

    it("an explicit route does not bypass the host check", async () => {
        const out = await call({ report: report("https://catalyst.shop.example/product"), route: "product" })
        expect(out.status).toBe("needs_confirmation")
        expect(out.results).toBeUndefined()
    })

    it("normalizes a relative route for report URLs and route facts", async () => {
        const out = await call({ report: report(null as any), route: "product" })
        expect(out.results[0].url).toBe("http://localhost:3005/product")
        expect(out.results[0].facts.route).toBe("/product")
        expect(out.remeasure[0].url).toBe("http://localhost:3005/product")
        const home = await call({ report: report(null as any), route: "" })
        expect(home.results[0].url).toBeNull()
    })

    it.each(["https://elsewhere.example/path", "product details"])("rejects %s as a route", async (route) => {
        expect(await call({ report: report(null as any), route })).toMatchObject({
            stage: "analyze", error: expect.stringMatching(/route.*path/i),
        })
    })

    it("applies confirmation for the current request when persistence fails", async () => {
        const blocked = tmpProject({})
        vi.stubEnv("CATALYST_MCP_SITES_FILE", blocked)
        const url = "https://temporary.shop.example/"
        try {
            const out = await call({ report: report(url), confirm_site: "temporary.shop.example" })
            expect(out.results).toHaveLength(1)
            expect(out.remembered).toBe(false)
            expect(out.notes).toContainEqual(expect.stringMatching(/could not save.*this request/i))
            expect((await call({ report: report(url) })).status).toBe("needs_confirmation")
        } finally {
            vi.unstubAllEnvs()
        }
    })

    it("defaults to a per-user cache keyed by project root", async () => {
        const home = tmpProject({})
        const homedir = vi.spyOn(os, "homedir").mockReturnValue(home)
        vi.stubEnv("CATALYST_MCP_SITES_FILE", undefined)
        const host = "cached.shop.example"
        const input = report(`https://${host}/`)
        try {
            expect((await call({ report: input, confirm_site: host })).remembered).toBe(true)
            const cache = path.join(home, ".catalyst-mcp", "confirmed-sites.json")
            expect(JSON.parse(fs.readFileSync(cache, "utf8"))).toEqual({ [root]: [host] })
        } finally {
            vi.unstubAllEnvs()
            homedir.mockRestore()
        }
    })

    it("ignores a malformed confirm_site", async () => {
        const out = await call({ report: report("https://bad.example/"), confirm_site: "bad.example/evil path" })
        expect(out.status).toBe("needs_confirmation")
    })
})

describe("WebMCP is optional", () => {
    const base = {
        "config/config.json": JSON.stringify({ NODE_SERVER_PORT: 3005 }),
        "package.json": JSON.stringify({ name: "app", version: "1.0.0" }),
        "src/js/routes/index.js": `import Home from "@containers/Home"\nconst routes = [{ path: "/", component: Home }]\nexport default routes`,
        "src/js/containers/Home.js": "x",
    }
    const without = tmpProject({ ...base, "src/js/containers/App/index.js": "export default () => null" })
    const withIt = tmpProject({
        ...base,
        "src/js/containers/App/index.js": `import { WebMcpProvider } from "catalyst-core/webmcp"\nimport { installShim } from "catalyst-core/webmcp/shim"\ninstallShim()\nexport default () => <WebMcpProvider routes={routes}><Outlet /></WebMcpProvider>`,
    })

    it("offers to add it, asking first, when the app does not mount it", async () => {
        perf.init({ dir: without })
        const plan = await perf.handle_performance_check({ project_path: without })
        expect(plan.webmcp.status).toBe("not_mounted")
        expect(JSON.stringify(plan.protocol)).not.toMatch(/get_runtime_snapshot/)
        expect(plan.webmcp.offer.ask_first).toMatch(/developer agrees/)
        expect(plan.webmcp.use).toMatch(/Nothing here needs it/)
        // setup steps come from the knowledge base, not a second copy here
        expect(plan.webmcp.offer.how).toMatchObject({ tool: "query_knowledge", section: "webmcp" })
        // the plan itself is complete without it
        expect(plan.plan.length).toBeGreaterThan(0)
        expect(plan.requires).toBeTruthy()
    })

    it("says get_runtime_snapshot is available when it is mounted", async () => {
        perf.init({ dir: withIt })
        const plan = await perf.handle_performance_check({ project_path: withIt })
        expect(plan.webmcp.status).toBe("mounted")
        expect(plan.webmcp.shim_installed).toBe(true)
        expect(plan.webmcp.provider_files[0]).toMatch(/App/)
        expect(plan.webmcp.offer).toBeUndefined()
        expect(JSON.stringify(plan.protocol)).toMatch(/get_runtime_snapshot/)
    })

    it("plan_browser_debug works the same with and without it", async () => {
        for (const dir of [without, withIt]) {
            browser.init({ dir })
            const out = await browser.handle_plan_browser_debug({ project_path: dir, query: "home page is slow", url: "http://localhost:3005/" })
            expect(out.error).toBeUndefined()
            expect(out.directions.length).toBeGreaterThan(0)
            expect(out.verify.length).toBeGreaterThan(0)
            expect(out.webmcp.status).toBe(dir === withIt ? "mounted" : "not_mounted")
            // the observer direction mentions get_runtime_snapshot only when it can exist
            expect(/get_runtime_snapshot/.test(out.observer)).toBe(dir === withIt)
        }
    })
})

describe("evalCondition not", () => {
    it("negates a nested condition", () => {
        const r = { metrics: { lcp: 3000 } }
        expect(evalCondition({ not: { metric: "lcp", gt: 5000 } }, r, {})).toBe(true)
        expect(evalCondition({ not: { metric: "lcp", gt: 1000 } }, r, {})).toBe(false)
    })
})

// ── Route parsing and targets ────────────────────────────────────────────────

describe("parseRoutes", () => {
    const base = {
        "package.json": JSON.stringify({ _moduleAliases: { "@containers": "src/js/containers" } }),
        "src/js/containers/Landing.js": "x",
        "src/js/layouts/DocsLayout.js": "x",
        "src/js/containers/Guide.js": "x",
        "src/js/routes/index.js": `
import DocsLayout from "../layouts/DocsLayout"
import Landing from "@containers/Landing"
import guideRoutes from "../generated/guideRoutes"
const routes = [
  { path: "/", component: DocsLayout, children: [{ index: true, component: Landing }] },
  ...guideRoutes,
]
export default routes`,
    }

    it("follows a spread array imported from another file", () => {
        const root = tmpProject({
            ...base,
            "src/js/generated/guideRoutes.js": `import Guide from "@containers/Guide"\nexport default [{ path: "/content/guide", component: Guide }]`,
        })
        const ctx = buildProjectContext(root, {})
        const guide = ctx.routes.find((r: any) => r.path === "/content/guide")
        expect(guide.componentFile).toBe("src/js/containers/Guide.js")
        expect(ctx.routes.unresolvedSpreads).toEqual([])
        expect(resolveTarget({ url: "http://localhost:3005/content/guide" }, ctx).component_file).toBe("src/js/containers/Guide.js")
    })

    it("says so when a spread file can't be read", () => {
        const ctx = buildProjectContext(tmpProject(base), {})
        expect(ctx.routes.unresolvedSpreads).toEqual(["guideRoutes"])
        const t = resolveTarget({ url: "http://localhost:3005/content/guide" }, ctx)
        expect(t.route).toBeNull()
        expect(t.notes.join(" ")).toMatch(/guideRoutes/)
    })

    it("resolves the index child, not the layout, at the layout's own path", () => {
        const ctx = buildProjectContext(tmpProject(base), {})
        const t = resolveTarget({ url: "http://localhost:3005/" }, ctx)
        expect(t.component_file).toBe("src/js/containers/Landing.js")
        expect(t.layout_file).toBe("src/js/layouts/DocsLayout.js")
    })

    it("treats a route alias lookup as own-property only", () => {
        const ctx = buildProjectContext(tmpProject(base), {})
        const t = resolveTarget({ route: "constructor" }, ctx)
        expect(t.pathname).toBe("/constructor")
        expect(typeof t.pathname).toBe("string")
    })

    it("restores the parent for a relative sibling after nested children", () => {
        const root = tmpProject({ "src/js/routes/index.js": `export default [
            { path: "/docs", component: Docs, children: [
                { path: "guide", component: Guide, children: [{ path: "intro", component: Intro }] },
                { path: "faq", component: Faq },
            ] },
        ]` })
        expect(buildProjectContext(root, {}).routes.map(({ path, parentPath }: any) => [path, parentPath])).toEqual([
            ["/docs", null], ["/docs/guide", "/docs"], ["/docs/guide/intro", "/docs/guide"], ["/docs/faq", "/docs"],
        ])
    })

    it("keeps a trailing index child on its enclosing layout", () => {
        const dir = tmpProject({ "src/js/routes/index.js": `
            import Layout from "../Layout"
            import Deals from "../Deals"
            import LabHome from "../LabHome"
            import After from "../After"
            export default [
                { path: "/lab", component: Layout, children: [
                    { path: "a", component: Deals },
                    { index: true, component: LabHome },
                ] },
                { path: "/after", component: After },
            ]` })
        const ctx = buildProjectContext(dir, {})
        expect(resolveTarget({ route: "/lab" }, ctx)).toMatchObject({ component_file: "src/js/LabHome", layout_file: "src/js/Layout" })
        expect(resolveTarget({ route: "/lab/a" }, ctx)).toMatchObject({ component_file: "src/js/Deals", layout_file: null, parent_route: "/lab" })
        expect(resolveTarget({ route: "/after" }, ctx)).toMatchObject({ component_file: "src/js/After", layout_file: null })
    })

    it("uses index.jsx for route facts, split detection and missing-route notes", () => {
        const dir = tmpProject({
            "src/js/routes/index.jsx": `const Home = split(() => import("../Home")); export default [{ path: "/", component: Home }]`,
        })
        const ctx = buildProjectContext(dir, {})
        expect(resolveTarget({ route: "/" }, ctx).component_file).toBe("src/js/Home")
        expect(routeUsesSplit(ctx, "/", "Home")).toBe(true)
        expect(resolveTarget({ route: "/missing" }, ctx).notes).toContain("Path not found in src/js/routes/index.jsx.")
    })
})

describe("bounded project scans and dev-server probes", () => {
    it("stops reading matching source files at the requested limit", () => {
        const dir = tmpProject({ "src/a/first.js": "needle", "src/b/second.ts": "needle", "src/third.jsx": "needle" })
        const read = vi.spyOn(fs, "readFileSync")
        try {
            expect(makeProjectHelpers(dir).grepSrc(/needle/, 1)).toHaveLength(1)
            expect(read.mock.calls.filter(([file]) => String(file).startsWith(dir))).toHaveLength(1)
        } finally {
            read.mockRestore()
        }
    })

    it("skips automatic probes for non-loopback configured hosts", async () => {
        const dir = tmpProject({ "config/config.json": JSON.stringify({ NODE_SERVER_HOSTNAME: "remote.example", NODE_SERVER_PORT: 3005 }) })
        const fetch = vi.fn(async () => new Response(""))
        vi.stubGlobal("fetch", fetch)
        browser.init({ dir })
        perf.init({ dir })
        try {
            const debug = await browser.handle_plan_browser_debug({ query: "page slow", route: "/" })
            expect(debug.target.dev_server).toMatchObject({ probed: false, note: expect.stringMatching(/loopback/) })
            const plan = await perf.handle_performance_check({ routes: ["/"] })
            expect(plan.checks).toMatchObject({ server: "skipped", warnings: [expect.stringMatching(/loopback/)] })
            expect(fetch).not.toHaveBeenCalled()
        } finally {
            vi.unstubAllGlobals()
        }
    })

    it.each(["localhost", "127.0.0.1", "[::1]"])("probes %s with the configured port and manual redirects", async (host) => {
        const dir = tmpProject({ "config/config.json": JSON.stringify({ NODE_SERVER_HOSTNAME: host, NODE_SERVER_PORT: 4123 }) })
        const fetch = vi.fn(async () => new Response('<script src="/@react-refresh"></script>'))
        vi.stubGlobal("fetch", fetch)
        browser.init({ dir })
        try {
            const out = await browser.handle_plan_browser_debug({ query: "page slow", route: "/product" })
            expect(out.target.dev_server).toMatchObject({ probed: true, up: true, mode: "dev" })
            expect(fetch).toHaveBeenCalledExactlyOnceWith(new URL(`http://${host}:4123/product`), expect.objectContaining({ redirect: "manual" }))
        } finally {
            vi.unstubAllGlobals()
        }
    })
})

describe("staticFindings", () => {
    it("does not flag a ...rest element of useCurrentRouteData()", () => {
        const root = tmpProject({
            "p.js": "const { data, ...rest } = useCurrentRouteData()\nconst { items } = useCurrentRouteData()",
        })
        const ctx = { helpers: makeProjectHelpers(root) }
        const out = staticFindings(ctx, { component_file: "p.js" }, null)
        expect(out.route_data_usage.invalid_keys).toEqual(["items"])
    })
})

// ── Playbook choice ──────────────────────────────────────────────────────────

describe("choosePlaybook", () => {
    const data = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "browser-playbooks.json"), "utf8"))

    it("sends a serverFetcher data problem to DATA_NOT_LOADING, not CONSOLE_ERRORS", () => {
        const { pb } = choosePlaybook({ query: "data not loading on /errors after serverFetcher fails" }, data)
        expect(pb.id).toBe("DATA_NOT_LOADING")
    })

    it("ignores URL and path text when scoring the symptom", () => {
        const { pb } = choosePlaybook({ query: "page at https://localhost:3005/errors looks weird, /errors/foo" }, data)
        expect(pb.id).not.toBe("CONSOLE_ERRORS")
    })

    it("still picks CONSOLE_ERRORS for a console error", () => {
        expect(choosePlaybook({ query: "console error on the cart page" }, data).pb.id).toBe("CONSOLE_ERRORS")
    })

    it.each(["constructor", "toString"])("falls through for an inherited playbook ID %s", (playbook) => {
        const query = "console error on the cart page"
        expect(choosePlaybook({ playbook, query }, data)).toEqual(choosePlaybook({ query }, data))
    })

    it("the runtime snapshot fallback passes the tool object from getTools()", () => {
        expect(JSON.stringify(data)).toMatch(/getTools\(\)/)
        expect(JSON.stringify(data)).not.toMatch(/executeTool\('get_runtime_snapshot'/)
    })
})

// ── Intent classification (lives in mcp.js, which starts the server on require) ─

describe("classifyIntent", () => {
    const src = fs.readFileSync(path.join(__dirname, "..", "mcp.js"), "utf8")
    const start = src.indexOf("const INTENT_PATTERNS")
    const end = src.indexOf("// ── Tool definitions")
    const classifyIntent = new Function(`${src.slice(start, end)}; return classifyIntent`)()

    it("'What is LCP?' is an explanation, not a measuring plan", () => {
        expect(classifyIntent("What is LCP?").primary).toBe("guidance")
        expect(classifyIntent("explain web vitals").primary).toBe("guidance")
    })

    it("measuring and report requests stay performance", () => {
        expect(classifyIntent("compare performance after the refactor").primary).toBe("performance")
        expect(classifyIntent("analyze this lighthouse report").primary).toBe("performance")
        expect(classifyIntent("what is the LCP of my page?").primary).toBe("performance")
    })

    it.each(["my page is slow", "page is slow"])("routes %s to performance_check", (query) => {
        expect(classifyIntent(query)).toMatchObject({ primary: "performance", next_action: expect.stringMatching(/^performance_check/) })
    })

    it.each(["widget is not populating", "the click handler is slow"])("routes %s to plan_browser_debug", (query) => {
        expect(classifyIntent(query)).toMatchObject({ primary: "browser", next_action: expect.stringMatching(/^plan_browser_debug/) })
    })
})

// ── Found by Codex's trial run ───────────────────────────────────────────────

describe("trial findings", () => {
    const root = tmpProject({
        "config/config.json": JSON.stringify({ NODE_SERVER_PORT: 3005 }),
        "package.json": JSON.stringify({ name: "app", version: "1.0.0", _moduleAliases: { "@containers": "src/js/containers" } }),
        "src/js/containers/Landing.js": "x",
        "src/js/layouts/Layout.js": "x",
        "src/js/routes/index.js": `
import Layout from "../layouts/Layout"
const Landing = split(() => import("@containers/Landing"))
const routes = [{ path: "/", component: Layout, children: [{ index: true, component: Landing }] }, { path: "*", component: Landing }]
export default routes`,
    })
    beforeAll(() => perf.init({ dir: root }))
    const call = (a: any) => perf.handle_performance_check({ project_path: root, ...a })

    it("the plan never emits a catch-all (*) URL", async () => {
        const out = await call({})
        expect(out.plan.map((p: any) => p.url).join(" ")).not.toMatch(/\*/)
    })

    it("an all-null report is flagged as incomplete, not clean", async () => {
        const out = await call({ report: { kind: "lab", url: "http://localhost:3005/", metrics: { ttfb: null } } })
        expect(out.results[0].status).toBe("no_metrics")
        expect(out.notes.join(" ")).toMatch(/incomplete measurement/)
    })

    it("facts name the index child at a layout's own path", async () => {
        const out = await call({ report: { kind: "lab", url: "http://localhost:3005/", metrics: { lcp: 900 } } })
        expect(out.results[0].facts).toMatchObject({ component_file: "src/js/containers/Landing.js", route_uses_split: true })
    })

    it("reads the route source once while analyzing repeated reports for a route", async () => {
        const reports = Array.from({ length: 4 }, () => ({ kind: "lab", url: "http://localhost:3005/", metrics: { lcp: 900 } }))
        const read = vi.spyOn(fs, "readFileSync")
        try {
            const out = await call({ report: reports })
            expect(out.results.map((r: any) => r.facts.route_uses_split)).toEqual([true, true, true, true])
            expect(read.mock.calls.filter(([file]) => String(file).endsWith("/src/js/routes/index.js"))).toHaveLength(1)
        } finally {
            read.mockRestore()
        }
    })

    it("marks a cross-tool delta as not comparable", async () => {
        const mk = (source: string, lcp: number) => ({ source, kind: "lab", build: "prod", url: "http://localhost:3005/", profile: "mobile", metrics: { lcp } })
        const out = await call({ report: mk("lighthouse", 1000), compare_with: mk("wpt", 2000) })
        expect(out.delta[0].comparable).toBe(false)
        expect(out.delta[0].caveat).toMatch(/different tools/)
        const same = await call({ report: mk("wpt", 1000), compare_with: mk("wpt", 2000) })
        expect(same.delta[0].comparable).toBe(true)
    })

    it("uses the report's own largest assets instead of asking for them", async () => {
        const out = await call({
            report: {
                kind: "lab", build: "prod", url: "http://localhost:3005/", profile: "mobile",
                metrics: { js_kb: 900, lcp: 1000 },
                largest_assets: [{ url: "https://x/app.js", type: "script", kb: 600 }],
            },
        })
        const f = out.results[0].findings.find((x: any) => x.metric === "js_kb")
        expect(f.evidence.largest_assets[0].url).toBe("https://x/app.js")
        expect(f.evidence_needed).toBeNull()
    })
})

// ── Found by Antigravity's trial run (1mg web + docs) ─────────────────────────

describe("antigravity findings", () => {
    const { isThirdParty } = require("../lib/report-adapters/party.js")
    const root = tmpProject({
        "config/config.json": JSON.stringify({ NODE_SERVER_PORT: 3005 }),
        "package.json": JSON.stringify({ name: "app", version: "1.0.0", _moduleAliases: { "@containers": "src/js/containers" } }),
        "src/js/containers/Home.js": "x",
        "src/js/routes/index.js": `import Home from "@containers/Home"\nconst routes = [{ path: "/", component: Home }]\nexport default routes`,
    })
    beforeAll(() => perf.init({ dir: root }))
    const call = (a: any) => perf.handle_performance_check({ project_path: root, ...a })
    const deployed = (extra: any = {}) => ({
        kind: "lab", build: "prod", url: "https://www.shop.example/", profile: "mobile", metrics: { lcp: 1000 }, ...extra,
    })

    it("an explicit route gives route facts to a deployed-site report", async () => {
        const without = await call({ report: deployed(), confirm_site: "www.shop.example" })
        expect(without.results[0].facts.route).toBeNull()
        const withRoute = await call({ report: deployed(), route: "/", confirm_site: "www.shop.example" })
        expect(withRoute.results[0].facts.route).toBe("/")
        expect(withRoute.results[0].facts.component_file).toBe("src/js/containers/Home.js")
    })

    it("explains a poor metric that has no finding on a dev build", async () => {
        const out = await call({ report: deployed({ build: "dev", url: "http://localhost:3005/", metrics: { tbt: 1670, lcp: 900 } }) })
        const u = out.results[0].unexplained.find((x: any) => x.metric === "tbt")
        expect(u.rating).toBe("poor")
        expect(u.reason).toMatch(/dev build/)
    })

    it("tells third-party JS from first-party, including proxied tag managers", () => {
        expect(isThirdParty("/gtm.js?id=GTM-1", "https://www.shop.example/")).toBe(true)
        expect(isThirdParty("https://cdn.other.com/a.js", "https://www.shop.example/")).toBe(true)
        expect(isThirdParty("https://static.shop.example/app.js", "https://www.shop.example/")).toBe(false)
        expect(isThirdParty("/static/app.js", "https://www.shop.example/")).toBe(false)
    })

    it.each(["co.in", "co.uk", "com.au", "org.uk"])("distinguishes registrants under %s", (suffix) => {
        const page = `https://www.shop.${suffix}/`
        expect(isThirdParty(`https://cdn.adnetwork.${suffix}/a.js`, page)).toBe(true)
        expect(isThirdParty(`https://static.shop.${suffix}/app.js`, page)).toBe(false)
    })

    it("flags heavy third-party JS and lists scripts only as evidence", async () => {
        const out = await call({
            report: deployed({
                metrics: { lcp: 1000, js_kb: 900, third_party_js_kb: 600 },
                largest_assets: [
                    { url: "/logo.svg", type: "image", kb: 700 },
                    { url: "/app.js", type: "script", kb: 300 },
                    { url: "/gtm.js", type: "script", kb: 200, third_party: true },
                ],
            }),
            confirm_site: "www.shop.example",
        })
        const f = out.results[0].findings
        expect(f.map((x: any) => x.recipe)).toContain("third-party-js")
        const js = f.find((x: any) => x.metric === "js_kb")
        expect(js.evidence.largest_assets.map((a: any) => a.url)).toEqual(["/app.js", "/gtm.js"])
    })

    it("plan_browser_debug always returns candidate_files", () => {
        const ctx = { helpers: makeProjectHelpers(root) }
        const out = staticFindings(ctx, { component_file: "src/js/containers/Home.js" }, null)
        expect(out.candidate_files).toEqual([])
        expect(out.candidate_files_note).toMatch(/element_hint/)
    })

    it("the dev plan warns against network throttling", async () => {
        const out = await call({})
        // server is down in tests, so check the protocol note instead
        expect(JSON.stringify(out.protocol.chrome_devtools_notes)).toMatch(/lighthouse_audit has no Performance/)
    })

    it("WPT reports third-party JS", () => {
        const exp = {
            data: {
                testUrl: "https://www.shop.example/", screenWidth: 400, medians: { LCP: 1, TTFB: 1 },
                runs: { 1: { firstView: { steps: [{ requests: [
                    { url: "https://www.shop.example/app.js", req_type: "Script", b_in: 300 * 1024 },
                    { url: "https://www.shop.example/gtm.js?id=x", req_type: "Script", b_in: 200 * 1024 },
                ] }] } } },
            },
        }
        const r = fromWpt(exp)
        expect(r.metrics.js_kb).toBe(500)
        expect(r.metrics.third_party_js_kb).toBe(200)
    })
})

describe("project detection with a github: catalyst-core install", () => {
    it("finds the installed copy even when its exports map hides package.json", () => {
        const fs = require("fs")
        const os = require("os")
        const path = require("path")
        const { installedCatalystVersion, resolveInstalledCatalystPackage } = require("../lib/helpers")
        const root = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-gh-dep-"))
        fs.writeFileSync(
            path.join(root, "package.json"),
            JSON.stringify({ name: "app", dependencies: { "catalyst-core": "github:tata1mg/catalyst-core#some-branch" } })
        )
        const nm = path.join(root, "node_modules", "catalyst-core")
        fs.mkdirSync(nm, { recursive: true })
        fs.writeFileSync(
            path.join(nm, "package.json"),
            JSON.stringify({ name: "catalyst-core", version: "1.3.0", exports: { ".": "./index.js" } })
        )
        expect(resolveInstalledCatalystPackage(path.join(root))).toBe(path.join(nm, "package.json"))
        expect(installedCatalystVersion(root)).toBe("1.3.0")
    })
})

describe("playbook choice: Codex loop findings", () => {
    const data = require("../browser-playbooks.json")
    const pick = (query: string) => require("../tools/browser").choosePlaybook({ query }, data).pb.id
    it("does not read 'form' inside 'information' as a form problem", () => {
        expect(pick("The product detail screen opens, but the product information never arrives")).toBe(
            "DATA_NOT_LOADING"
        )
    })
    it("still matches whole-word symptoms", () => {
        expect(pick("clicking the add to cart button does nothing")).toBe("INTERACTION_BROKEN")
    })
})

describe("Antigravity and Codex loop findings", () => {
    const fs = require("fs")
    const os = require("os")
    const path = require("path")
    const src = fs.readFileSync(path.join(__dirname, "..", "mcp.js"), "utf8")
    const classify = new Function(
        `${src.slice(src.indexOf("const INTENT_PATTERNS"), src.indexOf("// ── Tool definitions"))}; return classifyIntent`
    )()

    it("classic WebPageTest exports (data.median or data.average, with or without runs) get the re-export hint", () => {
        for (const data of [
            { average: { firstView: {} } },
            { median: { firstView: {} }, runs: { "1": {} } },
            { average: { firstView: {} }, runs: { "1": {} } },
        ]) {
            const res = toNormalized({ data })
            expect(res.error).toMatch(/classic/)
            expect(res.error).toMatch(/medians/)
        }
    })

    it("'sluggish' and a slowness regression are performance; a functional regression is not", () => {
        expect(classify("the homepage feels sluggish lately, what regressed?").primary).toBe("performance")
        expect(classify("LCP regressed after the upgrade").primary).toBe("performance")
        for (const q of [
            "Login regressed after the upgrade and now returns 500",
            "After the upgrade, product data loading regressed and the page returns 500",
            "The data loader regressed and now returns no results",
        ]) {
            expect(classify(q).primary).toBe("browser")
        }
        expect(classify("Conversion score regressed after the release").primary).not.toBe("performance")
        expect(classify("page load time regressed after the upgrade").primary).toBe("performance")
    })

    it("keywords match whole words, so 'APIary' and 'Formality' pick nothing", () => {
        const data = require("../browser-playbooks.json")
        const pick = (query: string) => require("../tools/browser").choosePlaybook({ query }, data).pb.id
        expect(pick("APIary is confusing")).not.toBe("DATA_NOT_LOADING")
        expect(pick("Formality is confusing")).not.toBe("INTERACTION_BROKEN")
        expect(pick("the buttons are not clicking")).toBe("INTERACTION_BROKEN")
    })

    it("a folder route component is read from its index file and the finding names that file", () => {
        const { staticFindings } = require("../lib/browser-context")
        const { makeProjectHelpers } = require("../lib/helpers")
        const root = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-dir-comp-"))
        fs.mkdirSync(path.join(root, "src/js/pages/DrugPage"), { recursive: true })
        fs.writeFileSync(
            path.join(root, "src/js/pages/DrugPage/index.js"),
            "const { data, nope } = useCurrentRouteData()\nexport default function P(){return null}\n"
        )
        const out = staticFindings({ helpers: makeProjectHelpers(root) }, { component_file: "src/js/pages/DrugPage" }, null)
        expect(out.route_component).toBe("src/js/pages/DrugPage/index.js")
        expect(JSON.stringify(out.route_data_usage)).toMatch(/nope/)
    })

    describe("measuring plan on a dev or production build", () => {
        const root2 = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-plan-net-"))
        const w = (f: string, c: string) => {
            fs.mkdirSync(path.dirname(path.join(root2, f)), { recursive: true })
            fs.writeFileSync(path.join(root2, f), c)
        }
        w("package.json", JSON.stringify({ name: "app", dependencies: { "catalyst-core": "1.4.0" } }))
        w("config/config.json", JSON.stringify({ WEB_SERVER_PORT: 3005 }))
        w("src/js/routes/index.js", 'import Home from "@pages/Home"\nexport default [{ path: "/", component: Home }]\n')
        w("src/js/pages/Home/index.js", "export default function Home(){return null}\n")
        const perf2 = require("../tools/performance")
        beforeAll(() => perf2.init({ dir: root2 }))
        afterEach(() => vi.unstubAllGlobals())
        afterAll(() => fs.rmSync(root2, { recursive: true, force: true }))
        const planFor = async (html: string) => {
            vi.stubGlobal("fetch", async () => new Response(html, { status: 200 }))
            return perf2.handle_performance_check({ project_path: root2 })
        }

        it("a dev server gets CPU throttling only", async () => {
            const out = await planFor('<script src="/@react-refresh"></script>')
            expect(out.checks.build).toBe("dev")
            const mobile = out.plan.find((p: any) => p.profile === "mobile")
            expect(mobile.conditions.network).toMatch(/CPU throttling only/)
        })

        it("a production server keeps Slow 4G for the mobile profile", async () => {
            const out = await planFor("<html></html>")
            expect(out.checks.build).toBe("prod")
            const mobile = out.plan.find((p: any) => p.profile === "mobile")
            expect(mobile.conditions.network).toMatch(/Slow 4G/)
        })
    })
})
