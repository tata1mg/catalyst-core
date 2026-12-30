import { execFileSync, spawnSync } from "child_process"
import fs from "fs"
import path from "path"
import createIosConfigPhase from "../buildIos/config.js"
import { resolvePluginConfig } from "../internalPluginUtils.js"
import { resolveNativeConfig } from "../nativeConfig.js"
import { composeMacPlugins } from "../pluginComposerIos.js"
import { assertReleaseFolderFree, DEFAULT_VERSION_NAME, ensureBuildOutputIgnore } from "../releaseOutput.js"
import { nativeError, runInteractiveCommand } from "../utils.js"
import { MIN_MACOS, macOutputDir, macProductName, quitRunningApp, writeApp } from "./app.js"
import { AD_HOC_IDENTITY, resolveMacConfig } from "./config.js"
import { writeMacProject } from "./project.js"
import { resolveMacPush } from "./push.js"

// The Mac app: an AppKit window with a WKWebView (../macnativeWebView) and the
// bridge of the iOS shell. It is compiled with `swift build`, so there is no
// Xcode project, team or profile.

/** The steps of `catalyst buildApp:mac`. */
const MAC_BUILD_STEPS = {
    toolchain: "Check the Swift tools",
    server: "Start dev server",
    config: "Generate build configuration",
    build: "Build Mac app",
    sign: "Package and sign the app",
    launch: "Launch application",
}

/** The architectures of a release. A debug build is for this Mac only. */
const RELEASE_ARCHS = ["arm64", "x86_64"]

/** Swift from Xcode or from the Command Line Tools, licence accepted. Returns its version. */
function assertSwift({ platform = process.platform, spawn = spawnSync } = {}) {
    if (platform !== "darwin") throw nativeError("MAC-002", "This machine does not run macOS")
    const { status, stdout, stderr, error } = spawn("xcrun", ["swift", "--version"], { encoding: "utf8" })
    if (error || status !== 0) {
        throw nativeError(
            "MAC-002",
            String(stderr || error?.message || "swift did not start")
                .trim()
                .split("\n")[0]
        )
    }
    return /Swift version (\S+)/.exec(stdout)?.[1] || "unknown"
}

/**
 * @param {object} config - the parsed config.json
 * @param {object} options
 * @param {boolean} [options.release]
 * @param {string} [options.url]
 * @param {string} options.appRoot
 * @param {string} options.nativeRoot
 * @param {object} options.progress - a TerminalProgress over MAC_BUILD_STEPS
 */
function createMacBuild(config, { release: releaseFlag, url, appRoot, nativeRoot, progress }) {
    const log = (message, type) => progress.log(message, type)

    // Every setting is checked here, before anything is compiled.
    const mac = resolveMacConfig(config.WEBVIEW_CONFIG?.mac)
    const resolved = resolveNativeConfig("mac", { release: releaseFlag, url, config, cwd: appRoot, log })
    // The shell reads the config in memory; the temp copy is for Gradle.
    resolved.cleanup()
    const { WEBVIEW_CONFIG, release, startUrl, usesDevServer, version } = resolved
    const { location } = WEBVIEW_CONFIG
    const notifications = Boolean(WEBVIEW_CONFIG.notifications?.enabled)
    const push = resolveMacPush({ appRoot, appId: resolved.appId, mac, notifications })
    const appName = resolved.appName || "Catalyst App"
    const productName = macProductName(appName)
    const outDir = macOutputDir(appRoot, { release, version })
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - macProductName removes path separators.
    const appPath = path.join(outDir, `${productName}.app`)
    if (release) assertReleaseFolderFree(outDir, [".app"])

    const generateConstants = (projectDir) =>
        createIosConfigPhase({
            WEBVIEW_CONFIG,
            iosConfig: WEBVIEW_CONFIG.ios,
            PROJECT_DIR: projectDir,
            PUBLIC_PATH: path.join(appRoot, "public"),
            url: startUrl.replace(/\/$/, ""),
            progress,
        }).generateConfigConstants()

    const composePlugins = (projectPath) => {
        const plugins = composeMacPlugins({
            corePluginsRoot: path.join(nativeRoot, "internal-plugins"),
            projectPath,
            pluginConfig: resolvePluginConfig(WEBVIEW_CONFIG),
            log,
        })
        if (plugins.unsupported.length) {
            log(
                `No Mac version of ${plugins.unsupported.join(", ")}: its commands fail in the Mac app`,
                "warning"
            )
        }
        return plugins
    }

    /** Compile for this Mac, or for one architecture, and return the executable. */
    async function compile(project, arch = "") {
        const args = [
            "swift",
            "build",
            "--package-path",
            project,
            "--scratch-path",
            // One folder per architecture: SwiftPM may write both to the same path.
            path.join(path.dirname(project), "build", arch || "debug"),
            "--configuration",
            release ? "release" : "debug",
            ...(arch ? ["--triple", `${arch}-apple-macosx${MIN_MACOS}`] : []),
        ]
        await runInteractiveCommand(
            "xcrun",
            args,
            {},
            { onLine: (line) => progress.status(line.trim().slice(0, 80)) }
        )
        const bin = execFileSync("xcrun", [...args, "--show-bin-path"], { encoding: "utf8" }).trim()
        return path.join(bin, "MacShell")
    }

    async function build() {
        // generateConfigConstants starts and completes the config step.
        const { project, plugins } = await writeMacProject({
            appRoot,
            nativeRoot,
            mac,
            appName,
            locationEnabled: Boolean(location?.enabled),
            push,
            generateConstants,
            composePlugins,
        })
        const workDir = path.dirname(project)

        progress.start("build")
        let executable
        if (release) {
            const slices = await Promise.all(RELEASE_ARCHS.map((arch) => compile(project, arch)))
            executable = path.join(workDir, "MacShell-universal")
            execFileSync("xcrun", ["lipo", "-create", ...slices, "-output", executable])
        } else {
            executable = await compile(project)
        }
        progress.complete("build")

        progress.start("sign")
        ensureBuildOutputIgnore(outDir, appRoot)
        fs.mkdirSync(outDir, { recursive: true })
        if (!release) await quitRunningApp(appPath)
        writeApp(appPath, {
            executable,
            publicPath: path.join(appRoot, "public"),
            workDir,
            identity: mac.signingIdentity,
            plugins,
            push,
            app: {
                appId: resolved.appId,
                appName,
                version: { marketing: marketingVersion(version), build: version.buildNumber },
                localHttp: startUrl.startsWith("http:"),
                release,
                urlSchemes: mac.urlSchemes,
                location: location?.enabled ? location : null,
            },
        })
        progress.complete("sign")

        if (!release) {
            progress.start("launch")
            execFileSync("open", [appPath])
            progress.complete("launch")
        }
        return appPath
    }

    function summarize() {
        const signing =
            mac.signingIdentity === AD_HOC_IDENTITY ? "ad hoc, runs on this Mac" : mac.signingIdentity
        progress.printTreeContent(
            "Build",
            [
                `app        ${path.relative(appRoot, appPath)}`,
                `version    ${version.versionName || DEFAULT_VERSION_NAME} (${version.buildNumber})`,
                `signing    ${signing}`,
                `loads      ${startUrl}`,
                ...(notifications
                    ? [
                          `push       ${push.provider ? `${push.provider}, ${push.environment}` : `off, ${push.off}`}`,
                      ]
                    : []),
            ].map((text) => ({ text, color: "gray" }))
        )
        if (release) {
            const next =
                "Drag it into Applications. Another Mac needs a Developer ID signature and notarization"
            return progress.summary("Built the Mac app", next)
        }
        return progress.summary(
            "Opened the Mac app",
            usesDevServer ? "Edit your code; the app reloads from the dev server" : "Open the app"
        )
    }

    return { build, summarize, usesDevServer, appPath }
}

/** CFBundleShortVersionString holds one to three numbers: "2.5.0-beta.1" becomes "2.5.0". */
function marketingVersion({ versionName }) {
    return /^\d+(?:\.\d+){0,2}/.exec(String(versionName || ""))?.[0] || DEFAULT_VERSION_NAME
}

export { MAC_BUILD_STEPS, assertSwift, createMacBuild }
