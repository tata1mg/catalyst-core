// POST /:provider/generate: genConfig.maxTokens is validated before a paid call is made.
const router: typeof import("../src/route.js") = require("../src/route.js")

function post(provider: string, body: unknown): Promise<any> {
    return new Promise((resolve, reject) => {
        const res: any = {
            statusCode: 200, jsonBody: undefined, setHeader() {}, on() {},
            status(code: number) { this.statusCode = code; return this },
            json(b: unknown) { this.jsonBody = b; resolve(res) },
        }
        router.handle({ method: "POST", url: `/${provider}/generate`, params: { provider }, body, headers: {}, on() {} } as any, res, (err: unknown) => { if (err) reject(err) })
    })
}

describe("POST /:provider/generate: maxTokens", () => {
    const ORIGINAL = process.env.AI_CONFIG
    beforeEach(() => {
        process.env.AI_CONFIG = JSON.stringify({ enabled: true, providers: { anthropic: { apiKey: "a", defaultModel: "claude-x" } } })
        vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ content: [{ type: "text", text: "ok" }], usage: { input_tokens: 1, output_tokens: 1 } }), { status: 200 })))
    })
    afterEach(() => {
        vi.unstubAllGlobals()
        if (ORIGINAL === undefined) delete process.env.AI_CONFIG
        else process.env.AI_CONFIG = ORIGINAL
    })

    it.each([0, -5, 1.5, "100", 64_001, 10_000_000])("refuses maxTokens %s as a client mistake (400), before any provider call", async (maxTokens) => {
        const res = await post("anthropic", { messages: [{ role: "user", content: "hi" }], genConfig: { maxTokens } })
        expect(res.statusCode).toBe(400)
        expect(String(res.jsonBody.error)).toMatch(/genConfig\.maxTokens/)
        expect(fetch).not.toHaveBeenCalled()
    })

    it("accepts a sensible value and an absent one", async () => {
        const ok = await post("anthropic", { messages: [{ role: "user", content: "hi" }], genConfig: { maxTokens: 256 } })
        expect(ok.statusCode).toBe(200)
        const none = await post("anthropic", { messages: [{ role: "user", content: "hi" }] })
        expect(none.statusCode).toBe(200)
    })

    it("forwards exactly 64,000 tokens at the default ceiling", async () => {
        const body = { messages: [{ role: "user", content: "hi" }], genConfig: { maxTokens: 64_000 } }
        expect((await post("anthropic", body)).statusCode).toBe(200)
        expect(fetch).toHaveBeenCalledTimes(1)
        const sent = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body))
        expect(sent.max_tokens).toBe(64_000)
    })

    it("rejects oversize requests without sending them when valid calls run concurrently", async () => {
        const body = { messages: [{ role: "user", content: "hi" }] }
        const limits = [64_000, 64_001, 1024, 10_000_000]
        const results = await Promise.all(limits.map((maxTokens) => post("anthropic", { ...body, genConfig: { maxTokens } })))
        expect(results.map(({ statusCode }) => statusCode)).toEqual([200, 400, 200, 400])
        const sent = vi.mocked(fetch).mock.calls.map(([, options]) => JSON.parse(String(options?.body)).max_tokens)
        expect(sent.sort((a, b) => a - b)).toEqual([1024, 64_000])
    })

    it("allows a configured ceiling up to the published model maximum", async () => {
        const config = JSON.parse(process.env.AI_CONFIG!)
        config.maxOutputTokens = 200_000
        process.env.AI_CONFIG = JSON.stringify(config)
        const body = { model: "claude-fable-5-2", messages: [{ role: "user", content: "hi" }] }
        expect((await post("anthropic", { ...body, genConfig: { maxTokens: 128_000 } })).statusCode).toBe(200)
        expect((await post("anthropic", { ...body, genConfig: { maxTokens: 128_001 } })).statusCode).toBe(400)
        expect(fetch).toHaveBeenCalledTimes(1)
    })

    it("honors lower app and provider-configured model limits", async () => {
        const config = JSON.parse(process.env.AI_CONFIG!)
        config.maxOutputTokens = 2_000
        config.providers.anthropic.modelOutputTokenLimits = { "claude-x": 1_000 }
        process.env.AI_CONFIG = JSON.stringify(config)
        const body = { messages: [{ role: "user", content: "hi" }] }
        expect((await post("anthropic", { ...body, model: "claude-other", genConfig: { maxTokens: 2_001 } })).statusCode).toBe(400)
        expect((await post("anthropic", { ...body, genConfig: { maxTokens: 1_001 } })).statusCode).toBe(400)
        expect((await post("anthropic", body)).statusCode).toBe(200)
        expect(vi.mocked(fetch).mock.calls).toHaveLength(1)
        const sent = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body))
        expect(sent.max_tokens).toBe(1_000)
    })
})
