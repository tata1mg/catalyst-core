"use strict"

const { ANSI } = require("./theme.js")

/**
 * Pull the real errors out of a native build's output.
 *
 * A failed gradle or xcodebuild run ends with "Command failed with exit code 1",
 * which tells you nothing -- the Kotlin or Swift error that actually caused it
 * is somewhere in the middle of hundreds of lines. Without this you have to
 * open Android Studio or Xcode to find out what broke.
 *
 * Deliberately pattern-matching rather than parsing: both tools change their
 * output between releases, and a parser that breaks silently is worse than a
 * matcher that occasionally misses a line. Everything is still on screen and in
 * the tail we print, so a miss costs nothing.
 */

// e/ and error: are Kotlin; the file:line:col form covers javac, swiftc and
// clang. `> Task :app:x FAILED` and `FAILURE:` are gradle's own markers.
const ERROR_PATTERNS = [
    // Kotlin: e: file:///path/Foo.kt:12:5 Unresolved reference: bar
    /^e:\s+(?:file:\/\/)?(?<file>[^\s:]+):(?<line>\d+):(?<column>\d+)\s+(?<message>.+)$/,
    // Swift / clang / javac: /path/Foo.swift:12:5: error: cannot find 'bar'
    /^(?<file>[^\s:][^:]*):(?<line>\d+):(?<column>\d+):\s*(?:fatal\s+)?error:\s*(?<message>.+)$/i,
    // javac without a column
    /^(?<file>[^\s:][^:]*):(?<line>\d+):\s*error:\s*(?<message>.+)$/i,
    // Gradle/AGP: "> Task :app:compileDebugKotlin FAILED" then a bare message
    /^\s*(?:>\s*)?(?:error|FAILURE):\s*(?<message>.+)$/i,
    // Xcode linker and codesign failures carry no file
    /^(?<message>(?:ld|clang|codesign|xcodebuild): error:.+)$/i,
]

// Lines that look like errors but are summary noise, not the cause.
const NOISE = [
    /^FAILURE: Build failed with an exception/i,
    /^\*\s*(What went wrong|Try|Exception is|Get more help)/i,
    /^Execution failed for task/i,
    /error: Compilation failed; see the compiler error output/i,
    /^\s*>\s*Compilation error\. See log for more details/i,
    /^The following build commands failed:/i,
    /^\(\d+ failures?\)$/i,
]

// Vite/rollup errors. Kept separate from the native patterns: a Vite build
// can never emit Kotlin or Xcode markers, and one flat list would become a
// junk drawer where every toolchain's noise matches every other's.
const VITE_ERROR_PATTERNS = [
    // [plugin:name] Could not load /path (imported by other/path): ENOENT...
    /\[(?:vite|plugin)[^\]]*\]\s*(?<message>Could not (?:load|resolve)[^:]*)(?::.*)?$/i,
    // Failed to resolve import "x" from "y"
    /^(?<message>Failed to resolve (?:import|entry)[^.]*)\.?$/i,
    // file.js:12:3: error: message   (esbuild transform failures)
    /^(?<file>[^\s:][^:]*):(?<line>\d+):(?<column>\d+):\s*ERROR:\s*(?<message>.+)$/i,
    // Bare "error during build:" is a header, not a message -- see NOISE.
]

// Rolldown (Vite 8, `bundler: "rolldown"`) diagnostics: "[CODE] message", with the location on a
// later code-frame line:
//
//     [PARSE_ERROR] Unexpected token
//         ╭─[ ../../src/App.js:82:16 ]
//
// Warnings print in the same shape, so these only count inside Vite's
// "error during build:" report (viteErrorBlock). Frame columns are 1-based.
const ROLLDOWN_DIAGNOSTIC = /^\[(?<code>[A-Z][A-Z0-9_]*)\]\s+(?<message>.+)$/
const ROLLDOWN_FRAME = /^╭─\[\s*(?<file>.+?):(?<line>\d+):(?<column>\d+)\s*\]$/

// "imported by <file>" tells us which of the user's files to point at, which
// is far more useful than the missing path they typed.
const IMPORTED_BY = /\(imported by ([^)]+)\)/

const MAX_ERRORS = 5

/**
 * @param {string} output - everything the build printed
 * @param {object} [options]
 * @param {"native"|"vite"} [options.toolchain]
 * @param {"rollup"|"rolldown"} [options.bundler] - "rolldown" for a Vite 8 build
 * @returns {Array<{file?: string, line?: number, column?: number, message: string}>}
 */
function extractBuildErrors(output, { toolchain = "native", bundler = "rollup" } = {}) {
    if (!output) return []

    const patterns = toolchain === "vite" ? VITE_ERROR_PATTERNS : ERROR_PATTERNS
    // Vite's report sits under "error during build:"; the build log above it
    // can only produce false matches, so scan the report alone when there is one.
    const block = toolchain === "vite" ? viteErrorBlock(output) : null

    const found = []
    const seen = new Set()
    // Rolldown diagnostics are read only from Vite's failure report.
    const viteFailed = block !== null
    // The Rolldown diagnostic still waiting for its code frame.
    let awaitingFrame = null
    // A Rolldown diagnostic names the problem first and its file on a later frame
    // line, so it is compared with the ones already found only once that line is
    // read (or the next diagnostic starts). The same message in two files stays two errors.
    const settleDiagnostic = () => {
        if (!awaitingFrame) return
        const { error } = awaitingFrame
        awaitingFrame = null
        const key = `${error.file || ""}:${error.line || ""}:${error.column || ""}:${error.message}`
        if (seen.has(key)) found.splice(found.indexOf(error), 1)
        else seen.add(key)
    }

    for (const raw of block || String(output).split("\n")) {
        const line = raw.replace(ANSI, "").trimEnd()
        if (!line.trim()) continue
        if (NOISE.some((pattern) => pattern.test(line.trim()))) continue

        if (toolchain === "vite" && bundler === "rolldown") {
            const frame = viteFailed && ROLLDOWN_FRAME.exec(line.trim())
            if (frame) {
                if (awaitingFrame) {
                    awaitingFrame.error.file = frame.groups.file
                    // Only a parse error is positioned in the file on disk. Rolldown
                    // reports the others (e.g. UNRESOLVED_IMPORT) against the module
                    // as plugins transformed it, so their line points elsewhere.
                    if (awaitingFrame.code === "PARSE_ERROR") {
                        awaitingFrame.error.line = Number(frame.groups.line)
                        awaitingFrame.error.column = Number(frame.groups.column)
                    }
                    settleDiagnostic()
                }
                continue
            }
            const diagnostic = viteFailed && ROLLDOWN_DIAGNOSTIC.exec(line.trim())
            if (diagnostic) {
                const { code, message } = diagnostic.groups
                settleDiagnostic()
                if (found.length >= MAX_ERRORS) break
                const error = {
                    file: undefined,
                    line: undefined,
                    column: undefined,
                    message: message.trim(),
                }
                found.push(error)
                awaitingFrame = { code, error }
                continue
            }
        }

        for (const pattern of patterns) {
            const match = pattern.exec(line.trim())
            if (!match) continue

            const { file, line: lineNo, column, message } = match.groups
            const importedBy = IMPORTED_BY.exec(line)
            const key = `${file || ""}:${lineNo || ""}:${message}`
            if (seen.has(key)) break
            seen.add(key)

            found.push({
                file: file || (importedBy ? importedBy[1].trim() : undefined),
                line: lineNo ? Number(lineNo) : undefined,
                column: column ? Number(column) : undefined,
                // The "(imported by x)" clause becomes the `file` above, so
                // repeating it in the message is noise.
                message: message.replace(IMPORTED_BY, "").replace(/\s+/g, " ").trim(),
            })
            break
        }

        if (found.length >= MAX_ERRORS) break
    }
    settleDiagnostic()

    if (found.length === 0) {
        const wrong = toolchain === "vite" ? viteErrorDuringBuild(block) : gradleWhatWentWrong(output)
        if (wrong) found.push(wrong)
    }

    return found
}

const VITE_MARKER = /^error during build:$/i
const STACK_FRAME = /^\s+at\s/
const MAX_DETAIL_LINES = 12

/**
 * The lines after Vite's last "error during build:" marker, up to the first
 * stack frame. Null when there is no marker (a crash, an out-of-memory kill).
 */
function viteErrorBlock(output) {
    const lines = String(output)
        .replace(ANSI, "")
        .split("\n")
        .map((line) => line.trimEnd())
    const start = lines.findLastIndex((line) => VITE_MARKER.test(line.trim()))
    if (start === -1) return null

    const block = []
    for (const line of lines.slice(start + 1)) {
        if (STACK_FRAME.test(line)) break
        block.push(line)
    }
    return block
}

/**
 * Vite's own explanation, for failures none of the patterns know (a Rolldown
 * resolve or export error, a Sass error, a config that throws):
 *
 *     error during build:
 *     [vite]: Rolldown failed to resolve import "x" from "/app/src/Home.js".
 *     This is most likely unintended because it can break your application at runtime.
 *         at viteLog (file:///app/node_modules/vite/...)
 *
 * The first line is the message; the rest, up to the stack, is detail.
 */
function viteErrorDuringBuild(block) {
    if (!block) return null
    const start = block.findIndex((line) => line.trim())
    if (start === -1) return null

    const message = block[start].trim()
    // Sass repeats its report two more times under other prefixes
    // ("[sass] Undefined variable.", "Error: Undefined variable."); the first
    // copy is enough.
    const core = message.replace(/^(?:\[[^\]]*\]:?\s*)+/, "")
    const details = []
    for (const line of block.slice(start + 1)) {
        if (core && line.trim().endsWith(core)) break
        if (!details.length && !line.trim()) continue
        details.push(line)
    }
    const shown = details.slice(0, MAX_DETAIL_LINES)
    while (shown.length && !shown[shown.length - 1].trim()) shown.pop()

    return { message, details: shown.length ? shown.join("\n") : undefined }
}

/**
 * Gradle's own explanation, for failures that are not compiler errors (a
 * missing SDK, a dependency that will not resolve, a bad plugin version):
 *
 *     * What went wrong:
 *     Could not determine the dependencies of task ':app:compileDebugJavaWithJavac'.
 *     > SDK location not found. Define a valid SDK location with ...
 *
 * The innermost "> " line is the cause; the line above it is context.
 */
function gradleWhatWentWrong(output) {
    const lines = String(output).replace(ANSI, "").split("\n")
    const start = lines.findIndex((line) => /^\*\s*What went wrong:/.test(line.trim()))
    if (start === -1) return null

    const block = []
    for (const line of lines.slice(start + 1)) {
        const trimmed = line.trim()
        if (!trimmed || /^\*\s/.test(trimmed)) break
        block.push(trimmed)
    }
    if (block.length === 0) return null

    const causes = block.filter((line) => line.startsWith(">")).map((line) => line.replace(/^>+\s*/, ""))
    const message = (causes.length ? causes[causes.length - 1] : block[0])
        // Gradle's sentences run long; the first one carries the meaning.
        .replace(/^(.+?\.)\s+[A-Z].*$/, "$1")
    return { message }
}

/**
 * The tail of a build's output, for when no error could be recognised.
 * Better to show the last thing the tool said than to say nothing.
 */
// Advice every gradle failure prints regardless of cause. It crowds out the
// real message, which is worse than useless here: the tail exists precisely
// because nothing was recognised, so every line it spends must be evidence.
const TAIL_NOISE = [
    /^>?\s*Run with --(stacktrace|info|debug|scan)/i,
    /^>?\s*Get more help at/i,
    /^Deprecated Gradle features were used/i,
    /^You can use '--warning-mode all'/i,
    /^For more on this, please refer to/i,
    /^BUILD FAILED in /i,
    /^\*\s*(Try|Get more help)/i,
    // Stack frames: the bundler's internals, never the cause.
    /^at /,
]

function outputTail(output, lines = 12) {
    if (!output) return ""
    return String(output)
        .replace(ANSI, "")
        .split("\n")
        .filter((line) => line.trim() && !TAIL_NOISE.some((pattern) => pattern.test(line.trim())))
        .slice(-lines)
        .join("\n")
}

module.exports = { extractBuildErrors, outputTail, MAX_ERRORS }
