"use strict"

const { isUpgradeQuestion } = require("./knowledge")
// Symptoms that only show in the running page (same words as the `browser` intent in mcp.js).
const RUNTIME_SYMPTOM =
    /\b(console|hydrat\w*|blank\s+(page|screen)|white\s+screen|slow|laggy|layout|overlap\w*|widget|populat\w*|click\w*|button|tap|after\s+navigat\w*|on\s+refresh|localhost|undefined|is\s+not\s+a\s+function|not\s+rendering|not\s+showing|spinner)\b|https?:\/\//i

let _db

function init(db) {
    _db = db
}

function handle_debug_issue({ symptom, layer } = {}) {
    const NOISE = new Set([
        "the",
        "a",
        "an",
        "is",
        "are",
        "was",
        "not",
        "does",
        "do",
        "on",
        "in",
        "at",
        "to",
        "for",
        "of",
        "and",
        "or",
        "with",
        "my",
        "i",
        "its",
        "it",
        "this",
        "that",
        "when",
        "why",
        "how",
        "what",
        "where",
        "after",
        "before",
        "but",
        "can",
        "cant",
        "cannot",
        "will",
        "wont",
        "still",
        "always",
        "never",
        "app",
        "apps",
    ])
    const tokens = symptom
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((t) => t.length > 2 && !NOISE.has(t))

    function scoreRow(text) {
        const lower = text.toLowerCase()
        let score = 0
        for (const token of tokens) {
            if (lower.includes(token)) score++
        }
        return score
    }

    const allErrors = layer
        ? _db.prepare(`SELECT * FROM known_errors WHERE layer = ?`).all(layer)
        : _db.prepare(`SELECT * FROM known_errors`).all()

    const scored = allErrors
        .map((r) => ({ ...r, _score: scoreRow(r.symptom + " " + r.cause + " " + r.tags) }))
        .sort((a, b) => b._score - a._score)

    const matched = scored.filter((r) => r._score > 0).slice(0, 5)
    const fallback = matched.length === 0 ? scored.slice(0, 3) : []

    const matchedLayers = [...new Set(matched.map((r) => r.layer))]
    const knowledgeLayers = layer ? [layer] : matchedLayers.length ? matchedLayers : null

    // Entries from the same layers that share words with the symptom, best
    // first. Known errors are already above; upgrade notes only for upgrades.
    let knowledge = []
    if (knowledgeLayers && knowledgeLayers.length) {
        const placeholders = knowledgeLayers.map(() => "?").join(",")
        const skipUpgradeNotes = !isUpgradeQuestion(symptom)
        knowledge = _db
            .prepare(
                `
      SELECT title, content, layer, section, tags FROM framework_knowledge
      WHERE source = 'static' AND section != 'known_errors' AND layer IN (${placeholders})
      ORDER BY id
    `
            )
            .all(...knowledgeLayers)
            .filter((r) => !(skipUpgradeNotes && r.section === "version_migration"))
            .map((r) => ({ r, score: scoreRow(`${r.title} ${r.tags} ${r.content}`) }))
            .filter(({ score }) => score > 0)
            .sort((a, b) => b.score - a.score)
            .slice(0, 5)
            .map(({ r }) => ({ title: r.title, content: r.content, layer: r.layer }))
    }

    const result = { symptom, tokens_used: tokens, layer: layer || "auto" }

    if (matched.length > 0) {
        result.matched_errors = matched.map(({ _score, ...r }) => ({ ...r, match_score: _score }))
        result.relevant_knowledge = knowledge
    } else {
        result.matched_errors = []
        result.fallback_errors = fallback.map(({ ...r }) => r)
        result.relevant_knowledge = knowledge
        result.note = `No strong keyword matches for "${symptom}". Showing top known_errors entries as fallback. Try rephrasing with more specific terms (e.g. "android build sdkPath", "localhost blocked", "clearWebData cache").`
    }

    // on a weak match (nothing matched, or the best match shares a
    // single keyword) for a symptom that sounds like a runtime/browser problem, point
    // the agent at plan_browser_debug, which collects evidence from the running page.
    const weak = matched.length === 0 || matched[0]._score <= 1
    if (weak && RUNTIME_SYMPTOM.test(symptom)) {
        result.next_step = {
            tool: "plan_browser_debug",
            reason: "Weak match against known errors for a runtime symptom; collect browser evidence from the running page.",
            args_hint: { query: symptom },
        }
    }

    return result
}

module.exports = { init, handle_debug_issue }
