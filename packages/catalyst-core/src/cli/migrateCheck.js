"use strict"

const fs = require("node:fs")
const path = require("node:path")
const esbuild = require("esbuild")

const { inspectMigrationPatterns } = require("./migratePatterns.js")

const MAX_BYTES = 1_500_000
const ESBUILD_INLINE_LIMIT = 1024 * 1024
const SKIP_DIRS = new Set(["node_modules", "dist", "coverage", "public"])
const LOADERS = new Map([
    [".js", "jsx"],
    [".jsx", "jsx"],
    [".mjs", "jsx"],
    [".cjs", "jsx"],
    [".ts", "ts"],
    [".tsx", "tsx"],
    [".mts", "ts"],
    [".cts", "ts"],
])

function buildOutputDir(root) {
    let config
    try {
        config = JSON.parse(fs.readFileSync(path.join(root, "config", "config.json"), "utf8"))
    } catch (error) {
        if (error.code !== "ENOENT") throw error
    }
    return path.resolve(path.join(root, config?.BUILD_OUTPUT_PATH || "build"))
}

function* sourceFiles(dir, buildOutput) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const file = path.join(dir, entry.name)
        if (entry.isDirectory()) {
            if (!entry.name.startsWith(".") && !SKIP_DIRS.has(entry.name) && file !== buildOutput) {
                yield* sourceFiles(file, buildOutput)
            }
        } else if (entry.isFile()) {
            const loader = LOADERS.get(path.extname(entry.name))
            if (loader && fs.statSync(file).size <= MAX_BYTES) yield { file, loader }
        }
    }
}

function resolveEsbuild(root, vite) {
    // Vite 8 imports esbuild from its own installation. Vite 6's nested copy
    // (or an esbuild nested under Catalyst) says nothing about Vite 8.
    const from = vite?.major === 8 ? path.dirname(vite.packageJson) : root
    try {
        require.resolve("esbuild", { paths: [from] })
        return true
    } catch (error) {
        if (error.code !== "MODULE_NOT_FOUND" && error.code !== "ERR_PACKAGE_PATH_NOT_EXPORTED") throw error
        return false
    }
}

async function parserDiagnostics(source, file, loader) {
    // In esbuild 0.28, direct-eval is silent in a transform unless enabled.
    // No JSX in plain TS, and neither rule needs a transform if its tokens
    // couldn't be present (including escaped identifiers for eval).
    if (!(loader !== "ts" && source.includes("<")) && !/eval|\\u/.test(source)) return []
    const options = { logLevel: "silent", logOverride: { "direct-eval": "warning" } }
    try {
        // transform spills input over 1 MiB to a temp file. A no-bundle stdin
        // build with write:false returns the same diagnostics entirely in memory.
        const result =
            source.length > ESBUILD_INLINE_LIMIT
                ? await esbuild.build({
                      ...options,
                      stdin: { contents: source, sourcefile: file, loader },
                      tsconfigRaw: {},
                      write: false,
                  })
                : await esbuild.transform(source, { ...options, loader, sourcefile: file })
        return result.warnings
    } catch (error) {
        // Syntax diagnostics from app code aren't internal failures. In TSX,
        // esbuild already emits the exact JSX-text diagnostic as an error.
        if (!error.errors?.length || !error.errors.every(({ location }) => location)) throw error
        return [...error.warnings, ...(loader === "tsx" ? error.errors : [])]
    }
}

function atOffset(source, offset) {
    const lines = source.slice(0, offset).split(/\r\n|[\n\r\u2028\u2029]/)
    return { line: lines.length, column: lines.at(-1).length + 1 }
}

async function scanFile(source, file, loader, hasEsbuild, findings) {
    const report = (rule, severity, offset, message, fix) =>
        findings.push({ rule, severity, file, ...atOffset(source, offset), message, fix })
    inspectMigrationPatterns(source, hasEsbuild, report)

    for (const diagnostic of await parserDiagnostics(source, file, loader)) {
        const { location, text, id } = diagnostic
        if (!location) continue
        const jsx = /^The character "([>}])" is not valid inside a JSX element$/.exec(text)
        const line = location.line
        // esbuild counts UTF-8 bytes; use 1-based text columns like the source rules.
        const column = Buffer.from(location.lineText).subarray(0, location.column).toString().length + 1
        if (jsx && loader !== "ts") {
            const character = jsx[1]
            const entity = character === ">" ? "&gt;" : "&rbrace;"
            findings.push({
                rule: "jsx-text",
                severity: "error",
                file,
                line,
                column,
                message: `${text}. Oxc (Vite 8) rejects it; ${loader === "tsx" ? "esbuild (Vite 6) also rejects it in TSX." : "esbuild (Vite 6) accepts it with a warning using the JSX loader."}`,
                fix: `Write {"${character}"} or ${entity} instead.`,
            })
        } else if (id === "direct-eval") {
            findings.push({
                rule: "direct-eval",
                severity: "info",
                file,
                line,
                column,
                message: `${text}. Bundlers can rename local variables, so results can differ between Vite 6 and Vite 8.`,
                fix: "Replace it with an explicit lookup or new Function(args, body) with the values passed as arguments.",
            })
        }
    }
}

async function scanApp(root, vite) {
    const files = sourceFiles(root, buildOutputDir(root))
    const hasEsbuild = resolveEsbuild(root, vite)
    const findings = []
    let scanned = 0
    // Only hold one source per worker, even in a project with thousands of files.
    const worker = async () => {
        for (let next = files.next(); !next.done; next = files.next()) {
            const { file, loader } = next.value
            const source = fs.readFileSync(file, "utf8")
            scanned++
            await scanFile(source, path.relative(root, file), loader, hasEsbuild, findings)
        }
    }
    await Promise.all(Array.from({ length: 8 }, worker))
    findings.sort(
        (a, b) =>
            a.file.localeCompare(b.file) ||
            a.line - b.line ||
            a.column - b.column ||
            a.rule.localeCompare(b.rule)
    )
    return { findings, scanned }
}

module.exports = { scanApp }
