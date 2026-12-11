import path from "path"
import { spawn } from "child_process"
import { arrayToObject, loaderImportArg, resolveOutputMode, getDebugEnvInfo } from "./scriptUtils.js"
import { fileURLToPath } from "url"
import { dirname } from "path"
import { readFileSync, readdirSync, existsSync, rmSync } from "fs"
import { gzipSync } from "zlib"
import { createRequire } from "module"
import { getDocUrl, ERROR_CODES } from "../errors/index.js"
import { runStaticPreflightOrExit, writeBuildInfo } from "./preflight.js"
import {
    viteBinPath as toolchainViteBinPath,
    resolveViteToolchainOrExit,
    TOOLCHAIN_ENV_KEYS,
} from "../vite/toolchain.js"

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
const loaderPath = path.resolve(__dirname, "../../dist/vite/node-loader.mjs")

// A missing or malformed config used to throw a raw ENOENT/SyntaxError stack at
// module load, before any output at all. Note the "utf-8" was being passed as
// JSON.parse's reviver argument, not as the read encoding.
const configJSON = loadAppConfig(process.env.PWD || process.cwd())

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
    return String(text).split(`${cwd}/`).join("")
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

function reportBundleFailures(failures, cwd, mode = "default", bundler = "rollup") {
    // Every bundle failure is the registry's upstream wrapper: its code and
    // docs head each block, as they did before the extracted-error view.
    const code = ERROR_CODES.BUNDLE_UPSTREAM_ERROR
    const docs = getDocUrl(code)
    const byCause = new Map()
    const unrecognised = []

    for (const failure of failures) {
        const found = extractBuildErrors(failure.output, { toolchain: "vite", bundler })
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
        .map((cause) =>
            diagnostic({
                message: shortenPaths(cause.message, cwd),
                details: cause.details ? shortenPaths(cause.details, cwd) : undefined,
                code,
                scope: `${cause.bundles.join(" + ")} bundle`,
                // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - cause.file is a build-tool diagnostic path, only used to display a location.
                file: cause.file ? path.resolve(cwd, cause.file.replace(/^(\.\.\/)+/, "")) : undefined,
                line: cause.line,
                // esbuild reports columns 0-based; the frame's caret is 1-based.
                // Rolldown (opt-in Vite 8) code frames are already 1-based.
                column: cause.column != null ? cause.column + (bundler === "rolldown" ? 0 : 1) : undefined,
                hint: hintFor(cause.message)?.hint,
                docs,
                cwd,
            })
        )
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
    // Vite 6 unless --vite8 opts this build into Vite 8.
    const vite = resolveViteToolchainOrExit(process.argv)
    const bundler = vite.major === 8 ? "rolldown" : "rollup"

    // Read package.json
    const packageJson = JSON.parse(readFileSync(path.join(process.env.PWD, "package.json"), "utf-8"))
    const { name } = packageJson

    process.stdout.write(header("catalyst build", vite.major === 8 ? "production, vite 8" : "production"))

    const buildOutputPath = path.join(process.env.PWD, configJSON.BUILD_OUTPUT_PATH || "build")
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
        src_path: process.env.PWD,
        NODE_ENV: "production",
        VITE_BUILD_MODE: "true",
        APPLICATION: name || "catalyst_app",
        NODE_OPTIONS: `--import ${loaderImportArg(loaderPath)}`,
        CATALYST_OUTPUT_MODE: outputMode,
        ...argumentsObject,
        ...vite.env,
        filterKeys: JSON.stringify([
            "src_path",
            "NODE_ENV",
            "VITE_BUILD_MODE",
            "APPLICATION",
            ...Object.keys(argumentsObject),
            ...TOOLCHAIN_ENV_KEYS,
        ]),
    }

    // A KEY=value argument replaces the environment's value, NODE_OPTIONS
    // included, and with it the loader registration above. Without the loader a
    // Vite 8 run hands its plugins catalyst-core's Vite 6, so under --vite8 the
    // options they gave are kept, after the registration: an --import preload of
    // theirs then runs through the loader too. The value is read from the
    // argument as typed, because arrayToObject stops at a second "=" and the
    // usual value, --max-old-space-size=4096, has one.
    const nodeOptionsArgument = commandLineArguments.findLast((argument) =>
        argument.startsWith("NODE_OPTIONS=")
    )
    if (vite.major === 8 && nodeOptionsArgument !== undefined) {
        baseEnv.NODE_OPTIONS =
            `--import ${loaderImportArg(loaderPath)} ${nodeOptionsArgument.slice("NODE_OPTIONS=".length)}`.trimEnd()
    }

    const viteBin = vite.major === 8 ? toolchainViteBinPath(vite.env) : viteBinPath
    // Vite 8 imports the config files natively (see viteConfigLoaderOptions in toolchain.js).
    const configLoaderArgs = vite.major === 8 ? ["--configLoader", "native"] : []
    const serverBuildArgs = [
        viteBin,
        "build",
        "--config",
        "./dist/vite/vite.config.server.js",
        "--ssr",
        ...configLoaderArgs,
    ]
    const clientBuildArgs = [
        viteBin,
        "build",
        "--config",
        "./dist/vite/vite.config.client.js",
        ...configLoaderArgs,
    ]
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
        process.stderr.write(reportBundleFailures(failures, process.env.PWD, outputMode, bundler))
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
        .flatMap((result) => bundleWarnings(result.value.output, result.value.label, { bundler }))

    bundling.stop("done", "Built client and server bundles")
    // Warnings belong to the step that produced them, beneath it.
    for (const warning of warnings) {
        console.log(`${GUTTER}${t.dim(glyph.pipe)} ${t.warn(glyph.warn)} ${t.dim(warning)}`)
    }

    // Lets `serve` refuse a build that no longer matches config/config.json.
    writeBuildInfo(process.env.PWD, configJSON, argumentsObject)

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
                ["./dist/scripts/generateOfflineManifest.js"],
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
}

build().catch((err) => {
    console.error(err)
    process.exit(1)
})
