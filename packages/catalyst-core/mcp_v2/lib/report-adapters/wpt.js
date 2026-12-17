"use strict"
const { isThirdParty } = require("./party")

/**
 * WebPageTest JSON → normalized report (kind: "lab").
 *
 * Built against a real export (3 runs, one step each):
 *   data.medians = { TTFB, FCP, LCP, CLS, TBT, SI, ... }  each value is the index of the
 *                  median run in data.runs (not a view object)
 *   data.runs[i].firstView.steps[0] = { TTFB, firstContentfulPaint, LargestContentfulPaint,
 *                  CumulativeLayoutShift, TotalBlockingTime, SpeedIndex, bytesIn,
 *                  requests: [{ url, req_type, b_in, ... }] }
 *   data.testUrl (the tested page), data.screenWidth, data.CrUX (field data; not read here)
 *
 * The classic jsonResult.php shape (data.median.firstView.*) is not verified against a
 * real export, so it is refused with a clear message instead of guessed. Any field that
 * isn't found is null with a note.
 */

function numberOrNull(v) {
    const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v
    return typeof n === "number" && Number.isFinite(n) ? n : null
}

/** the first step of the first view of the run that `data.medians[key]` points at. */
function medianStep(data, key, notes) {
    const idx = data.medians ? data.medians[key] : undefined
    const run = idx != null && data.runs ? data.runs[idx] : undefined
    const step = run && run.firstView && Array.isArray(run.firstView.steps) ? run.firstView.steps[0] : null
    if (!step) notes.push(`median run for ${key} not found: its metric is null.`)
    return step
}

function round3(n) {
    return n == null ? null : Math.round(n * 1000) / 1000
}

function fromWpt(json, opts = {}) {
    const data = json && json.data
    if (!data || !data.runs) {
        if (data && (data.median || data.average)) {
            return {
                error: "This WebPageTest export is the classic jsonResult.php shape (data.median / data.average), which is not supported. Re-export the test in the current format (it has data.medians and data.runs), or use a Lighthouse / PageSpeed Insights report.",
            }
        }
        return { error: "WebPageTest export has no runs (data.runs)." }
    }
    if (!data.medians) {
        return { error: "WebPageTest export has no data.medians, so the median run can't be chosen." }
    }

    const notes = []
    const pick = (key, field) => {
        const step = medianStep(data, key, notes)
        return step ? numberOrNull(step[field]) : null
    }

    // transfer size, requests and JS weight come from the TTFB-median run (any one run would do).
    const base = medianStep(data, "LCP", notes) || medianStep(data, "TTFB", notes)
    const requests = base && Array.isArray(base.requests) ? base.requests : null
    const bytesIn = base ? numberOrNull(base.bytesIn) : null
    const size = (r) => numberOrNull(r.b_in) || 0
    if (!requests) notes.push("requests list missing: js_kb, requests and largest_assets are null.")

    const width = numberOrNull(data.screenWidth)
    // data.testUrl is the page that was tested (verified against a real export).
    const url = data.testUrl || (base && (base.URL || base.final_url || base.url)) || null
    const si = pick("SI", "SpeedIndex")

    return {
        source: opts.source || "wpt",
        kind: "lab",
        build: opts.build || "unknown",
        url: typeof url === "string" ? url : null,
        // screenWidth is the only device hint in this export.
        profile: width == null ? null : width <= 800 ? "mobile" : "desktop",
        runs: Array.isArray(data.runs) ? data.runs.length : Object.keys(data.runs).length,
        metrics: {
            ttfb: pick("TTFB", "TTFB"),
            fcp: pick("FCP", "firstContentfulPaint"),
            lcp: pick("LCP", "LargestContentfulPaint"),
            // WebPageTest has no 4-part LCP breakdown here, so only the catch-all LCP recipe can fire.
            lcp_phases: { ttfb: null, load_delay: null, load_time: null, render_delay: null },
            cls: round3(pick("CLS", "CumulativeLayoutShift")),
            tbt: pick("TBT", "TotalBlockingTime"),
            // lab runs have no INP; field INP is under data.CrUX.
            inp: null,
            js_kb: requests ? Math.round(requests.filter((r) => r.req_type === "Script").reduce((s, r) => s + size(r), 0) / 1024) : null,
            third_party_js_kb: requests
                ? Math.round(requests.filter((r) => r.req_type === "Script" && isThirdParty(r.url, url)).reduce((s, r) => s + size(r), 0) / 1024)
                : null,
            transfer_kb: bytesIn == null ? null : Math.round(bytesIn / 1024),
            requests: requests ? requests.length : null,
            ...(si == null ? {} : { speed_index: si }),
        },
        largest_assets: requests
            ? [...requests]
                  .sort((a, b) => size(b) - size(a))
                  .slice(0, 5)
                  .map((r) => ({ url: r.url, type: String(r.req_type || "").toLowerCase(), kb: Math.round(size(r) / 1024), third_party: isThirdParty(r.url, url) }))
            : [],
        notes: [
            ...notes,
            ...(url ? [] : ["No page URL in this export; pass `url` or `route`."]),
            ...(width == null ? ["No screenWidth in this export: profile is null."] : []),
        ],
    }
}

module.exports = { fromWpt }
