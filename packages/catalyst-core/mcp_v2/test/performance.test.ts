// RFC(devtools-mcp): tests for performance_check (tools/performance.js): stage
// selection, plan output, adapters and recipes against fixtures, compare_with.
const fs = require("fs")
const os = require("os")
const path = require("path")
const perf: typeof import("../tools/performance.js") = require("../tools/performance.js")

const FIXTURES = path.join(__dirname, "fixtures")

function makeProject(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-mcp-perf-"))
    const write = (rel: string, content: string) => {
        fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
        fs.writeFileSync(path.join(dir, rel), content)
    }
    write("package.json", JSON.stringify({ name: "app", dependencies: { "catalyst-core": "1.0.2" }, _moduleAliases: { "@containers": "src/js/containers" } }))
    write("config/config.json", JSON.stringify({ NODE_SERVER_HOSTNAME: "localhost", NODE_SERVER_PORT: 1 }))
    write(
        "src/js/routes/index.js",
        `import { split } from "catalyst-core"
const Home = split(() => import("@containers/Home/Home"))
import Product from "@containers/Product/Product"
const routes = [
    { path: "/", end: true, component: Home },
    { path: "/product/:id", component: Product },
]
export default routes
`
    )
    write("src/js/containers/Home/Home.js", "export default function Home() { return null }\n")
    write("src/js/containers/Product/Product.js", "export default function Product() { return null }\n")
    return dir
}

let project: string
beforeAll(() => {
    project = makeProject()
    perf.init(null)
})
afterAll(() => fs.rmSync(project, { recursive: true, force: true }))

describe("stage selection", () => {
    it("no report → plan; report or report_path → analyze", () => {
        expect(perf.validateStage({ routes: ["/"] }).stage).toBe("plan")
        expect(perf.validateStage({ report_path: "x.json" }).stage).toBe("analyze")
        expect(perf.validateStage({ report: { source: "agent", kind: "lab", metrics: {} } }).stage).toBe("analyze")
    })
    it("rejects mixed inputs", async () => {
        const r = await perf.handle_performance_check({ routes: ["/"], report_path: "x.json", project_path: project })
        expect(r.stage).toBeNull()
        expect(r.error).toMatch(/Mixed inputs/)
        const r2 = await perf.handle_performance_check({ report: { source: "agent", kind: "lab", metrics: {} }, report_path: "x.json", project_path: project })
        expect(r2.error).toMatch(/either `report` or `report_path`/)
    })
})

describe("plan stage", () => {
    it("one block per route × profile; dynamic routes need sample values", async () => {
        const r = await perf.handle_performance_check({ routes: ["/", "/product/:id"], profiles: ["mobile", "desktop"], runs: 3, project_path: project })
        expect(r.stage).toBe("plan")
        expect(r.plan?.length).toBe(2)
        expect(r.needs_sample_values).toEqual(["/product/:id"])
        expect(r.checks?.server).toBe("down")
        expect(r.metrics).toHaveProperty("lcp")
    })
    it("route_params fill dynamic routes", async () => {
        const r = await perf.handle_performance_check({ routes: ["/product/:id"], route_params: { "/product/:id": { id: "123" } }, project_path: project })
        expect(r.plan?.[0].url).toMatch(/\/product\/123$/)
    })
})

describe("analyze stage — Lighthouse fixture", () => {
    it("normalizes and fires the expected recipes, ranked", async () => {
        const r = await perf.handle_performance_check({ report_path: path.join(FIXTURES, "lighthouse.json"), build: "prod", project_path: project })
        expect(r.stage).toBe("analyze")
        expect(r.format).toBe("lighthouse")
        const res = r.results![0]
        const ids = res.findings.map((f) => f.recipe)
        expect(ids).toEqual(expect.arrayContaining(["slow-ssr-fetch", "lcp-load-delay", "large-js"]))
        // "/" uses split(), so the no-split recipe must NOT fire.
        expect(ids).not.toContain("large-js-no-split")
        expect(ids).not.toContain("high-cls")
        expect(res.findings[0].severity).toBe("poor")
        expect(res.facts.route_uses_split).toBe(true)
        expect(r.next_evidence?.length).toBeGreaterThan(0)
    })

    it("dev-build guard downgrades findings", async () => {
        const r = await perf.handle_performance_check({ report_path: path.join(FIXTURES, "lighthouse.json"), build: "dev", project_path: project })
        const f = r.results![0].findings
        expect(f.map((x) => x.recipe)).toContain("dev-build-numbers")
        expect(f.filter((x) => x.recipe !== "dev-build-numbers").every((x) => x.severity === "low")).toBe(true)
    })
})

describe("analyze stage — PSI fixture", () => {
    it("gives a lab and a field report; field recipes fire", async () => {
        const r = await perf.handle_performance_check({ report_path: path.join(FIXTURES, "psi.json"), project_path: project })
        expect(r.results?.map((x) => x.kind)).toEqual(["lab", "field"])
        const field = r.results![1]
        const ids = field.findings.map((f) => f.recipe)
        expect(ids).toEqual(expect.arrayContaining(["poor-field-inp", "high-cls", "field-vs-lab-gap"]))
        const lab = r.results![0]
        expect(lab.findings.length).toBe(0)
    })
})

describe("analyze stage — inline reports and compare_with", () => {
    const before = {
        source: "agent",
        kind: "lab",
        build: "prod",
        url: "http://localhost:1/",
        profile: "mobile",
        metrics: { ttfb: 1950, fcp: 2100, lcp: 3100, cls: 0.02, tbt: 150, js_kb: 300, transfer_kb: 900, requests: 40 },
    }
    const after = { ...before, metrics: { ...before.metrics, ttfb: 700, lcp: 2300 } }

    it("compare_with accepts an inline report and returns a delta", async () => {
        const r = await perf.handle_performance_check({ report: [after], compare_with: before, project_path: project })
        const d = r.delta![0].metrics
        expect(d.ttfb.direction).toBe("improved")
        expect(d.ttfb.change).toBe(-1250)
        expect(r.results![0].findings.map((f) => f.recipe)).not.toContain("slow-ssr-fetch")
    })

    it("WebPageTest is not supported until a real sample exists", async () => {
        const r = await perf.handle_performance_check({ report: { data: { median: { firstView: {} } } }, project_path: project })
        expect(r.error).toMatch(/WebPageTest reports are not supported yet/)
    })
})
