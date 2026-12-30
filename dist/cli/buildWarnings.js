"use strict"

const { ANSI } = require("./theme.js")
const {
    DROP_CONSOLE,
    DROP_DEBUGGER,
    LEGAL_COMMENTS,
    BANNER,
    FOOTER,
    MANUAL_CHUNKS,
    OPTIMIZE_DEPS,
} = require("./viteMigrationHints.js")

/**
 * Warnings worth showing from a bundle that otherwise succeeded.
 *
 * The vite configs already drop the advisories nobody can act on; anything
 * still here is a real signal (circular dependency, oversized chunk) that was
 * previously captured and discarded.
 */
// Rolldown (Vite 8) prints warnings as "[CODE] message". PLUGIN_TIMINGS is a
// report on how long plugins took, not a warning about the bundle.
const ROLLDOWN_WARNING = /^\[([A-Z][A-Z0-9_]*)\]\s/
const ROLLDOWN_CONFIG_WARNING =
    /^WARN\s+(`?(manualChunks|inlineDynamicImports|advancedChunks|legalComments)`? option is (?:ignored|deprecated)\b.*)$/
const ESBUILD_HEADLINE = "`esbuild` option was specified by "
const ESBUILD_OPTIONS =
    "Both esbuild and oxc options were set. oxc options will be used and esbuild options will be ignored. The following esbuild options were set: `"
// A new [vite] log may have a locale-dependent timestamp. Don't stop on
// [vite] text inside a quoted option value.
const CONTINUATION_BOUNDARY = /^(?:vite v|WARN\b|[^"'`]*\[vite\])/
const MAX_ESBUILD_LINES = 40
const ESBUILD_OPTION_HINTS = new Map([
    ["legalComments", `esbuild.legalComments is not applied. ${LEGAL_COMMENTS}`],
    ["banner", `esbuild.banner is deprecated. ${BANNER}`],
    ["footer", `esbuild.footer is deprecated. ${FOOTER}`],
])

const viteHeadline = (line) => /\[vite\] warning:\s*(.+)$/.exec(line)?.[1]

function readEsbuildOptions(lines, start, first) {
    let options = first.slice(ESBUILD_OPTIONS.length)
    const limit = Math.min(lines.length, start + MAX_ESBUILD_LINES)
    for (let i = start; i < limit; i++) {
        if (i > start) {
            const line = lines[i].replace(ANSI, "").trim()
            if (CONTINUATION_BOUNDARY.test(line)) break
            options += "\n" + line
        }
        if (options.endsWith("`")) return { options: options.slice(0, -1), lastLine: i }
    }
    return undefined
}

function findEsbuildOptions(lines, start) {
    // Vite can batch config warnings before logging one merged options body.
    const limit = Math.min(lines.length, start + MAX_ESBUILD_LINES)
    let merged = false
    for (let i = start; i < limit; i++) {
        const line = lines[i].replace(ANSI, "").trim()
        if (line.startsWith("vite v")) break
        if (line.startsWith(ESBUILD_OPTIONS)) {
            const body = readEsbuildOptions(lines, i, line)
            return (
                body && { firstLine: i, lastLine: body.lastLine, merged, hints: esbuildHints(body.options) }
            )
        }
        if (viteHeadline(line)?.startsWith(ESBUILD_HEADLINE)) merged = true
    }
    return undefined
}

function esbuildHints(options) {
    const hints = []
    // Vite prints inspected options. Skip quoted values (e.g. banner text) so
    // their contents aren't mistaken for option names.
    const properties =
        /[{,]\s*(?:drop:\s*\[([^\]]*)\]|(legalComments|banner|footer):)|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g
    for (const [, drop, key] of options.matchAll(properties)) {
        if (key) hints.push(ESBUILD_OPTION_HINTS.get(key))
        if (drop && /['"]console['"]/.test(drop)) {
            hints.push(
                `esbuild.drop is not applied on Vite 8, so console.* calls stay in the bundle. ${DROP_CONSOLE}`
            )
        }
        if (drop && /['"]debugger['"]/.test(drop)) {
            if (!/['"]console['"]/.test(drop)) hints.push("esbuild.drop is not applied on Vite 8.")
            hints.push(DROP_DEBUGGER)
        }
    }
    return hints
}

function* migrationWarnings(lines) {
    let esbuildGroup
    for (let i = 0; i < lines.length; i++) {
        // Skip the body only when we reach it, not the warnings before it.
        if (i === esbuildGroup?.firstLine) {
            i = esbuildGroup.lastLine
            esbuildGroup = undefined
            continue
        }

        const line = lines[i].replace(ANSI, "").trim()
        const headline = viteHeadline(line)
        if (headline?.startsWith(ESBUILD_HEADLINE)) {
            let message = headline
            if (!esbuildGroup) {
                esbuildGroup = findEsbuildOptions(lines, i + 1)
                if (esbuildGroup?.hints.length) {
                    const prefix = esbuildGroup.merged ? "Merged esbuild options: " : ""
                    message += ` — ${prefix}${esbuildGroup.hints.join(" ")}`
                }
            }
            yield message
            continue
        }
        if (headline?.startsWith("`optimizeDeps.esbuildOptions` option was specified by ")) {
            yield `${headline} — ${OPTIMIZE_DEPS}`
            continue
        }
        if (headline?.startsWith("Both `rollupOptions` and `rolldownOptions` were specified by ")) {
            yield headline
            continue
        }

        const rolldown = ROLLDOWN_CONFIG_WARNING.exec(line)
        if (!rolldown) continue
        const [, message, option] = rolldown
        yield option === "manualChunks" &&
        message.includes("is ignored because") &&
        message.includes("codeSplitting")
            ? `${message} — ${MANUAL_CHUNKS}`
            : message
    }
}

function bundleWarnings(output, label, { bundler = "rollup" } = {}) {
    if (!output) return []
    const seen = new Set()
    const found = []
    const lines = String(output).split("\n")
    for (const raw of lines) {
        const line = raw.replace(ANSI, "").trim()
        if (!line) continue
        const rolldownCode = bundler === "rolldown" ? ROLLDOWN_WARNING.exec(line)?.[1] : undefined
        if (rolldownCode === "PLUGIN_TIMINGS") continue
        if (!rolldownCode && !/^(warning|\(!\))/i.test(line) && !/^\[plugin/.test(line)) continue
        const message = line.replace(/^\(!\)\s*/, "").replace(/^warning:?\s*/i, "")
        if (!message || seen.has(message)) continue
        seen.add(message)
        found.push(`${label} ${message}`)
    }
    if (bundler === "rolldown") {
        for (const message of migrationWarnings(lines)) {
            if (seen.has(message)) continue
            seen.add(message)
            found.push(`${label} ${message}`)
        }
    }
    return found
}

module.exports = { bundleWarnings }
