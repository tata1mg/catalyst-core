"use strict"

/**
 * RFC(devtools-mcp): detect a report's format from its shape and turn it into
 * normalized reports. Entry point for performance_check's analyze stage.
 *
 * New file.
 */

const fs = require("fs")
const path = require("path")
const { fromLighthouse } = require("./lighthouse")
const { fromPsi } = require("./psi")
const { fromWpt } = require("./wpt")

// RFC(devtools-mcp): report files are read-only, JSON only, size-capped.
const MAX_REPORT_BYTES = 20 * 1024 * 1024

function detectFormat(json) {
    if (!json || typeof json !== "object") return "unknown"
    if (json.lighthouseVersion && json.audits) return "lighthouse"
    if (json.lighthouseResult || json.loadingExperience) return "psi"
    if (json.data && (json.data.median || json.data.runs)) return "wpt"
    if (json.metrics && typeof json.metrics === "object") return "normalized"
    return "unknown"
}

/**
 * Returns { reports: NormalizedReport[], format } or { error }.
 */
function toNormalized(json, opts = {}) {
    const format = detectFormat(json)
    switch (format) {
        case "lighthouse":
            return { format, reports: [fromLighthouse(json, opts)] }
        case "psi": {
            const reports = fromPsi(json, opts)
            return reports.length ? { format, reports } : { error: "PageSpeed Insights response has no lab or field data." }
        }
        case "wpt": {
            const res = fromWpt(json, opts)
            return res.error ? { format, error: res.error } : { format, reports: [res] }
        }
        case "normalized":
            return { format, reports: [json] }
        default:
            return {
                format,
                error: "Unrecognised report format. Supported: Lighthouse JSON, PageSpeed Insights API JSON, or a normalized report.",
            }
    }
}

/**
 * RFC(devtools-mcp): read a report file. Relative paths resolve against the project
 * root. Read-only; rejects non-.json files and files over 20 MB.
 */
function readReportFile(reportPath, root, opts = {}) {
    const abs = path.isAbsolute(reportPath) ? reportPath : path.resolve(root || process.cwd(), reportPath)
    if (path.extname(abs).toLowerCase() !== ".json") return { error: `Only .json report files are supported: ${reportPath}` }
    let stat
    try {
        stat = fs.statSync(abs)
    } catch {
        return { error: `Report file not found: ${reportPath}` }
    }
    if (stat.size > MAX_REPORT_BYTES) return { error: `Report file is larger than 20 MB: ${reportPath}` }
    let json
    try {
        json = JSON.parse(fs.readFileSync(abs, "utf8"))
    } catch (e) {
        return { error: `Report file is not valid JSON: ${e.message}` }
    }
    return toNormalized(json, opts)
}

module.exports = { detectFormat, toNormalized, readReportFile, MAX_REPORT_BYTES }
