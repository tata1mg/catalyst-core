"use strict"

/**
 * RFC(devtools-mcp): recipe engine for performance_check's analyze stage.
 *
 *   normalized report + facts ─▶ match runtime-recipes.json ─▶ rank ─▶ findings
 *
 * Conditions are plain data (no scripts):
 *   { all: [...] } | { any: [...] }
 *   { metric: "lcp" | "lcp_phases.load_delay", gt | gte | lt | lte: n }
 *   { build: "dev" } | { not_build: "dev" } | { kind: "field" }
 *   { fact: "route_uses_split", eq | ne: value }
 *
 * New file.
 */

const SEVERITY_ORDER = { poor: 3, "needs-improvement": 2, low: 1, info: 0 }
const CORE_METRICS = ["ttfb", "fcp", "lcp", "cls", "tbt", "js_kb", "transfer_kb", "requests"]

function getPath(obj, dotted) {
    return String(dotted)
        .split(".")
        .reduce((o, k) => (o == null ? undefined : o[k]), obj)
}

function evalCondition(cond, report, facts) {
    if (!cond || typeof cond !== "object") return false
    if (Array.isArray(cond.all)) return cond.all.every((c) => evalCondition(c, report, facts))
    if (Array.isArray(cond.any)) return cond.any.some((c) => evalCondition(c, report, facts))
    if (cond.metric) {
        const v = getPath(report.metrics || {}, cond.metric)
        if (typeof v !== "number") return false
        if ("gt" in cond && !(v > cond.gt)) return false
        if ("gte" in cond && !(v >= cond.gte)) return false
        if ("lt" in cond && !(v < cond.lt)) return false
        if ("lte" in cond && !(v <= cond.lte)) return false
        return true
    }
    if ("build" in cond) return report.build === cond.build
    if ("not_build" in cond) return report.build !== cond.not_build
    if ("kind" in cond) return report.kind === cond.kind
    if (cond.fact) {
        const v = facts ? facts[cond.fact] : undefined
        if ("eq" in cond) return v === cond.eq
        if ("ne" in cond) return v !== cond.ne
        return Boolean(v)
    }
    return false
}

/** RFC(devtools-mcp): good / needs-improvement / poor against benchmark-protocol.json. */
function rate(metric, value, thresholds) {
    const t = thresholds && thresholds[metric]
    if (!t || typeof value !== "number") return null
    if (value <= t.good) return "good"
    if (value <= t.poor) return "needs-improvement"
    return "poor"
}

function runRecipes(report, recipes, thresholds, facts = {}, generation = "current") {
    const findings = []
    for (const r of recipes) {
        if (!evalCondition(r.when, report, facts)) continue
        const value = r.metric ? getPath(report.metrics || {}, r.metric) : null
        const t = r.metric ? thresholds[r.metric] : null
        let severity = r.severity || rate(r.metric, value, thresholds) || "needs-improvement"
        let note
        // RFC(devtools-mcp): dev-build guard — timing/size findings on a dev build are
        // downgraded to "re-measure on a production build".
        if (report.build === "dev" && r.id !== "dev-build-numbers") {
            severity = "low"
            note = "Measured on a dev build: re-measure on a production build before acting on this."
        }
        findings.push({
            recipe: r.id,
            severity,
            metric: r.metric || null,
            value,
            threshold: t ? { good: t.good, poor: t.poor, unit: t.unit } : null,
            over_by: t && typeof value === "number" ? Math.round((value / t.good) * 100) / 100 : null,
            likely_cause: r.likely_cause,
            evidence_needed: r.evidence_needed || null,
            catalyst_fix: (r.catalyst_fix && (r.catalyst_fix[generation] || r.catalyst_fix.current)) || [],
            verify: r.verify,
            note,
        })
    }
    return rank(findings)
}

/** RFC(devtools-mcp): poor before needs-improvement; then by how far past the threshold. */
function rank(findings) {
    return [...findings].sort(
        (a, b) =>
            (SEVERITY_ORDER[b.severity] || 0) - (SEVERITY_ORDER[a.severity] || 0) || (b.over_by || 0) - (a.over_by || 0)
    )
}

function missingMetrics(report) {
    const m = report.metrics || {}
    const missing = CORE_METRICS.filter((k) => m[k] == null)
    if (report.kind !== "field" && (!m.lcp_phases || Object.values(m.lcp_phases).every((v) => v == null))) {
        missing.push("lcp_phases")
    }
    return missing
}

/** RFC(devtools-mcp): before/after delta. Lower is better for every metric. */
function delta(before, after, thresholds) {
    const out = {}
    for (const k of [...CORE_METRICS, "inp"]) {
        const b = before && before.metrics ? before.metrics[k] : null
        const a = after && after.metrics ? after.metrics[k] : null
        if (typeof b !== "number" || typeof a !== "number") continue
        const change = Math.round((a - b) * 1000) / 1000
        out[k] = {
            before: b,
            after: a,
            change,
            direction: change < 0 ? "improved" : change > 0 ? "regressed" : "unchanged",
            rating_after: rate(k, a, thresholds),
        }
    }
    return out
}

module.exports = { SEVERITY_ORDER, CORE_METRICS, getPath, evalCondition, rate, runRecipes, rank, missingMetrics, delta }
