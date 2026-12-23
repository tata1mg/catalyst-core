"use strict"
const { isThirdParty } = require("./party")

/**
 * Lighthouse JSON (LHR) → normalized report.
 *
 * Reads `audits[...]`. Any field that isn't found is null (with a note), never a
 * guessed value — audit ids change between Lighthouse versions.
 */

const AUDITS = {
    // server-response-time excludes redirects and connection setup, so it is only a fallback.
    server_response: "server-response-time",
    fcp: "first-contentful-paint",
    lcp: "largest-contentful-paint",
    cls: "cumulative-layout-shift",
    tbt: "total-blocking-time",
    transfer_bytes: "total-byte-weight",
    network: "network-requests",
    lcp_element: "largest-contentful-paint-element",
    // Lighthouse 13+ moved the LCP phases here.
    lcp_breakdown: "lcp-breakdown-insight",
}

// phase labels used by Lighthouse's LCP breakdown table.
const PHASE_KEYS = {
    ttfb: "ttfb",
    "time to first byte": "ttfb",
    "load delay": "load_delay",
    "resource load delay": "load_delay",
    "load time": "load_time",
    "resource load duration": "load_time",
    "render delay": "render_delay",
    "element render delay": "render_delay",
    // Lighthouse 13+ `subpart` ids (lcp-breakdown-insight).
    timetofirstbyte: "ttfb",
    resourceloaddelay: "load_delay",
    resourceloadduration: "load_time",
    elementrenderdelay: "render_delay",
}

function num(audit) {
    return audit && typeof audit.numericValue === "number" ? Math.round(audit.numericValue * 1000) / 1000 : null
}

function lcpPhases(audits, notes) {
    const out = { ttfb: null, load_delay: null, load_time: null, render_delay: null }
    // older reports use largest-contentful-paint-element (phase/timing);
    // Lighthouse 13+ uses lcp-breakdown-insight (subpart/duration).
    for (const id of [AUDITS.lcp_element, AUDITS.lcp_breakdown]) {
        const audit = audits[id]
        const tables = (audit && audit.details && audit.details.items) || []
        for (const t of tables) {
            for (const row of Array.isArray(t?.items) ? t.items : [t]) {
                if (!row) continue
                const key = PHASE_KEYS[String(row.subpart || row.phase || row.label || "").toLowerCase()]
                const ms = typeof row.timing === "number" ? row.timing : row.duration
                if (key && typeof ms === "number" && out[key] == null) out[key] = Math.round(ms)
            }
        }
    }
    if (Object.values(out).every((v) => v == null)) notes.push("LCP phases not present in this Lighthouse report.")
    return out
}

/**
 * @param {object} lhr      Lighthouse result JSON
 * @param {object} opts     { source = "lighthouse", build }
 */
function fromLighthouse(lhr, opts = {}) {
    const audits = lhr.audits || {}
    const notes = []

    const items = (audits[AUDITS.network] && audits[AUDITS.network].details && audits[AUDITS.network].details.items) || null
    let jsKb = null
    let thirdPartyJsKb = null
    let requests = null
    let largest = []
    if (items) {
        requests = items.length
        jsKb = Math.round(
            items.filter((i) => i.resourceType === "Script").reduce((s, i) => s + (i.transferSize || 0), 0) / 1024
        )
        const pageUrl = lhr.finalDisplayedUrl || lhr.finalUrl || lhr.requestedUrl || null
        thirdPartyJsKb = Math.round(
            items
                .filter((i) => i.resourceType === "Script" && isThirdParty(i.url, pageUrl))
                .reduce((s, i) => s + (i.transferSize || 0), 0) / 1024
        )
        largest = [...items]
            .sort((a, b) => (b.transferSize || 0) - (a.transferSize || 0))
            .slice(0, 5)
            .map((i) => ({
                url: i.url,
                type: String(i.resourceType || "").toLowerCase(),
                kb: Math.round((i.transferSize || 0) / 1024),
                third_party: isThirdParty(i.url, pageUrl),
            }))
    } else {
        notes.push("network-requests audit missing: js_kb, requests and largest_assets are null.")
    }

    const bytes = num(audits[AUDITS.transfer_bytes])
    const url = lhr.finalDisplayedUrl || lhr.finalUrl || lhr.requestedUrl || null
    const formFactor = lhr.configSettings && lhr.configSettings.formFactor

    // TTFB: the LCP breakdown's first phase runs from navigation start (redirects and
    // connection setup included). server-response-time starts after those, so it can
    // under-report a slow page (200 ms vs 2200 ms); use it only when no breakdown exists.
    const phases = lcpPhases(audits, notes)
    let ttfb = phases.ttfb
    if (ttfb == null) {
        ttfb = num(audits[AUDITS.server_response])
        if (ttfb != null) notes.push("ttfb comes from server-response-time, which excludes redirects and connection setup; it can under-report.")
    }

    for (const [k, id] of Object.entries(AUDITS)) {
        if (["network", "lcp_element", "transfer_bytes", "server_response"].includes(k)) continue
        if (!audits[id]) notes.push(`audit '${id}' missing: ${k} is null.`)
    }

    // build is NOT inferred from a localhost URL — `npm run serve`
    // is a production build on localhost too. It comes from opts.build, else unknown.
    let build = opts.build || "unknown"
    if (!opts.build && url && /\/\/(localhost|127\.0\.0\.1)/.test(url)) {
        notes.push("localhost URL: if this was measured on `catalyst start` (dev), pass build: 'dev'.")
    }

    return {
        source: opts.source || "lighthouse",
        kind: "lab",
        build,
        url,
        profile: formFactor === "desktop" ? "desktop" : formFactor === "mobile" ? "mobile" : null,
        runs: 1,
        metrics: {
            ttfb,
            fcp: num(audits[AUDITS.fcp]),
            lcp: num(audits[AUDITS.lcp]),
            lcp_phases: phases,
            cls: num(audits[AUDITS.cls]),
            tbt: num(audits[AUDITS.tbt]),
            inp: null,
            js_kb: jsKb,
            third_party_js_kb: thirdPartyJsKb,
            transfer_kb: bytes == null ? null : Math.round(bytes / 1024),
            requests,
        },
        largest_assets: largest,
        lighthouse_version: lhr.lighthouseVersion || null,
        notes,
    }
}

module.exports = { fromLighthouse }
