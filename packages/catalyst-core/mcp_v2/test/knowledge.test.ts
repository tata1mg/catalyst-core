// query_knowledge and debug_issue against the real knowledge-base.json, seeded
// into an in-memory DB the way setup.js seeds context.db. Each question is one
// an agent building a Catalyst app asks; the answer must carry the fact it
// needs, including the one-time setup the API depends on.
const fs: typeof import("fs") = require("fs")
const path: typeof import("path") = require("path")
const { openDatabase }: typeof import("../lib/db.js") = require("../lib/db.js")
const { seedKnowledgeBase }: typeof import("../lib/seed.js") = require("../lib/seed.js")
const knowledge: typeof import("../tools/knowledge.js") = require("../tools/knowledge.js")
const debug: typeof import("../tools/debug.js") = require("../tools/debug.js")

const MCP_DIR = path.join(__dirname, "..")
const KB_PATH = path.join(MCP_DIR, "knowledge-base.json")
const KB: { section: string; title: string; content: string; github_files?: string[] }[] = JSON.parse(
    fs.readFileSync(KB_PATH, "utf8")
)

interface Result {
    title: string
    content: string
    section: string
}

beforeAll(() => {
    const db = openDatabase(":memory:")
    db.exec(fs.readFileSync(path.join(MCP_DIR, "schema.sql"), "utf8"))
    seedKnowledgeBase(db, KB_PATH)
    knowledge.init(db)
    debug.init(db)
})

async function ask(query: string, keywords?: string[]): Promise<Result[]> {
    const res: any = await knowledge.handle_query_knowledge({ query, keywords })
    return res.results || []
}

const text = (results: Result[]) => results.map((r) => `${r.title}\n${r.content}`).join("\n\n")

describe("query_knowledge: answers carry the API and its setup", () => {
    it("how do I use the camera", async () => {
        const results = await ask("how do I use the camera")
        // Two entries answer this: the useCamera hook, and camera access from
        // web content (1.3.3+). The hook must be one of the first two.
        expect(results.slice(0, 2).some((r) => /useCamera/.test(r.title))).toBe(true)
        const answer = text(results)
        expect(answer).toContain("catalyst-core/hooks")
        expect(answer).toContain("no WebBridge.init() call is needed")
        expect(answer).toContain("takePhoto()")
    })

    it("how do I add page metadata", async () => {
        const results = await ask("how do I add page metadata")
        expect(results[0].title).toMatch(/setMetaData/)
        const answer = text(results.slice(0, 2))
        expect(answer).toContain("setMetaData(routeData, route)")
        expect(answer).toContain("{ data, error, isFetching, isFetched, params, location }")
        expect(answer).toContain("<MetaTag />")
        expect(answer).toContain("split()")
    })

    it("how do I expose a tool to an AI agent", async () => {
        const answer = text(await ask("how do I expose a tool to an AI agent"))
        for (const fact of [
            "useTool",
            "WebMcpProvider",
            "installShim()",
            "catalyst-core/webmcp/shim",
            "<Outlet />",
        ]) {
            expect(answer).toContain(fact)
        }
        expect(answer).toContain("PREFLIGHT-023")
    })

    it("asking for useTool alone still returns the provider and shim setup", async () => {
        const results = await ask("useTool", ["useTool"])
        const tool = results.find((r) => /Authoring Tools/.test(r.title))
        expect(tool?.content).toMatch(/^SETUP \(once, required for useTool\)/)
        expect(tool?.content).toContain("WebMcpProvider")
        expect(tool?.content).toContain("installShim()")
    })

    it("how do I load data for a page", async () => {
        const results = await ask("how do I load data for a page")
        expect(results[0].section).toBe("data_fetching")
        const answer = text(results)
        expect(answer).toContain("wrap the page in split()")
        expect(answer).toContain("useCurrentRouteData()")
        expect(answer).toContain("({ req, res, route, params, searchParams }, { store })")
        expect(answer).toContain(
            "({ route, location, params, searchParams, navigate }, fetcherArgs, refetchArgs)"
        )
        expect(answer).toContain("{ data, error, isFetching, isFetched, refetch, clear }")
    })

    it("how do I page a list with query params", async () => {
        const results = await ask("how do I page a list with query params")
        expect(results[0].title).toMatch(/query params/)
        const answer = results[0].content
        expect(answer).toContain("a plain object on the server, a URLSearchParams in the browser")
        expect(answer).toContain("<Link to={`?page=${data.page + 1}`}>")
        expect(answer).toContain("split()")
    })

    it("how do I add a new page", async () => {
        const results = await ask("how do I add a new page")
        expect(results[0].title).toMatch(/Routes/)
        expect(results[0].content).toContain("{ path, component }")
        expect(results[0].content).toContain("src/js/containers")
    })

    it.each(["how do I code split routes", "my bundle is too big", "how do I split a route"])(
        "recommends per-route splitting for %s",
        async (query) => {
            const results = await ask(query)
            const example = results.slice(0, 3).find((r) => r.title.startsWith("Route code splitting"))
            expect(example?.content).toContain('split(() => import("./pages/route-N.jsx"))')
            expect(example?.content).toContain("wrapper.load()")
            expect(example?.content).toContain("window.__SSR_RENDERED_COMPONENTS__")
            expect(example?.content).toContain("169 pages")
        }
    )

    it("which aliases exist", async () => {
        const answer = text(await ask("which module aliases are required"))
        expect(answer).toContain('"@containers": "src/js/containers"')
        expect(answer).toContain("@pages, @components, @static")
    })
})

describe("query_knowledge: Google sign-in, push and Google Play on Android", () => {
    it("which SHA-1 does Google sign-in need", async () => {
        const answer = text(await ask("which SHA-1 fingerprint do I need for Google sign-in"))
        expect(answer).toContain("SHA-1 of the APP SIGNING KEY")
        expect(answer).toContain("<appId>.debug")
        expect(answer).toContain("WEB APPLICATION client")
    })

    it("how do I verify the Google token on the server", async () => {
        const answer = text(await ask("how do I verify the Google ID token on my server"))
        expect(answer).toContain("aud equals your web client ID")
        expect(answer).toContain("nonce equals the one it issued")
    })

    it("how do I open a page when a notification is tapped", async () => {
        const answer = text(await ask("how do I open a page when a notification is tapped"))
        expect(answer).toContain("THE APP MUST DEFINE THAT ROUTE")
        expect(answer).toContain('{ path: "/notification", component: NotificationOpen }')
    })

    it("how do I send a push notification", async () => {
        const answer = text(await ask("how do I send a push notification from my server"))
        expect(answer).toContain("messages:send")
        expect(answer).toContain("data.data key as a JSON string")
        expect(answer).toContain("Always send the notification block")
    })

    it("does a new native feature need a new Play Store build", async () => {
        const answer = text(await ask("do I need a new Play Store build after I turn on Google sign-in"))
        expect(answer).toContain("need a new .aab on Google Play")
        expect(answer).toContain("OLD BUILDS LOAD THE NEW SITE")
    })

    it("gives the notification permission values in capitals", () => {
        const entry = KB.find((e) => e.title.startsWith("useNotificationPermission"))
        expect(entry?.content).toContain("'GRANTED', 'DENIED' or 'NOT_DETERMINED'")
    })
})

describe("query_knowledge: upgrade notes stay out of normal answers", () => {
    it("keeps version_migration entries out of a how-to answer", async () => {
        for (const q of ["how do I add page metadata", "how do I load data for a page", "router imports"]) {
            const results = await ask(q)
            expect(results.length, q).toBeGreaterThan(0)
            expect(
                results.filter((r) => r.section === "version_migration").map((r) => r.title),
                q
            ).toEqual([])
        }
    })

    it("returns them for an upgrade question", async () => {
        const results = await ask("how do I upgrade from 0.3 to 1.0")
        expect(results[0].title).toBe("Upgrading catalyst-core 0.3.x to 1.0.0")
        const legacy = await ask("migrate a 0.2 webpack app")
        expect(legacy.some((r) => /0\.2\.x \(webpack\)/.test(r.title))).toBe(true)
    })
})

describe("knowledge-base.json content", () => {
    it("has no legacy-only or stale entries", () => {
        for (const e of KB) {
            const where = e.title
            expect(e.title, where).not.toMatch(/^Legacy 0\.2\.x/)
            expect(e.content, where).not.toMatch(
                /must (call|initiali[sz]e) WebBridge|__PLATFORM__|APPLICATION_UID/
            )
            expect(e.content, where).not.toMatch(
                /sentry\.config\.json\. Catalyst|node_modules\/catalyst-core\/src\//
            )
            expect(e.content, where).not.toMatch(/export const App = \(\{ children \}\)/)
        }
    })

    it("only mentions 0.2.x-era APIs in upgrade notes or framework identity", () => {
        for (const e of KB) {
            if (["version_migration", "framework_identity"].includes(e.section)) continue
            if (
                /^(Router imports|React and react-router|Vite build runtime|Custom Vite plugins)/.test(
                    e.title
                )
            )
                continue
            expect(e.content, e.title).not.toMatch(/@tata1mg\/router|loadableReady|webpackConfig\.js/)
        }
    })

    it("points github_files at files that exist", () => {
        const repoRoot = path.join(MCP_DIR, "..", "..", "..")
        for (const e of KB) {
            for (const file of e.github_files || []) {
                expect(fs.existsSync(path.join(repoRoot, file)), `${e.title}: ${file}`).toBe(true)
            }
        }
    })
})

describe("debug_issue", () => {
    it("explains searchParams.get on the server", () => {
        const res: any = debug.handle_debug_issue({
            symptom: "searchParams.get is not a function in serverFetcher",
        })
        expect(res.matched_errors[0].cause).toContain("plain object")
        expect(res.relevant_knowledge.length).toBeGreaterThan(0)
        expect(res.relevant_knowledge.every((k: any) => !/^Upgrading/.test(k.title))).toBe(true)
    })

    it("explains fetchers that never run", () => {
        const res: any = debug.handle_debug_issue({
            symptom: "useCurrentRouteData data is always null, fetcher never runs",
        })
        expect(res.matched_errors[0].fix).toContain("split(")
    })

    it("gives both halves of the notification tap workaround", () => {
        const res: any = debug.handle_debug_issue({
            symptom: "tapping a notification opens page not found on Android",
        })
        // The redirect alone fails on a host that merges repeated slashes.
        expect(res.matched_errors[0].fix).toContain("window.history.replaceState")
        expect(res.matched_errors[0].fix).toContain("res.redirect")
    })

    it.each([
        ["tapping a notification opens page not found on Android", "//notification"],
        ["Google sign-in cancelled but the user did not cancel", "GetCredentialCancellationException"],
        ["No matching client found for package name in google-services.json", ".debug"],
    ])("explains: %s", (symptom, fact) => {
        const res: any = debug.handle_debug_issue({ symptom })
        expect(res.matched_errors[0].cause).toContain(fact)
    })
})

describe("lib/db", () => {
    it("rolls a failed transaction back", () => {
        const db = openDatabase(":memory:")
        db.exec("CREATE TABLE t (a INTEGER)")
        const insert = db.prepare("INSERT INTO t (a) VALUES (?)")
        const fail = db.transaction(() => {
            insert.run(1)
            throw new Error("boom")
        })
        expect(() => fail()).toThrow("boom")
        expect((db.prepare("SELECT count(*) AS c FROM t").get() as any).c).toBe(0)
        db.close()
    })
})
