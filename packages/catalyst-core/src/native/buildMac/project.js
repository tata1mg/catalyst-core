import fs from "fs"
import path from "path"
import { ensureLocalStateDir } from "../localState.js"
import swiftPackage from "../swiftPackage.js"

const { formatSwiftPackageEntries, formatSwiftProductEntries, mergePackageDependency } = swiftPackage

// The Swift package a Mac build compiles, put together in the app's
// .catalyst/mac folder: the AppKit shell (macnativeWebView), and what it
// shares with the iOS shell. `swift build` keeps its own output there too, so
// the installed catalyst-core is never written to.

/** The iOS shell's files that compile for macOS too, below iosnativeWebView/Sources. */
const SHARED_SOURCES = [
    "CatalystNotifications/LocalNotificationHandler.swift",
    "CatalystNotifications/NotificationChannelManager.swift",
    "Core/Plugins/CatalystPlugin.swift",
    "Core/Plugins/PluginBridge.swift",
    "Core/Utils/DeviceInfoUtils.swift",
    "Core/Utils/MicrophonePermission.swift",
    "Core/Utils/SpeechRecognitionManager.swift",
    "Core/WebView/BridgeJavaScriptInterface.swift",
    "Core/WebView/GoogleSignInOptions.swift",
    "Core/WebView/SplashHTMLView.swift",
    "Core/WebView/SplashView.swift",
    "Core/WebView/SplashViewModel.swift",
    "Core/WebView/WeakScriptMessageHandler.swift",
]

/** Relative path to contents, of every file in a folder. */
function readTree(dir, prefix = "", files = new Map()) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        // What `swift test` leaves behind in a checkout.
        if (entry.name === ".build") continue
        const relative = path.join(prefix, entry.name)
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) readTree(full, relative, files)
        else files.set(relative, fs.readFileSync(full))
    }
    return files
}

/** Make `dir` hold exactly these files. An unchanged file is not touched, so the compiler skips it. */
function syncTree(dir, files) {
    const existing = fs.existsSync(dir) ? readTree(dir) : new Map()
    for (const relative of existing.keys()) {
        if (!files.has(relative)) fs.rmSync(path.join(dir, relative))
    }
    for (const [relative, content] of files) {
        if (existing.get(relative)?.equals(content)) continue
        const target = path.join(dir, relative)
        fs.mkdirSync(path.dirname(target), { recursive: true })
        fs.writeFileSync(target, content)
    }
}

/** The settings only the Mac shell reads. */
function macConfigSwift({ window, titleBar, settingsPath, urlSchemes }, appName, locationEnabled, push) {
    return `// This file is auto-generated. Do not edit.
import Foundation

enum MacConfig {
    static let appName = ${JSON.stringify(appName)}
    static let windowSize = NSSize(width: ${window.width}, height: ${window.height})
    static let windowMinSize = NSSize(width: ${window.minWidth}, height: ${window.minHeight})
    static let titleBarOverlay = ${titleBar === "overlay"}
    static let settingsPath = "${settingsPath}"
    static let urlSchemes: [String] = [${urlSchemes.map((scheme) => `"${scheme}"`).join(", ")}]
    static let locationEnabled = ${locationEnabled}
    static let push = "${push.provider}"
    static let pushEnvironment = "${push.environment}"
    static let pushOff = "${push.off}"
}
`
}

/** The shell's Package.swift with the packages the app's plugins and push need. */
function packageSwift(template, plugins, push) {
    const merged = new Map()
    plugins.forEach((dependency) => mergePackageDependency(merged, dependency, "plugin manifests", "Mac"))
    push.forEach((dependency) => mergePackageDependency(merged, dependency, "push", "Mac"))
    const dependencies = [...merged.values()]
    const insert = (text, marker, lines) => {
        if (!text.includes(marker)) throw new Error(`The Mac shell's Package.swift has no "${marker.trim()}"`)
        return text.replace(marker, () => lines.map((line) => `${line},\n`).join(""))
    }
    return insert(
        insert(template, "        // plugin packages\n", formatSwiftPackageEntries(dependencies)),
        "                // plugin products\n",
        formatSwiftProductEntries(dependencies)
    )
}

/**
 * @param {object} options
 * @param {string} options.appRoot
 * @param {string} options.nativeRoot - src/native of the installed catalyst-core
 * @param {ReturnType<import("./config.js").resolveMacConfig>} options.mac
 * @param {string} options.appName
 * @param {boolean} [options.locationEnabled]
 * @param {ReturnType<import("./push.js").resolveMacPush>} options.push
 * @param {(projectDir: string) => Promise<void>} options.generateConstants - writes ConfigConstants.swift below projectDir, as in an iOS project
 * @param {(projectDir: string) => ReturnType<import("../pluginComposerIos.js").composeMacPlugins>} options.composePlugins - writes the plugins' Swift below projectDir, as in an iOS project
 * @returns {Promise<{ project: string, plugins: object }>} the package folder, and what the plugins add to the .app
 */
async function writeMacProject({
    appRoot,
    nativeRoot,
    mac,
    appName,
    locationEnabled = false,
    push,
    generateConstants,
    composePlugins,
}) {
    const root = path.join(ensureLocalStateDir(appRoot), "mac")
    const ios = path.join(nativeRoot, "iosnativeWebView")

    // The generator writes into a folder of its own; its files are compared
    // with the last build's like the rest.
    const generated = path.join(root, "generated")
    await generateConstants(generated)
    const plugins = composePlugins(generated)

    const shell = readTree(path.join(nativeRoot, "macnativeWebView"))
    for (const file of SHARED_SOURCES) {
        shell.set(
            path.join("Sources/MacShell/Shared", path.basename(file)),
            fs.readFileSync(path.join(ios, "Sources", file))
        )
    }
    for (const [file, content] of readTree(path.join(generated, "Sources/Core/Plugins"))) {
        shell.set(path.join("Sources/MacShell/Plugins", file), content)
    }
    shell.set(
        "Package.swift",
        Buffer.from(
            packageSwift(shell.get("Package.swift").toString(), plugins.dependencies, push.dependencies)
        )
    )
    shell.set(
        "Sources/MacShell/MacConfig.swift",
        Buffer.from(macConfigSwift(mac, appName, locationEnabled, push))
    )
    for (const [file, content] of readTree(path.join(ios, "CoreLogic"))) {
        shell.set(path.join("CoreLogic", file), content)
    }
    for (const [file, content] of readTree(path.join(generated, "CoreLogic"))) {
        shell.set(path.join("CoreLogic", file), content)
    }

    const project = path.join(root, "MacShell")
    syncTree(project, shell)
    return { project, plugins }
}

export { SHARED_SOURCES, macConfigSwift, syncTree, writeMacProject }
