// Cost metrics for cloud runs and the cloud-equivalent estimate for on-device runs (tracking issue #523, task 1.5).
// Rates come from provider pricing pages; an unknown audio rate must never be silently priced as text.
const metrics = import("../src/metrics.js")
const cm = async (u: any, t?: any) => (await metrics).computeMetrics(u, t)!
const pricing: { PRICING: Record<string, any> } = require("../src/pricing.js")
const route: typeof import("../src/route.js") = require("../src/route.js")

const usage = (over: Record<string, unknown> = {}) => ({
    provider: "gemini", model: "gemini-3.5-flash", promptTokens: 1_000_000, cachedTokens: 0, completionTokens: 0, reasoningTokens: 0, ...over,
})

// Standard rates by model from https://platform.claude.com/docs/en/about-claude/pricing.
const claudeRates = [
    ["claude-fable-5-2", 8, 0.2, 40],
    ["claude-fable-5-1", 10, 0.25, 50],
    ["claude-fable-5", 10, 1, 50],
    ["claude-opus-5-5", 4, 0.2, 20],
    ["claude-opus-5", 5, 0.5, 25],
    ["claude-opus-4-8", 5, 0.5, 25],
    ["claude-opus-4-7", 5, 0.5, 25],
    ["claude-opus-4-6", 5, 0.5, 25],
    ["claude-opus-4-5", 5, 0.5, 25],
    ["claude-opus-4-5-20251101", 5, 0.5, 25],
    ["claude-sonnet-5-5", 2, 0.1, 10],
    ["claude-sonnet-5", 2, 0.2, 10],
    ["claude-sonnet-4-6", 3, 0.3, 15],
    ["claude-sonnet-4-5", 3, 0.3, 15],
    ["claude-sonnet-4-5-20250929", 3, 0.3, 15],
    ["claude-haiku-5-5", 0.1, 0.01, 0.5],
    ["claude-haiku-4-5", 1, 0.1, 5],
    ["claude-haiku-4-5-20251001", 1, 0.1, 5],
] as const

describe("pricing tables", () => {
    it("pricing.js (server) and metrics.js (browser) carry identical prices", async () => {
        const { PRICING } = await metrics
        expect(PRICING).toEqual(pricing.PRICING)
    })

    it("covers every built-in Claude model with a known-cost case", () => {
        const claudeModels = Object.keys(pricing.PRICING).filter((model) => model.startsWith("claude-"))
        expect(claudeModels.sort()).toEqual(claudeRates.map(([model]) => model).sort())
    })

    it.each(claudeRates)("prices uncached input, cache hits and output for %s", async (model, input, cached, output) => {
        const m = await cm(usage({
            provider: "anthropic", model, promptTokens: 50_000, cachedTokens: 10_000, completionTokens: 5_000,
        }))
        expect(m.cost).toBeCloseTo(0.04 * input + 0.01 * cached + 0.005 * output, 8)
    })

    it("every entry states an audio-input rate explicitly (a number or null), never leaves it implied", () => {
        for (const [model, price] of Object.entries(pricing.PRICING)) {
            expect(price, model).toHaveProperty("audioInput")
        }
    })
})

describe("computeMetrics", () => {
    it("text-only cost is unchanged: input, cached and output at their rates", async () => {
        const m = await cm(usage({ promptTokens: 1_000_000, cachedTokens: 200_000, completionTokens: 100_000 }), { genMs: 1000 })
        // 800k * 1.5 + 200k * 0.15 + 100k * 9 per 1M
        expect(m.cost).toBeCloseTo(1.2 + 0.03 + 0.9, 6)
        expect(m.audioTokens).toBe(0)
        expect(m.audioCostUnknown).toBe(false)
    })

    it("prices audio tokens at the audio rate, not the text rate", async () => {
        const { PRICING, setPricingOverrides } = await metrics
        // Rates are changed through the supported route (a developer's own prices), not by editing the built-in table in place.
        setPricingOverrides({ "gemini-3.5-flash": { input: 1.5, output: 9, audioInput: 3 } }) // audio costs more than text (1.5)
        try {
            const m = await cm(usage({ promptTokens: 1_000_000, audioTokens: 400_000 }))
            expect(m.cost).toBeCloseTo(0.6 * 1.5 + 0.4 * 3, 6)
            expect(m.audioTokens).toBe(400_000)
            expect(m.audioCostUnknown).toBe(false)
        } finally {
            setPricingOverrides({})
        }
        expect(Object.isFrozen(PRICING)).toBe(true)
        expect(() => { (PRICING as any)["gemini-3.5-flash"].audioInput = 99 }).toThrow(TypeError) // the built-in table cannot be edited in place
    })

    it("flags audio cost as unknown when the model has no confirmed audio rate, instead of pricing it as text", async () => {
        const m = await cm(usage({ provider: "openai", model: "gpt-4o-mini", promptTokens: 1_000_000, audioTokens: 400_000 }))
        expect(m.audioCostUnknown).toBe(true)
        expect(m.cost).toBeCloseTo(0.6 * 0.15, 6) // only the non-audio input is costed
    })

    it("gemini-3.5-flash audio is priced at the confirmed official rate", async () => {
        const { PRICING } = await metrics
        expect(PRICING["gemini-3.5-flash"].audioInput).toBe(1.5)
    })
})

describe("usage normalizers carry audio tokens only when present", () => {
    const n = route._internal

    it("openai chat: prompt_tokens_details.audio_tokens", () => {
        const u = n.normalizeOpenAIChatUsage({ prompt_tokens: 100, completion_tokens: 10, prompt_tokens_details: { audio_tokens: 60 } }, "gpt-audio-1.5")
        expect(u!.audioTokens).toBe(60)
    })

    it("gemini: promptTokensDetails AUDIO", () => {
        const u = n.normalizeGeminiUsage(
            { promptTokenCount: 100, candidatesTokenCount: 5, promptTokensDetails: [{ modality: "TEXT", tokenCount: 20 }, { modality: "AUDIO", tokenCount: 80 }] },
            "gemini-3.5-flash"
        )
        expect(u!.audioTokens).toBe(80)
    })

    it("the key is absent for text-only usage, so existing payloads are unchanged", () => {
        expect(n.normalizeOpenAIChatUsage({ prompt_tokens: 10, completion_tokens: 5 }, "gpt-4o")).not.toHaveProperty("audioTokens")
        expect(n.normalizeGeminiUsage({ promptTokenCount: 10, candidatesTokenCount: 5 }, "g")).not.toHaveProperty("audioTokens")
    })
})

describe("estimateCloudEquivalent (on-device runs)", () => {
    it("prices known input and output tokens at the reference model's text rates and labels it an estimate", async () => {
        const { estimateCloudEquivalent } = await metrics
        const e = estimateCloudEquivalent({ inputTokens: 1_000_000, outputTokens: 100_000 }, "gemini-3.5-flash")
        expect(e).toEqual({ model: "gemini-3.5-flash", cost: 1.5 + 0.9, estimated: true })
    })

    it("returns null when token counts are unknown or the model has no price", async () => {
        const { estimateCloudEquivalent } = await metrics
        expect(estimateCloudEquivalent({ inputTokens: null, outputTokens: 10 })).toBeNull()
        expect(estimateCloudEquivalent({ inputTokens: 10, outputTokens: 10 }, "no-such-model")).toBeNull()
    })
})

describe("computeMetrics with a usage frame that leaves a field out", () => {
    it("totals what is there instead of NaN", async () => {
        const m: any = await cm({ provider: "openai", model: "m", promptTokens: 10, completionTokens: 5 }, { ttftMs: 1, genMs: 100 })
        expect(m.totalTokens).toBe(15)
    })
})

