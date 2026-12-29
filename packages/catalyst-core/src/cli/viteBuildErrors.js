"use strict"

const { ANSI } = require("./theme.js")

const VITE_MARKER = /^error during build:$/i
const ROLLDOWN_SUMMARY = /^Build failed with \d+ errors?:$/i
const ROLLDOWN_TAG = /^\[(?<tag>[A-Z][A-Z0-9_]*|builtin:[^\]]+|plugin [^\]]+)\]\s+(?<message>.+)$/
const ROLLDOWN_FRAME = /^╭─\[\s*(?<file>.+?):(?<line>\d+):(?<column>\d+)\s*\]$/
const FRAME_ROW = /^\s*(\d+)\s+│ (.*)$/
const ROLLUP_ROW = /^\s*(\d+): (.*)$/
const STACK_FRAME = /^\s+at\s/
const MAX_DETAIL_LINES = 12

const ESBUILD_ERROR = /^(?<file>.+?):(?<line>\d+):(?<column>\d+):\s*ERROR:\s*(?<message>.+)$/
const ROLLUP_LOCATION = /^(?<file>.+?) \((?<line>\d+):(?<column>\d+)\):\s*(?<message>.+)$/
const FILE_LOCATION = /^file:\s*(?<file>.+?)(?::(?<line>\d+):(?<column>\d+))?$/
const UNRESOLVED =
    /^(?:\[vite\]:\s*(?:Rollup|Rolldown)\s+)?(?:Failed to resolve import|Could not resolve)\s+(["'])(.+?)\1(?: (?:from|in) (?:(["'])(.+?)\3|(.+)))?\.?$/i
const MISSING_EXPORT = /^(["'])(.+?)\1 is not exported by (["'])(.+?)\3(?:, imported by (["'])(.+?)\5)?\.?$/
const LOAD_FALLBACK = /\[(?:plugin:)?vite:load-fallback\]\s*(Could not load .+?) \(imported by ([^)]+)\)/i
const SASS_LOCATION = /^\s*(?<file>.+?)\s+(?<line>\d+):(?<column>\d+)\s+(?:root stylesheet|@[\w-]+)\s*$/

/**
 * @typedef {object} BundleCause
 * @property {"unresolved-import"|"missing-export"|"syntax"|"plugin"|"unknown"} kind
 * @property {string} message
 * @property {string} [details]
 * @property {string} [file]
 * @property {number} [line] 1-based
 * @property {number} [column] 1-based
 * @property {string} [specifier] Unresolved module specifier
 * @property {string} [binding] Missing export name (not the local alias)
 * @property {string} [exporter] Module named by a missing-export error
 * @property {string} [sourceLine] Text quoted by a frame for location verification or recovery
 */

/** Vite prints its failure after the last marker. Ignore warnings before it. */
function extractViteErrors(output, bundler, maxErrors) {
    const lines = String(output)
        .replace(ANSI, "")
        .split("\n")
        .map((line) => line.trimEnd())
    const start = lines.findLastIndex((line) => VITE_MARKER.test(line.trim()))
    const report = start !== -1
    const rolldown = report && bundler === "rolldown"
    const entries = !report
        ? lines.map((line) => [line])
        : rolldown
          ? rolldownEntries(lines.slice(start + 1))
          : [lines.slice(start + 1)]

    // Settle only after seeing the frame. Identical messages in different
    // files stay separate, but repeated entries for the same cause do not.
    const found = new Map()
    for (const entry of entries) {
        const stack = entry.findIndex((line) => STACK_FRAME.test(line))
        const body = (stack === -1 ? entry : entry.slice(0, stack)).filter(
            (line) => !ROLLDOWN_SUMMARY.test(line.trim())
        )
        const esbuild = body.flatMap((line) => {
            const error = ESBUILD_ERROR.exec(line.trim())?.groups
            return error ? [{ kind: "syntax", message: error.message, ...location(error, 1) }] : []
        })
        const errors = esbuild.length ? esbuild : [parseEntry(body, { report, rolldown })]
        for (const error of errors) {
            if (!error) continue
            const key = JSON.stringify([
                error.kind,
                error.file,
                error.line,
                error.column,
                error.message,
                error.sourceLine,
            ])
            if (!found.has(key)) found.set(key, error)
            if (found.size === maxErrors) return [...found.values()]
        }
    }
    return [...found.values()]
}

// Rolldown 1.x emits one report with one or more tagged entries. A Vite
// resolver error may be untagged (`Error: [vite]: ...`). The JSX-in-JS
// transform wraps a tagged PARSE_ERROR in a plugin header and summary.
function rolldownEntries(lines) {
    const entries = []
    let entry = []
    for (const line of lines) {
        const text = line.trim()
        if (ROLLDOWN_SUMMARY.test(text) || (!text && !entry.length)) continue
        const tag = ROLLDOWN_TAG.exec(text)?.groups.tag
        const resolver = UNRESOLVED.test(text.replace(/^Error: /, ""))
        if (entry.length && (tag || (resolver && !entry.at(-1).trim()))) {
            const transformWrapper =
                tag === "PARSE_ERROR" &&
                /^\[plugin /.test(entry[0].trim()) &&
                entry
                    .slice(1)
                    .filter((part) => part.trim())
                    .every((part) => /^Error: Transform failed with \d+ errors?:$/.test(part.trim()))
            if (!transformWrapper) entries.push(entry)
            entry = []
        }
        entry.push(line)
    }
    if (entry.length) entries.push(entry)
    return entries
}

function location(groups, columnOffset = 0) {
    if (!groups) return {}
    return {
        file: groups.file,
        line: groups.line == null ? undefined : Number(groups.line),
        column: groups.column == null ? undefined : Number(groups.column) + columnOffset,
    }
}

/** @returns {BundleCause | undefined} */
function parseEntry(lines, { report, rolldown }) {
    const start = lines.findIndex((line) => line.trim())
    if (start === -1) return
    const headline = lines[start].trim()
    const rest = lines.slice(start + 1)
    const tag = rolldown ? ROLLDOWN_TAG.exec(headline)?.groups : null
    const rollupLoc = ROLLUP_LOCATION.exec(headline)?.groups
    const message = tag?.message || rollupLoc?.message || headline
    const fileLine = rest.map((line) => FILE_LOCATION.exec(line.trim())?.groups).find(Boolean)
    const frame = tag && rest.map((line) => ROLLDOWN_FRAME.exec(line.trim())?.groups).find(Boolean)
    const sourceLine = frame
        ? quotedRow(rest, FRAME_ROW, frame.line)
        : quotedRow(rest, ROLLUP_ROW, rollupLoc?.line)
    const resolverHeadline = message.replace(/^Error: /, "")
    const unresolved = UNRESOLVED.exec(resolverHeadline)
    if (unresolved || tag?.tag === "UNRESOLVED_IMPORT") {
        return {
            kind: "unresolved-import",
            message: resolverHeadline,
            file: frame?.file || fileLine?.file || unresolved?.[4] || unresolved?.[5],
            specifier: unresolved?.[2],
            sourceLine: sourceLine || undefined,
        }
    }
    if (
        /^Failed to resolve entry (?:for package|module)\b|^Could not resolve entry module\b/i.test(
            resolverHeadline
        )
    ) {
        return { kind: "unresolved-import", message: resolverHeadline, file: fileLine?.file }
    }
    const load = LOAD_FALLBACK.exec(headline)
    if (load) return { kind: "unresolved-import", message: load[1], file: load[2].trim() }

    const missing = MISSING_EXPORT.exec(message)
    if (missing || tag?.tag === "MISSING_EXPORT") {
        return {
            kind: "missing-export",
            message: missing
                ? `${missing[1]}${missing[2]}${missing[1]} is not exported by ${missing[3]}${missing[4]}${missing[3]}`
                : message,
            file: frame?.file || fileLine?.file || rollupLoc?.file || missing?.[6],
            binding: missing?.[2],
            exporter: missing?.[4],
            sourceLine: sourceLine || undefined,
        }
    }
    if (tag?.tag === "PARSE_ERROR" || tag?.tag === "builtin:vite-transform") {
        return { kind: "syntax", message, ...location(frame), sourceLine: sourceLine || undefined }
    }
    if (rollupLoc && /^(?:Unexpected token|Expected |\w+ expected\b)/i.test(message)) {
        return { kind: "syntax", message, ...location(fileLine || rollupLoc, 1), sourceLine }
    }

    if (tag?.tag.startsWith("plugin ")) {
        const inner = rest.findIndex((line) => /^Error:\s/.test(line.trim()))
        if (inner === -1) {
            return {
                kind: "plugin",
                message: headline,
                file: frame?.file,
                details: detailsFor(rest, message),
            }
        }
        return pluginFailure(
            tag.tag.slice("plugin ".length),
            frame?.file || message,
            rest[inner].trim().replace(/^Error:\s+/, ""),
            rest.slice(inner + 1)
        )
    }
    const plugin = /^\[(?:plugin:)?(?<name>[a-z][^\]]*)\]\s+(?<inner>.+)$/i.exec(headline)?.groups
    if (plugin && !rolldown && (fileLine || headline.startsWith("[plugin:"))) {
        return pluginFailure(plugin.name, fileLine?.file, plugin.inner, rest)
    }

    if (report)
        return {
            kind: "unknown",
            message: headline,
            file: frame?.file || fileLine?.file,
            details: detailsFor(rest, headline),
        }
}

function quotedRow(lines, pattern, lineNo) {
    if (lineNo == null) return
    return lines.map((line) => pattern.exec(line)).find((row) => row?.[1] === lineNo)?.[2]
}

function pluginFailure(plugin, file, message, rest) {
    const details = detailsFor(rest, message)
    const lines = details?.split("\n") || []
    const sass =
        message.startsWith("[sass]") && lines.map((line) => SASS_LOCATION.exec(line)?.groups).find(Boolean)
    return {
        kind: "plugin",
        message: `[${plugin}] ${message}`,
        file,
        ...location(sass),
        sourceLine: quotedRow(lines, FRAME_ROW, sass?.line),
        details,
    }
}

function detailsFor(lines, message) {
    // Sass repeats its diagnosis with different prefixes. Keep the first
    // copy and its frame, not every repetition or the redundant file row.
    const core = (text) =>
        text
            .trim()
            .replace(/^Error:\s*/, "")
            .replace(/^(?:\[[^\]]*\]:?\s*)+/, "")
    const headline = core(message)
    const details = []
    for (const line of lines) {
        if (headline && core(line) === headline) break
        if (FILE_LOCATION.test(line.trim()) || (!details.length && !line.trim())) continue
        details.push(line)
        if (details.length === MAX_DETAIL_LINES) break
    }
    return details.join("\n").trimEnd() || undefined
}

module.exports = { extractViteErrors }
