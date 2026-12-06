"use strict"

/**
 * RFC(devtools-mcp): PageSpeed Insights API response → up to TWO normalized reports:
 *   - lab:   lighthouseResult, through the Lighthouse adapter
 *   - field: loadingExperience.metrics (75th percentile of real users, CrUX)
 *
 * New file.
 */

const { fromLighthouse } = require("./lighthouse")

// RFC(devtools-mcp): CrUX metric keys in loadingExperience.metrics.
const FIELD_KEYS = {
    lcp: "LARGEST_CONTENTFUL_PAINT_MS",
    fcp: "FIRST_CONTENTFUL_PAINT_MS",
    cls: "CUMULATIVE_LAYOUT_SHIFT_SCORE",
    inp: "INTERACTION_TO_NEXT_PAINT",
    ttfb: "EXPERIMENTAL_TIME_TO_FIRST_BYTE",
}

function p75(metrics, key) {
    const m = metrics && metrics[key]
    return m && typeof m.percentile === "number" ? m.percentile : null
}

function fromPsi(json, opts = {}) {
    const reports = []

    if (json.lighthouseResult) {
        reports.push(fromLighthouse(json.lighthouseResult, { ...opts, source: "psi" }))
    }

    const le = json.loadingExperience
    if (le && le.metrics && Object.keys(le.metrics).length) {
        const m = le.metrics
        const cls = p75(m, FIELD_KEYS.cls)
        reports.push({
            source: "psi",
            kind: "field",
            // RFC(devtools-mcp): field data is real users on the deployed site.
            build: "prod",
            url: le.id || (json.lighthouseResult && json.lighthouseResult.finalDisplayedUrl) || null,
            profile: null,
            runs: null,
            metrics: {
                ttfb: p75(m, FIELD_KEYS.ttfb),
                fcp: p75(m, FIELD_KEYS.fcp),
                lcp: p75(m, FIELD_KEYS.lcp),
                lcp_phases: null,
                // CrUX reports CLS × 100 as an integer percentile.
                cls: cls == null ? null : cls / 100,
                tbt: null,
                inp: p75(m, FIELD_KEYS.inp),
                js_kb: null,
                transfer_kb: null,
                requests: null,
            },
            largest_assets: [],
            notes: le.origin_fallback ? ["Field data is for the whole origin, not this URL."] : [],
        })
    }

    return reports
}

module.exports = { fromPsi, FIELD_KEYS }
