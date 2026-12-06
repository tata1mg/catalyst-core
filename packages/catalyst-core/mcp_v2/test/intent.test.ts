// RFC(devtools-mcp): unit tests for lib/intent.js (moved from mcp.js). The table is
// the one in the RFC (section 3.5). describe/it/expect come from vitest globals.
const intent: {
    classifyIntent: (q: string) => { intents: string[]; primary: string; out_of_scope: boolean; next_action: string }
    isGateExempt: (name: string) => boolean
    OUT_OF_SCOPE_MESSAGE: string
} = require("../lib/intent.js")

describe("classifyIntent — RFC table", () => {
    const rows: [string, string, boolean][] = [
        ["the deals widget on the homepage is not populating", "browser", false],
        ["some error is coming on http://localhost:3005/products?cat=shoes", "browser", false],
        ["homepage loading slow", "browser", false],
        ["show me the console errors", "browser", false],
        ["compare performance after the refactor", "performance", false],
        ["analyze this lighthouse report ./lh.json", "performance", false],
        ["here is our webpagetest result, why is LCP 4s", "performance", false],
        ["give me a performance report for the homepage", "performance", false],
        ["the page is acting weird", "unknown", false],
        ["how do I add a button", "guidance", false],
        ["what is hydration", "guidance", false],
        ["convert my app", "execute", false],
        ["raise an issue", "feedback", false],
    ]
    for (const [query, primary, oos] of rows) {
        it(`"${query}" → ${primary}`, () => {
            const r = intent.classifyIntent(query)
            expect(r.primary).toBe(primary)
            expect(r.out_of_scope).toBe(oos)
        })
    }
})

describe("classifyIntent — unchanged behaviour", () => {
    it("config questions stay status, not performance", () => {
        expect(intent.classifyIntent("check my config.json").primary).toBe("status")
    })
    it("'results' alone does not trigger performance", () => {
        expect(intent.classifyIntent("what are the results of conversion").primary).toBe("guidance")
    })
    it("unrelated queries are still out of scope", () => {
        expect(intent.classifyIntent("write me a poem about cats").out_of_scope).toBe(true)
    })
})

describe("gate exemption", () => {
    it("exempts only the two new tools", () => {
        expect(intent.isGateExempt("plan_browser_debug")).toBe(true)
        expect(intent.isGateExempt("performance_check")).toBe(true)
        expect(intent.isGateExempt("query_knowledge")).toBe(false)
    })
    it("out-of-scope message lists the new capabilities", () => {
        expect(intent.OUT_OF_SCOPE_MESSAGE).toMatch(/browser debugging/)
        expect(intent.OUT_OF_SCOPE_MESSAGE).toMatch(/Lighthouse/)
    })
})
