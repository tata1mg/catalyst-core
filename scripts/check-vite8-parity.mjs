// Vite 8 CI checks. `engines` treats the first build as the read-only Vite 6 reference.
// `sizes` is report-only: recursively measure regular .js and .css files under client/assets/.
// Raw = original file length; Brotli = Node zlib's Brotli (quality 11, other settings default),
// compressed separately per file. No maps, precompressed files, public assets or SSR output.
// Sizes are bytes, with JSON on stdout and Markdown on stderr and GITHUB_STEP_SUMMARY (if set).
import { appendFileSync, readFileSync, readdirSync, realpathSync } from "node:fs"
import { dirname, join, relative } from "node:path"
import { isDeepStrictEqual } from "node:util"
import { brotliCompressSync, constants } from "node:zlib"

const ASSET_CATEGORIES = ".vite/asset-categories.json"
const ROLLDOWN_RUNTIME = /^_rolldown-runtime-[\w-]{8}\.js$/
const EMITTED_HASH = /-[\w-]{8}(?=\.(?:js|css)$)/
const stripHash = (value) => value?.replace(EMITTED_HASH, "")

function appRelative(value, appRoot) {
    // With a symlink in PWD (e.g. macOS /tmp), the plugin can emit an alias like
    // ../../../../private/tmp/app/src/route.js. Rebase it but keep it distinct from ../../src/route.js.
    const absolute = value?.replace(/^(?:\.\.\/){3,}/, "/")
    return appRoot && absolute?.startsWith(`${appRoot}/`) ? `<app>${absolute.slice(appRoot.length)}` : value
}

function manifestKey(key, appRoot) {
    if (/^_[^/]+$/.test(key) || key.startsWith("client/assets/")) return stripHash(key)
    return appRelative(key, appRoot)
}

const BUCKETS = ["essential", "ssrTrue", "ssrFalse", "orphan"]

// Every chunk an entry loads, directly or through another chunk. ChunkExtractor follows
// `imports` recursively, so this is what reaches the page. Rollup also lists some of these
// directly (hoistTransitiveImports); Rolldown does not.
function staticClosure(manifest, entry, seen = new Set()) {
    for (const key of entry.imports ?? []) {
        if (seen.has(key)) continue
        seen.add(key)
        const imported = BUCKETS.map((bucket) => manifest[bucket]?.[key]).find(Boolean)
        if (imported) staticClosure(manifest, imported, seen)
    }
    return seen
}

function groupEntries(manifest, appRoot, vite8) {
    const entries = new Map()
    let ignoredRuntimeKeys = 0
    for (const bucket of BUCKETS) {
        const category = bucket.startsWith("ssr") ? "ssr" : bucket
        for (const [key, entry] of Object.entries(manifest[bucket] ?? {})) {
            // Match ChunkExtractor's ssrTrue[key] || ssrFalse[key] lookup.
            if (bucket === "ssrFalse" && manifest.ssrTrue?.[key]) continue
            if (vite8 && ROLLDOWN_RUNTIME.test(key)) {
                ignoredRuntimeKeys++
                continue
            }
            const fields = {
                file: stripHash(entry.file),
                name: entry.name,
                src: appRelative(entry.src, appRoot),
                isEntry: entry.isEntry,
                isDynamicEntry: entry.isDynamicEntry,
                // The two engines can list the same imports in different orders. Keep CSS order:
                // ChunkExtractor emits it in that order. Compare each CSS list separately.
                imports: [...staticClosure(manifest, entry)]
                    .filter((key) => !vite8 || !ROLLDOWN_RUNTIME.test(key))
                    .map((key) => manifestKey(key, appRoot))
                    .sort(),
                css: entry.css?.map(stripHash),
                allCss: entry.allCss?.map(stripHash),
            }
            const id = `${category}:${manifestKey(key, appRoot)}`
            if (!entries.has(id)) entries.set(id, [])
            entries.get(id).push({ bucket, fields, signature: JSON.stringify(fields) })
        }
    }
    return { entries, ignoredRuntimeKeys }
}

export function compareManifests(vite6, vite8, vite6Root = "", vite8Root = "") {
    const left = groupEntries(vite6, vite6Root, false).entries
    const { entries: right, ignoredRuntimeKeys } = groupEntries(vite8, vite8Root, true)
    const differences = []
    const counts = { shared: 0, only6: 0, only8: 0, labelFlips: 0, ignoredRuntimeKeys }
    // Multiple anonymous chunks can have the same name once hashes are stripped. Compare
    // them as a multiset; overwriting a normalized key would silently drop chunks.
    const bySignature = (a, b) => a.signature.localeCompare(b.signature)
    for (const key of [...new Set([...left.keys(), ...right.keys()])].sort()) {
        const a = (left.get(key) ?? []).sort(bySignature)
        const b = (right.get(key) ?? []).sort(bySignature)
        for (let i = 0; i < Math.max(a.length, b.length); i++) {
            if (!a[i] || !b[i]) {
                counts[a[i] ? "only6" : "only8"]++
                differences.push(`${key}: ${a[i] ? "missing in Vite 8" : "only in Vite 8"}`)
                continue
            }
            counts.shared++
            if (a[i].bucket !== b[i].bucket) counts.labelFlips++
            for (const [field, expected] of Object.entries(a[i].fields)) {
                const actual = b[i].fields[field]
                if (!isDeepStrictEqual(expected, actual)) {
                    differences.push(
                        `${key}.${field}: Vite 6 ${JSON.stringify(expected)}; Vite 8 ${JSON.stringify(actual)}`
                    )
                }
            }
        }
    }
    return { counts, differences }
}

function filesIn(dir) {
    return readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((entry) => !entry.isDirectory())
        .map((entry) => {
            const file = relative(dir, join(entry.parentPath, entry.name))
            if (!entry.isFile()) throw new Error(`Not a regular build file: ${file}`)
            return file
        })
        .sort()
}

function redactVolatileValue(file, bytes) {
    const readValue =
        file === ASSET_CATEGORIES
            ? (json) => json.metadata?.generatedAt
            : file === "catalyst-offline-manifest.json"
              ? (json) => json.buildId
              : null
    if (!readValue) return
    const json = bytes.toString("utf8")
    if (typeof readValue(JSON.parse(json)) !== "string") return
    const field = file === ASSET_CATEGORIES ? "generatedAt" : "buildId"
    const token = new RegExp(String.raw`"${field}"\s*:\s*("(?:\\.|[^"\\])*")`, "g")
    // Mask only the string value, not formatting or field order. Parsing the candidate
    // confirms it was at the allowed JSON path, not a same-named property elsewhere.
    for (const match of json.matchAll(token)) {
        const end = match.index + match[0].length
        const redacted = `${json.slice(0, end - match[1].length)}null${json.slice(end)}`
        if (readValue(JSON.parse(redacted)) === null) return redacted
    }
}

export function compareBuilds(dirA, dirB) {
    const a = new Set(filesIn(dirA))
    const b = new Set(filesIn(dirB))
    const differences = []
    for (const file of [...new Set([...a, ...b])].sort()) {
        if (!a.has(file) || !b.has(file)) {
            differences.push(`${file}: only in build ${a.has(file) ? "A" : "B"}`)
            continue
        }
        const left = readFileSync(join(dirA, file))
        const right = readFileSync(join(dirB, file))
        if (left.equals(right)) continue
        const redacted = redactVolatileValue(file, left)
        if (redacted === undefined || redacted !== redactVolatileValue(file, right)) {
            differences.push(`${file}: content differs`)
        }
    }
    return { files: a.size, differences }
}

function summarize(markdown) {
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n${markdown}\n`)
}

function reportDiff(title, lines, differences) {
    const limit = 12
    const status = differences.length ? `FAIL: ${differences.length} differences` : "PASS: no differences"
    const output = [...lines, `${title}: ${status}`, ...differences.slice(0, limit)]
    if (differences.length > limit) output.push(`… ${differences.length - limit} more differences`)
    console.log(output.join("\n"))
    summarize(`### ${title}\n\n\`\`\`text\n${output.join("\n")}\n\`\`\``)
    if (differences.length) process.exitCode = 1
}

function sizes(buildDir) {
    const assets = join(buildDir, "client/assets")
    const files = filesIn(assets)
        .filter((file) => /\.(js|css)$/.test(file))
        .map((file) => {
            const bytes = readFileSync(join(assets, file))
            const compressed = brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } })
            return { file: `client/assets/${file}`, rawBytes: bytes.length, brotliBytes: compressed.length }
        })
    console.log(JSON.stringify(files, null, 2))
    const markdown = [
        "### Vite 8 client assets (report only)",
        "",
        "| File | Raw bytes | Brotli bytes (q11) |",
        "| --- | ---: | ---: |",
        ...files.map(({ file, rawBytes, brotliBytes }) => `| \`${file}\` | ${rawBytes} | ${brotliBytes} |`),
    ].join("\n")
    console.error(markdown)
    summarize(markdown)
}

function main([mode, ...args]) {
    if (mode === "sizes") {
        try {
            sizes(args[0])
        } catch (error) {
            console.warn(`Vite 8 sizes report unavailable (not a gate): ${error.message}`)
        }
        return
    }
    if (mode === "engines" && args.length === 2) {
        const dirs = args.map((dir) => realpathSync(dir))
        const [vite6, vite8] = dirs.map((dir) =>
            JSON.parse(readFileSync(join(dir, ASSET_CATEGORIES), "utf8"))
        )
        const { counts, differences } = compareManifests(vite6, vite8, ...dirs.map(dirname))
        const { shared, only6, only8, labelFlips, ignoredRuntimeKeys } = counts
        reportDiff(
            "Vite 8 engine parity",
            [
                `Effective keys: Vite 6=${shared + only6}, Vite 8=${shared + only8}, shared=${shared}, only-6=${only6}, only-8=${only8}`,
                `INFO: SSR label flips=${labelFlips}; Vite 8 Rolldown runtime keys ignored=${ignoredRuntimeKeys}`,
            ],
            differences
        )
    } else if (mode === "self" && args.length === 2) {
        const { files, differences } = compareBuilds(...args)
        reportDiff("Vite 8 A/A determinism", [`Compared ${files} files from build A`], differences)
    } else {
        throw new Error(
            "Usage: check-vite8-parity.mjs engines <v6-build> <v8-build> | self <build-a> <build-b> | sizes <build>"
        )
    }
}

if (import.meta.main) {
    try {
        main(process.argv.slice(2))
    } catch (error) {
        console.error(error.message)
        process.exitCode = 1
    }
}
