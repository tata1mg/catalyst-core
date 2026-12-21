import path from "path"
import { spawn } from "child_process"
import {
    arrayToObject,
    isBunRuntime,
    loaderImportArg,
    resolveOutputMode,
    runtimeLoaderArgs,
    getDebugEnvInfo,
} from "./scriptUtils.js"
import { fileURLToPath } from "url"
import { dirname } from "path"
import { readFileSync, readdirSync, existsSync, rmSync } from "fs"
import { gzipSync } from "zlib"
import { createRequire } from "module"
import { getDocUrl, ERROR_CODES } from "../errors/index.js"
import { getDefinition } from "../errors/registry.js"
import { runStaticPreflightOrExit, reportSetupChecks, writeBuildInfo } from "./preflight.js"

// Fail fast on a misconfigured app (missing/invalid config.json, package.json,
// or moduleAliases) with a coded, doc-linked error — must run before the raw
// config.json read below, which would otherwise crash with a bare
// ENOENT/SyntaxError on a broken config.
runStaticPreflightOrExit()

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

// src/cli is CommonJS so src/native (also CJS) can share it; pull it in here
// rather than duplicating the visual language for the web commands.
const requireCjs = createRequire(import.meta.url)
const { header, step, glyph, t, GUTTER, duration, bytes } = requireCjs("../cli/theme.js")
const { diagnostic, verboseOutput } = requireCjs("../cli/diagnostic.js")
const { Spinner } = requireCjs("../cli/spinner.js")
const { loadAppConfig } = requireCjs("../cli/appConfig.js")
const { bundleWarnings } = requireCjs("../cli/buildWarnings.js")
const { extractBuildErrors, outputTail } = requireCjs("../cli/buildErrors.js")
const { hintFor } = requireCjs("../cli/hints.js")
const { appRoot } = requireCjs("../cli/platform.js")
const loaders = {
    node: path.resolve(__dirname, "../../dist/vite/node-loader.mjs"),
    bun: path.resolve(__dirname, "../../dist/vite/bun-loader.mjs"),
}
// Node takes the loader through NODE_OPTIONS (see baseEnv). Bun ignores
// NODE_OPTIONS, so on Bun every build step gets --preload in its own args.
const preloadArgs = isBunRuntime() ? runtimeLoaderArgs(loaders, true) : []

// A missing or malformed config used to throw a raw ENOENT/SyntaxError stack at
// module load, before any output at all. Note the "utf-8" was being passed as
// JSON.parse's reviver argument, not as the read encoding.
const configJSON = loadAppConfig(appRoot())

// Resolve vite's actual JS entry point rather than spawning the "vite" command name,
// which on Windows only resolves via the npm-installed .cmd shim (i.e. requires a shell).
// Invoking process.execPath + this path directly works cross-platform with no shell.
const require = createRequire(import.meta.url)
const viteBinPath = path.join(path.dirname(require.resolve("vite/package.json")), "bin", "vite.js")

/**
 * A child's exit code, or 1 when there is not a usable one.
 *
 * Spawn failures carry a string `code` like "ENOENT", and process.exit throws
 * ERR_INVALID_ARG_TYPE on anything that is not an integer -- which would
 * replace the friendly error with an internal stack trace.
 */
const MAX_CAPTURED_BYTES = 1024 * 1024

function exitCodeFrom(error) {
    return Number.isInteger(error?.code) ? error.code : 1
}

/**
 * Run one build step, capturing its output.
 *
 * Output is piped rather than inherited. With inherit the bundler wrote
 * straight to the terminal at column 0 -- so two parallel bundles interleaved,
 * the same error printed once per bundle, and the parent held nothing but an
 * exit code. Holding the text is what makes it possible to find the real
 * compiler error, dedupe it, and show it in the house style.
 *
 * @param {string[]} args
 * @param {import('child_process').SpawnOptions} options
 * @param {string} label - names this step, e.g. "client"
 */
function runBuildStep(args, options, label = "Build step") {
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, args, {
            ...options,
            stdio: ["inherit", "pipe", "pipe"],
        })

        // Only the tail is ever shown, so a pathological build cannot grow
        // this without bound.
        let output = ""
        const keep = (chunk) => {
            output += chunk.toString()
            if (output.length > MAX_CAPTURED_BYTES) output = output.slice(-MAX_CAPTURED_BYTES)
        }
        child.stdout.on("data", keep)
        child.stderr.on("data", keep)

        child.on("close", (code) => {
            if (code === 0) {
                resolve({ label, output })
            } else {
                reject(
                    Object.assign(new Error(`${label} failed with exit code ${code}`), {
                        code,
                        label,
                        output,
                    })
                )
            }
        })
        // A spawn failure still names its bundle and keeps what it printed.
        child.on("error", (error) => reject(Object.assign(error, { label, output })))
    })
}

/**
 * Report bundle failures once each, not once per bundle.
 *
 * One broken import fails both bundles, so the naive loop printed the same
 * error twice with two identical hints. Errors are keyed on their cause, and
 * the bundles they broke become a dim suffix rather than a second block.
 */
function shortenPaths(text, cwd) {
    // Every spelling: on Windows the bundler reports C:\app\, C:/app/ and the mixed
    // C:\app/src (a native root joined to a forward-slash module path).
    return [`${cwd}${path.sep}`, `${cwd}/`, `${cwd.split(path.sep).join("/")}/`].reduce(
        (shortened, prefix) => shortened.split(prefix).join(""),
        String(text)
    )
}

/** A step's own last words, fenced under the diagnostic that names it. */
function fencedTail(output, lines = 8) {
    const tail = outputTail(output || "", lines)
    return tail
        ? tail
              .split("\n")
              .map((line) => `${GUTTER}${t.dim(glyph.pipe)} ${t.dim(line)}`)
              .join("\n") + "\n\n"
        : ""
}

export function bundleCodeFor(message) {
    if (/^"[^"]+" is not exported by "[^"]+"/.test(message)) {
        return ERROR_CODES.BUNDLE_MISSING_EXPORT
    }
    if (
        /^(?:\[[^\]]*\]:?\s*)*(?:(?:Rollup|Rolldown)\s+)?(?:Could not resolve\b|Failed to resolve (?:import|entry)\b)/i.test(
            message
        )
    ) {
        return ERROR_CODES.BUNDLE_UNRESOLVED_IMPORT
    }
    return ERROR_CODES.BUNDLE_UPSTREAM_ERROR
}

const UNRESOLVED_SPECIFIER = /(?:Could not resolve|Failed to resolve import)\s+["']([^"']+)["']/i
const FROM_FILE = /\bfrom\s+["']([^"']+)["']\.?$/
const catalystRoot = path.resolve(__dirname, "../../")

function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/**
 * Strip JS/CSS comments while keeping string literals and exact character
 * offsets intact so line/column calculations map straight back to the source.
 * Quote state resets per line so an apostrophe inside JSX text cannot bleed
 * into later lines.
 */
function stripCommentsPreserveOffsets(source) {
    const lines = source.split("\n")
    let inBlock = false
    return lines
        .map((line) => {
            let out = ""
            let quote = null
            for (let i = 0; i < line.length; i++) {
                const ch = line[i]
                const next = line[i + 1]
                if (inBlock) {
                    if (ch === "*" && next === "/") {
                        out += "  "
                        i++
                        inBlock = false
                    } else {
                        out += " "
                    }
                } else if (quote) {
                    out += ch
                    if (ch === "\\" && next != null) {
                        out += next
                        i++
                    } else if (ch === quote) {
                        quote = null
                    }
                } else if (ch === "/" && next === "/") {
                    out += " ".repeat(line.length - i)
                    break
                } else if (ch === "/" && next === "*") {
                    out += "  "
                    i++
                    inBlock = true
                } else {
                    if (ch === '"' || ch === "'" || ch === "`") quote = ch
                    out += ch
                }
            }
            return out
        })
        .join("\n")
}

/**
 * Rollup's UNRESOLVED_IMPORT errors name the importing file and specifier,
 * without a line or column. Find the offending import in the file so the
 * diagnostic can show a location and code frame. Returns 1-based line/column.
 */
function locateImport(filePath, message) {
    const specMatch = UNRESOLVED_SPECIFIER.exec(message)
    if (!specMatch) return null
    const specifier = specMatch[1]

    let source
    try {
        source = readFileSync(filePath, "utf8")
    } catch (error) {
        return null
    }

    const cleaned = stripCommentsPreserveOffsets(source)
    // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp - build-time only: specifier comes from the bundler's own error message, is escaped with escapeRegExp, and the pattern runs once over one source file.
    const pattern = new RegExp(
        `(?:\\b(?:from|import)\\s+|\\b(?:import|require)\\s*\\(\\s*|@(?:import|use|forward)\\s+(?:url\\s*\\(\\s*)?)(["'])${escapeRegExp(specifier)}\\1`
    )
    const match = pattern.exec(cleaned)
    if (!match) return null

    const offset = match.index + match[0].length - (specifier.length + 2)
    const before = source.slice(0, offset)
    const lastNewline = before.lastIndexOf("\n")
    const line = before.split("\n").length
    // codeFrame() expands tabs to 4 spaces when printing the line, so measure
    // the column against the expanded prefix for an aligned caret.
    const linePrefix = source.slice(lastNewline + 1, offset).replace(/\t/g, "    ")
    return { line, column: linePrefix.length + 1 }
}

function resolveCauseFile(rawFile, cwd) {
    if (!rawFile) return undefined
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - rawFile is a build-tool diagnostic path, only used to display a location.
    const fromCwd = path.resolve(cwd, rawFile.replace(/^(\.\.[\\/])+/, ""))
    if (existsSync(fromCwd)) return fromCwd
    // Vite runs with cwd = catalystRoot; when catalyst-core is linked outside
    // the app (e.g. a monorepo or pnpm store), Rollup's relative path walks
    // up from catalystRoot rather than node_modules/catalyst-core.
    if (/^\.\.[\\/]/.test(rawFile)) {
        // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - rawFile is a build-tool diagnostic path, only used to display a location.
        const fromCatalyst = path.resolve(catalystRoot, rawFile)
        if (existsSync(fromCatalyst)) return fromCatalyst
    }
    return fromCwd
}

function reportBundleFailures(failures, cwd, mode = "default") {
    const code = ERROR_CODES.BUNDLE_UPSTREAM_ERROR
    const docs = getDocUrl(code)
    const byCause = new Map()
    const unrecognised = []

    for (const failure of failures) {
        const found = extractBuildErrors(failure.output, { toolchain: "vite" })
        if (found.length === 0) {
            unrecognised.push(failure)
            continue
        }
        for (const error of found) {
            const key = `${error.file || ""}:${error.line || ""}:${error.message}`
            const existing = byCause.get(key)
            if (existing) existing.bundles.push(failure.label)
            else byCause.set(key, { ...error, bundles: [failure.label] })
        }
    }

    // Nothing recognised: fence the bundler's own words rather than inventing
    // a summary that says less than they do. Rendered even when the other
    // bundle's error was recognised, so neither failure goes unreported.
    const unrecognisedReport = unrecognised
        .map(
            (failure) =>
                diagnostic({
                    message: `The ${failure.label || "production"} bundle failed`,
                    code,
                    scope: "production build",
                    // The tail is only the end; --verbose already prints the rest.
                    hint: mode === "default" ? "Run with --verbose for the full bundler output." : undefined,
                    docs,
                    cwd,
                }) + fencedTail(failure.output)
        )
        .join("")

    // Each cause renders as the same diagnostic block every other failure
    // uses: message, location, the source around it, and a hint when the
    // cause is one we understand.
    const recognisedReport = [...byCause.values()]
        .map((cause) => {
            const code = bundleCodeFor(cause.message)
            const rawFile =
                cause.file ||
                (code === ERROR_CODES.BUNDLE_UNRESOLVED_IMPORT ? FROM_FILE.exec(cause.message)?.[1] : undefined)
            const file = resolveCauseFile(rawFile, cwd)
            let line = cause.line
            // esbuild and Rollup report columns 0-based; the frame's caret is 1-based.
            let column = cause.column != null ? cause.column + 1 : undefined
            if (file && line == null && code === ERROR_CODES.BUNDLE_UNRESOLVED_IMPORT) {
                const located = locateImport(file, cause.message)
                if (located) {
                    line = located.line
                    column = located.column
                }
            }
            return diagnostic({
                message: shortenPaths(cause.message, cwd),
                details: cause.details ? shortenPaths(cause.details, cwd) : undefined,
                code,
                scope: `${cause.bundles.join(" + ")} bundle`,
                file,
                line,
                column,
                hint: hintFor(cause.message)?.hint || getDefinition(code).suggestedAction,
                docs: getDocUrl(code),
                cwd,
            })
        })
        .join("")

    return recognisedReport + unrecognisedReport
}

/**
 * List what was actually produced, largest first, with gzip where we have it.
 *
 * Reads the directory rather than parsing the bundler's output: the files on
 * disk are the truth, and this keeps working if the bundler changes format.
 */
function printAssetTable(outputPath, label) {
    const entries = []

    const walk = (dir, prefix) => {
        let items
        try {
            items = readdirSync(dir, { withFileTypes: true })
        } catch (error) {
            return
        }
        for (const item of items) {
            // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - names come from readdirSync of our own build output.
            const full = path.join(dir, item.name)
            const rel = prefix ? `${prefix}/${item.name}` : item.name
            if (item.isDirectory()) {
                walk(full, rel)
            } else if (/\.(js|css|mjs|cjs)$/.test(item.name)) {
                try {
                    const raw = readFileSync(full)
                    entries.push({ name: rel, size: raw.length, gzip: gzipSync(raw).length })
                } catch (error) {
                    // A file we cannot read is not worth failing a build over.
                }
            }
        }
    }

    walk(outputPath, "")
    if (entries.length === 0) return

    // The server bundle never reaches a browser, so its per-file sizes are not
    // something to optimise; one total line keeps it visible without crowding
    // the table people actually read.
    const server = entries.filter((entry) => entry.name.startsWith("server/"))
    entries.splice(0, entries.length, ...entries.filter((entry) => !entry.name.startsWith("server/")))

    entries.sort((a, b) => b.size - a.size)
    const shown = entries.slice(0, 12)
    const width = Math.max(...shown.map((e) => e.name.length))

    console.log(`\n${GUTTER}${t.bold("Client")}  ${t.dim(`${label}/`)}`)
    for (const [index, entry] of shown.entries()) {
        const isLast = index === shown.length - 1 && entries.length === shown.length
        console.log(
            `${GUTTER}${t.dim(isLast ? glyph.last : glyph.branch)} ${entry.name.padEnd(width + 2)}` +
                `${bytes(entry.size).padStart(9)}` +
                `${t.dim(`  ${bytes(entry.gzip).padStart(8)} gzip`)}`
        )
    }
    if (entries.length > shown.length) {
        console.log(`${GUTTER}${t.dim(glyph.last)} ${t.dim(`and ${entries.length - shown.length} more`)}`)
    }
    if (server.length) {
        const total = server.reduce((sum, entry) => sum + entry.size, 0)
        const files = `${server.length} file${server.length === 1 ? "" : "s"}`
        console.log(
            `\n${GUTTER}${t.bold("Server")}  ${t.dim(`${label}/server/`)}  ${t.dim(`${files}, ${bytes(total)}`)}`
        )
    }
}

/**
 * @description - builds the application for production
 */
async function build() {
    const startedAt = Date.now()
    const commandLineArguments = process.argv.slice(2)
    const argumentsObject = arrayToObject(commandLineArguments)
    const outputMode = resolveOutputMode(process.argv)
    const dirname = path.resolve(__dirname, "../../")
    const appDir = appRoot()

    // Read package.json
    const packageJson = JSON.parse(readFileSync(path.join(appDir, "package.json"), "utf-8"))
    const { name } = packageJson

    process.stdout.write(header("catalyst build", "production"))

    const buildOutputPath = path.join(appDir, configJSON.BUILD_OUTPUT_PATH || "build")
    if (existsSync(buildOutputPath)) {
        const cleaning = Date.now()
        rmSync(buildOutputPath, { recursive: true, force: true })
        console.log(step("Cleaned previous output", Date.now() - cleaning))
    }

    const baseEnv = {
        ...process.env,
        // The children are piped now, so their stdout is not a TTY and the
        // bundler would drop colour. Forward our own terminal's answer, so a
        // redirect to a file still comes out plain.
        ...(process.stdout.isTTY && !process.env.NO_COLOR ? { FORCE_COLOR: "1" } : {}),
        src_path: appDir,
        NODE_ENV: "production",
        VITE_BUILD_MODE: "true",
        APPLICATION: name || "catalyst_app",
        ...(isBunRuntime() ? {} : { NODE_OPTIONS: `--import ${loaderImportArg(loaders.node)}` }),
        CATALYST_OUTPUT_MODE: outputMode,
        ...argumentsObject,
        filterKeys: JSON.stringify([
            "src_path",
            "NODE_ENV",
            "VITE_BUILD_MODE",
            "APPLICATION",
            ...Object.keys(argumentsObject),
        ]),
    }

    const serverBuildArgs = [...preloadArgs, viteBinPath, "build", "--config", "./dist/vite/vite.config.server.js", "--ssr"]
    const clientBuildArgs = [...preloadArgs, viteBinPath, "build", "--config", "./dist/vite/vite.config.client.js"]
    const spawnBase = { cwd: dirname }

    // A live row while the bundles build: a large app takes tens of seconds
    // here, and a screen that stops changing reads as a hang. Both children
    // are piped, so nothing else writes to the terminal meanwhile.
    const bundling = new Spinner().start("Building client and server bundles")

    // Both bundles build in parallel and their output is captured, so failures
    // are reported once, attributed to the bundle that produced them.
    // allSettled rather than all: if both bundles are broken, Promise.all would
    // report only whichever rejected first and hide the other.
    const results = await Promise.allSettled([
        runBuildStep(
            serverBuildArgs,
            { ...spawnBase, env: { ...baseEnv, CATALYST_VITE_CACHE_ID: "ssr" } },
            "server"
        ),
        runBuildStep(
            clientBuildArgs,
            { ...spawnBase, env: { ...baseEnv, CATALYST_VITE_CACHE_ID: "client" } },
            "client"
        ),
    ])

    const failures = results.filter((result) => result.status === "rejected").map((result) => result.reason)

    if (failures.length > 0) {
        bundling.stop("fail", "Build failed")
        process.stderr.write(reportBundleFailures(failures, appDir, outputMode))
        // --verbose/--debug add the registry code and the bundler's full
        // output under the extracted errors.
        if (outputMode !== "default") {
            process.stderr.write(
                verboseOutput({
                    code: ERROR_CODES.BUNDLE_UPSTREAM_ERROR,
                    docs: getDocUrl(ERROR_CODES.BUNDLE_UPSTREAM_ERROR),
                    output: failures.map((failure) => `[${failure.label}]\n${failure.output}`).join("\n"),
                    mode: outputMode,
                    error: failures[0],
                    env: outputMode === "debug" ? getDebugEnvInfo() : undefined,
                })
            )
        }
        process.exit(exitCodeFrom(failures[0]))
    }

    // Warnings that survived the config filters were captured and then thrown
    // away on a green build, so a real one (a circular dependency, an oversized
    // chunk) vanished silently. Surface them under the step that produced them.
    const warnings = results
        .filter((result) => result.status === "fulfilled")
        .flatMap((result) => bundleWarnings(result.value.output, result.value.label))

    bundling.stop("done", "Built client and server bundles")
    // Warnings belong to the step that produced them, beneath it.
    for (const warning of warnings) {
        console.log(`${GUTTER}${t.dim(glyph.pipe)} ${t.warn(glyph.warn)} ${t.dim(warning)}`)
    }

    // Lets `serve` refuse a build that no longer matches config/config.json.
    writeBuildInfo(appDir, configJSON, argumentsObject)

    // Same rule as isOfflineSnapshotsEnabled in vite.config.js.
    const offlineSnapshotsDisabled = [false, "false"].includes(configJSON.OFFLINE_SNAPSHOTS_ENABLE)
    if (offlineSnapshotsDisabled) {
        console.log(
            `${GUTTER}${t.dim(glyph.info)} ${t.dim("Skipped offline manifest (OFFLINE_SNAPSHOTS_ENABLE is false)")}`
        )
    } else {
        const manifest = new Spinner().start("Generating offline manifest")
        try {
            await runBuildStep(
                [...preloadArgs, "./dist/scripts/generateOfflineManifest.js"],
                { ...spawnBase, env: baseEnv },
                "Generating the offline manifest"
            )
        } catch (error) {
            manifest.stop("fail", "Generating offline manifest failed")
            // Without this the manifest step fell through to the top-level handler,
            // which prints a raw stack trace. The step's output is captured, so
            // show its tail -- the exit code alone says nothing about why -- and
            // all of it under --verbose/--debug.
            process.stderr.write(
                diagnostic({
                    message: `Generating the offline manifest failed: ${error.message}`,
                    scope: "offline manifest",
                }) + (outputMode === "default" ? fencedTail(error.output) : "")
            )
            if (outputMode !== "default") {
                process.stderr.write(verboseOutput({ output: error.output, mode: outputMode, error }))
            }
            process.exit(exitCodeFrom(error))
        }
        manifest.stop("done", "Generated offline manifest")
    }

    printAssetTable(buildOutputPath, configJSON.BUILD_OUTPUT_PATH || "build")

    console.log(`\n${GUTTER}${t.ok(glyph.done)} ${t.bold(`Built in ${duration(Date.now() - startedAt)}`)}`)
    console.log(
        `${GUTTER}  ${t.dim("Run ")}${t.accent("catalyst serve")}${t.dim(" to start the production server")}\n`
    )

    // Setup that leaves a feature silently doing nothing. Printed last, so it
    // is still there when only the end of the output is read (`| tail`).
    reportSetupChecks(appRoot())
}

build().catch((err) => {
    console.error(err)
    process.exit(1)
})
