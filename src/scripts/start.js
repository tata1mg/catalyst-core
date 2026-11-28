import path from "path"
import { spawn } from "child_process"
import { arrayToObject, loaderImportArg, resolveOutputMode } from "./scriptUtils.js"
import { resolveViteToolchainOrExit, TOOLCHAIN_ENV_KEYS } from "../vite/toolchain.js"
import { runStaticPreflightOrExit } from "./preflight.js"
import { fileURLToPath } from "url"
import { dirname } from "path"
import { readFileSync } from "fs"
import { createRequire } from "module"

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

const requireCjs = createRequire(import.meta.url)
const { superviseServer, ensurePortFree } = requireCjs("../cli/devOutput.js")
const { loadAppConfig } = requireCjs("../cli/appConfig.js")

const loaderPath = path.resolve(__dirname, "../../dist/vite/node-loader.mjs")
const preInitPath = path.resolve(__dirname, "preServerInit.js")

/**
 * @description - starts the dev server
 *
 * stdio is piped rather than inherited so this command owns every line it
 * prints. The server child speaks in three unrelated voices -- Node process
 * warnings, Vite notices, and our own banner -- and inheriting stdio meant
 * they interleaved raw, with the banner arriving last and reading as an
 * afterthought.
 */
async function start() {
    // Fail fast on a misconfigured app (missing/invalid config.json, package.json,
    // or moduleAliases) with a coded, doc-linked error before spawning the server.
    runStaticPreflightOrExit()

    const commandLineArguments = process.argv.slice(2)
    const argumentsObject = arrayToObject(commandLineArguments)
    const outputMode = resolveOutputMode(process.argv)
    // Vite 6 unless --vite8 opts this run into Vite 8.
    const vite = resolveViteToolchainOrExit(process.argv)
    const dirname = path.resolve(__dirname, "../../")

    // Read package.json
    const packageJson = JSON.parse(readFileSync(path.join(process.env.PWD, "package.json"), "utf-8"))
    const { name } = packageJson

    const appConfig = loadAppConfig(process.env.PWD || process.cwd())
    await ensurePortFree({
        port: argumentsObject.NODE_SERVER_PORT || appConfig.NODE_SERVER_PORT,
        host: argumentsObject.NODE_SERVER_HOSTNAME || appConfig.NODE_SERVER_HOSTNAME,
        scope: "dev server",
    })

    // The loader goes first: register() only applies to modules imported
    // after it, and preServerInit imports server/index.js, which may use the
    // app's aliases.
    const child = spawn(
        "node",
        ["--import", loaderImportArg(loaderPath), "--import", preInitPath, "./dist/server/expressServer.js"],
        {
            cwd: dirname,
            stdio: ["inherit", "pipe", "pipe"],
            env: {
                ...process.env,
                // Piping the child's stdout makes it a non-TTY, so colour
                // libraries in the child disable themselves and the banner
                // arrives grey. Pass our own terminal's answer down, so the
                // child colours only when there is a real terminal to colour
                // for -- and a redirect to a file still comes out plain.
                ...(process.stdout.isTTY && !process.env.NO_COLOR ? { FORCE_COLOR: "1" } : {}),
                // Tells the server its output is being consumed, so it may
                // fence the banner. Unset when run directly.
                CATALYST_WRAPPED: "1",
                // When the command was run, so "Ready in" counts the whole wait.
                CATALYST_STARTED_AT: String(Math.round(performance.timeOrigin)),
                src_path: process.env.PWD,
                NODE_ENV: "development",
                APPLICATION: name || "catalyst_app",
                CATALYST_OUTPUT_MODE: outputMode,
                ...argumentsObject,
                ...vite.env,
                filterKeys: JSON.stringify([
                    "CATALYST_WRAPPED",
                    "src_path",
                    "NODE_ENV",
                    "APPLICATION",
                    ...Object.keys(argumentsObject),
                    ...TOOLCHAIN_ENV_KEYS,
                ]),
            },
        }
    )

    superviseServer(child, { scope: "dev server", label: "development server" })
}

start()
