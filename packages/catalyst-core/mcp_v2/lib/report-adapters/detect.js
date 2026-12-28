"use strict"

/**
 * Detect a report's format from its shape and turn it into
 * normalized reports. Entry point for performance_check's analyze stage.
 */

const fs = require("fs")
const path = require("path")
const { fromLighthouse } = require("./lighthouse")
const { fromPsi } = require("./psi")
const { fromWpt } = require("./wpt")

// report files are read-only, JSON only, size-capped.
const MAX_REPORT_BYTES = 20 * 1024 * 1024

function detectFormat(json) {
    if (!json || typeof json !== "object") return "unknown"
    if (json.lighthouseVersion && json.audits) return "lighthouse"
    if (json.lighthouseResult || json.loadingExperience) return "psi"
    if (json.data && (json.data.medians || json.data.median || json.data.runs || json.data.average)) return "wpt"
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
                error: "Unrecognised report format. Supported: Lighthouse JSON, PageSpeed Insights API JSON, WebPageTest JSON (current export with data.medians and data.runs), or a normalized report.",
            }
    }
}

/** is `child` the same path as `parent` or inside it? */
function isInside(parent, child) {
    const rel = path.relative(parent, child)
    return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel))
}

/**
 * read a report file. Relative paths resolve against the project
 * root. Read-only; rejects non-.json files, files over 20 MB, and any file outside
 * the project root (the caller is an LLM agent, so a prompt-injected path such as
 * ../../.aws/credentials.json must not be readable). Symlinks are resolved first.
 */
function readReportFile(reportPath, root, opts = {}) {
    const base = root || process.cwd()
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - the isInside() check below rejects any report outside the project root, symlinks resolved, before it is opened.
    const abs = path.isAbsolute(reportPath) ? reportPath : path.resolve(base, reportPath)
    if (path.extname(abs).toLowerCase() !== ".json") return { error: `Only .json report files are supported: ${reportPath}` }
    let real
    let realBase
    try {
        real = fs.realpathSync(abs)
        realBase = fs.realpathSync(base)
    } catch {
        return { error: `Report file not found: ${reportPath}` }
    }
    if (!isInside(realBase, real)) {
        return { error: `Report file must be inside the project root. Copy it into the project and pass that path: ${reportPath}` }
    }
    // Open once and check the same descriptor we read, so the file cannot change between the check and the read.
    let json
    let fd
    try {
        fd = fs.openSync(real, "r")
    } catch {
        return { error: `Report file not found: ${reportPath}` }
    }
    try {
        const stat = fs.fstatSync(fd)
        if (!stat.isFile()) return { error: `Not a file: ${reportPath}` }
        if (stat.size > MAX_REPORT_BYTES) return { error: `Report file is larger than 20 MB: ${reportPath}` }
        json = JSON.parse(fs.readFileSync(fd, "utf8"))
    } catch (e) {
        return { error: `Report file is not valid JSON: ${e.message}` }
    } finally {
        fs.closeSync(fd)
    }
    return toNormalized(json, opts)
}

module.exports = { detectFormat, toNormalized, readReportFile, MAX_REPORT_BYTES }
