// Hardcoded USD price per 1M tokens. Update manually when providers change pricing.
const PRICING = {
    // audioInput: USD per 1M audio input tokens. null = the model takes no audio input, or no rate is confirmed; cost is
    // then reported as partial (audioCostUnknown) and never priced at the text rate.
    "gpt-4o-mini": { input: 0.15, cachedInput: 0.075, output: 0.60, audioInput: null },
    "gpt-5": { input: 1.25, cachedInput: 0.125, output: 10.00, audioInput: null },
    // audioInput confirmed on https://ai.google.dev/gemini-api/docs/pricing (same as text for this model)
    "gemini-3.5-flash": { input: 1.50, cachedInput: 0.15, output: 9.00, audioInput: 1.50 },
}

// Standard Claude API rates: https://platform.claude.com/docs/en/about-claude/pricing
// Cache writes are counted as plain input tokens, so a cache-heavy workload is slightly under-reported. Haiku 5.5
// prices above 100K-token prompts differ ($0.50 / $2.50) and are not modelled. Claude takes no audio input.
Object.assign(PRICING, {
    "claude-fable-5-2": { input: 8, cachedInput: 0.2, output: 40, audioInput: null },
    "claude-fable-5": { input: 10, cachedInput: 1, output: 50, audioInput: null },
    "claude-opus-4-8": { input: 5, cachedInput: 0.5, output: 25, audioInput: null },
    "claude-opus-4-7": { input: 5, cachedInput: 0.5, output: 25, audioInput: null },
    "claude-opus-4-6": { input: 5, cachedInput: 0.5, output: 25, audioInput: null },
    "claude-opus-4-5": { input: 5, cachedInput: 0.5, output: 25, audioInput: null },
    "claude-opus-4-5-20251101": { input: 5, cachedInput: 0.5, output: 25, audioInput: null },
    "claude-sonnet-4-6": { input: 3, cachedInput: 0.3, output: 15, audioInput: null },
    "claude-sonnet-4-5": { input: 3, cachedInput: 0.3, output: 15, audioInput: null },
    "claude-sonnet-4-5-20250929": { input: 3, cachedInput: 0.3, output: 15, audioInput: null },
    "claude-haiku-4-5": { input: 1, cachedInput: 0.1, output: 5, audioInput: null },
    "claude-haiku-4-5-20251001": { input: 1, cachedInput: 0.1, output: 5, audioInput: null },
    "claude-fable-5-1": { input: 10.0, cachedInput: 0.25, output: 50.0, audioInput: null },
    "claude-opus-5-5": { input: 4.0, cachedInput: 0.2, output: 20.0, audioInput: null },
    "claude-opus-5": { input: 5.0, cachedInput: 0.5, output: 25.0, audioInput: null },
    "claude-sonnet-5-5": { input: 2.0, cachedInput: 0.1, output: 10.0, audioInput: null },
    "claude-sonnet-5": { input: 2.0, cachedInput: 0.2, output: 10.0, audioInput: null },
    "claude-haiku-5-5": { input: 0.1, cachedInput: 0.01, output: 0.5, audioInput: null },
})

const DEFAULT_PRICING = { input: 0, cachedInput: 0, output: 0 }

function getPricing(model) {
    return PRICING[model] ?? DEFAULT_PRICING
}

// ─── developer-set prices ─────────────────────────────────────────────────────
// The table above is best-effort and goes stale; AI_CONFIG.pricing is the developer's own and wins over it:
//   "pricing": { "<model id>": { "input": 2, "output": 10, "cachedInput": 0.2, "audioInput": null } }
// USD per 1M tokens. `catalyst-ai pricing` builds it by asking. cachedInput defaults to the input price (no discount
// assumed), audioInput to null (audio cost reported as unknown rather than priced as text).
// perImage (optional): USD per generated image, for image.generate models. There is no built-in per-image price; it is
// developer-set only. A perImage-only entry ({ "perImage": 0.04 }) leaves token rates null (unknown).

const num = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0

/** -> { pricing, errors }: valid entries normalised, bad ones left out and described. Never throws. */
function normalizePricing(raw) {
    const pricing = {}
    const errors = []
    if (raw === undefined || raw === null) return { pricing, errors }
    if (typeof raw !== "object" || Array.isArray(raw)) return { pricing, errors: ["pricing must be an object keyed by model id"] }
    for (const [model, p] of Object.entries(raw)) {
        if (!p || typeof p !== "object" || Array.isArray(p)) { errors.push(`${model}: needs { input, output } or { perImage }`); continue }
        if (p.perImage !== undefined && !num(p.perImage)) { errors.push(`${model}: perImage must be a non-negative number (USD per image)`); continue }
        // A model priced per image alone (no token rates) is allowed; token cost is then reported as unknown.
        // A token field of any kind means the entry is not per-image-only: it must then carry full token rates, never lose one silently.
        const perImageOnly = p.perImage !== undefined && p.input === undefined && p.output === undefined && p.cachedInput === undefined
        if (!perImageOnly && (!num(p.input) || !num(p.output))) { errors.push(`${model}: input and output must be non-negative numbers (USD per 1M tokens)`); continue }
        if (p.cachedInput !== undefined && !num(p.cachedInput)) { errors.push(`${model}: cachedInput must be a non-negative number`); continue }
        if (p.audioInput !== undefined && p.audioInput !== null && !num(p.audioInput)) { errors.push(`${model}: audioInput must be a number or null`); continue }
        pricing[model] = perImageOnly
            ? { input: null, cachedInput: null, output: null, audioInput: p.audioInput ?? null, perImage: p.perImage }
            : { input: p.input, cachedInput: p.cachedInput ?? p.input, output: p.output, audioInput: p.audioInput ?? null, ...(p.perImage !== undefined && { perImage: p.perImage }) }
    }
    return { pricing, errors }
}

/** Where a model's price comes from: "configured" (AI_CONFIG.pricing), "built-in", or "missing". */
function priceSource(model, configured = {}) {
    if (Object.prototype.hasOwnProperty.call(configured, model)) return "configured"
    return Object.prototype.hasOwnProperty.call(PRICING, model) ? "built-in" : "missing"
}

/** The price to use for `model`, or undefined when nothing is known. Developer-set prices win. */
function lookupPricing(model, configured = {}) {
    return priceSource(model, configured) === "configured" ? configured[model] : PRICING[model]
}

/**
 * Cost of an image.generate result. `usage` is the /image response `usage` ({ images, promptTokens, completionTokens }),
 * `price` a lookupPricing() result. Returns { cost, partial }: cost is null when nothing could be priced (no price, or
 * neither a perImage rate nor token rates); partial is true when some billed part (images or tokens) had no rate.
 * Never invents a price. Keep in sync with imageCost in metrics.js.
 */
function imageCost(usage, price) {
    if (!usage || !price) return { cost: null, partial: false }
    const images = usage.images ?? 0
    const tokens = (usage.promptTokens ?? 0) + (usage.completionTokens ?? 0)
    const perImageKnown = typeof price.perImage === "number"
    const tokensKnown = typeof price.input === "number" && typeof price.output === "number"
    if (!perImageKnown && !tokensKnown) return { cost: null, partial: false }
    const cost =
        (perImageKnown ? images * price.perImage : 0) +
        (tokensKnown ? ((usage.promptTokens ?? 0) / 1e6) * price.input + ((usage.completionTokens ?? 0) / 1e6) * price.output : 0)
    const partial = (images > 0 && !perImageKnown) || (tokens > 0 && !tokensKnown)
    return { cost, partial }
}

// Exported, so frozen: nothing may change a built-in rate in place.
for (const entry of Object.values(PRICING)) Object.freeze(entry)
Object.freeze(PRICING)

module.exports = { PRICING, getPricing, normalizePricing, priceSource, lookupPricing, imageCost }
