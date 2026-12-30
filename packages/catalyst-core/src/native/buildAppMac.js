const { MAC_BUILD_STEPS, assertSwift, createMacBuild } = require("./buildMac/index.js")
const { formatBuildError, resolveOutputMode } = require("./buildErrorFormat.js")
const { buildFailure } = require("../cli/diagnostic.js")
const { loadAppConfig } = require("../cli/appConfig.js")
const { askReleaseConfig, ensureDevServer, migrateLanAddresses } = require("./setupServer.js")
const { isInteractive, parseNativeArgs } = require("./utils.js")
const TerminalProgress = require("./terminalProgress.js").default

// `catalyst buildApp:mac`. A debug build loads the dev server and opens;
// --release writes an app that loads WEBVIEW_CONFIG.url.

/** A coded error (MAC-*, NATIVE-*) is our own; anything else is the toolchain's. */
const reportCode = (error) => (/^(MAC|NATIVE)-\d{3}$/.test(error?.code) ? error.code : "MAC-000")

async function main() {
    const cwd = process.cwd()
    const progress = new TerminalProgress(MAC_BUILD_STEPS, "catalyst buildApp", { subject: "mac" })
    const log = (message, type) => progress.log(message, type)
    let stage = "Resolving the Mac build"
    try {
        progress.start("toolchain")
        log(`Using Swift ${assertSwift()}`, "info")
        progress.complete("toolchain")

        const flags = parseNativeArgs(process.argv.slice(2))
        if (flags.device) log("--device has no effect on a Mac build", "warning")
        migrateLanAddresses({ cwd, release: flags.release, platform: "mac", log })
        if (flags.release && isInteractive()) {
            await askReleaseConfig("mac", { release: true, url: flags.url, cwd, log })
        }
        const config = loadAppConfig()
        const enabled = Object.entries(config.WEBVIEW_CONFIG?.plugins || {}).filter(([, on]) => on === true)
        if (enabled.length) {
            log(
                `Native plugins are not part of the Mac app: ${enabled.map(([name]) => name).join(", ")}`,
                "warning"
            )
        }
        const mac = createMacBuild(config, { ...flags, appRoot: cwd, nativeRoot: __dirname, progress })

        if (mac.usesDevServer) {
            stage = "Starting the dev server"
            progress.start("server")
            await ensureDevServer({ host: "localhost", cwd, log })
            progress.complete("server")
        }

        stage = "Mac build"
        await mac.build()
        mac.summarize()
    } catch (error) {
        if (progress.currentStep) progress.fail(progress.currentStep.id)
        const code = reportCode(error)
        process.stderr.write(buildFailure({ error, stage, code, cwd }))
        if (resolveOutputMode() !== "default") {
            console.error(
                formatBuildError({ code, category: code.split("-")[0], upstreamName: "Swift", error })
            )
        }
        process.exit(1)
    }
    process.exit(0)
}

main()
