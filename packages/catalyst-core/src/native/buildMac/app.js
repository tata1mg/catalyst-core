import { execFileSync } from "child_process"
import fs from "fs"
import os from "os"
import path from "path"
import { readPngInfo } from "../appIcon.js"
import { BUILD_OUTPUT_DIR, releaseFolderName } from "../releaseOutput.js"
import { nativeError } from "../utils.js"
import { AD_HOC_IDENTITY } from "./config.js"
import { GOOGLE_SERVICES_FILENAME } from "./push.js"

// The .app around the compiled shell: a folder with an Info.plist, an icon and
// a signature. Xcode is not needed for any of it.

const MIN_MACOS = "14.0"

/** The words of the iOS app (buildIos/config.js). */
const DEFAULT_LOCATION_USAGE_DESCRIPTION = "This app needs your location to provide location-based services"

/** The sizes of a Mac icon, in points; each also at twice the size. */
const ICON_SIZES = [16, 32, 128, 256, 512]

/**
 * The app's name in Finder and in Activity Monitor, and what the menu bar
 * calls it: its name without what a file name cannot hold.
 */
function macProductName(appName) {
    const safe = String(appName || "")
        .replace(/[/:\\"\p{Cc}]+/gu, "-")
        .replace(/^\.+/, "")
        .trim()
    return safe || "Catalyst App"
}

/**
 * @param {{ appId: string, appName: string, version: { marketing: string, build: string|number }, localHttp: boolean, release: boolean, icon: boolean, urlSchemes?: string[], location?: { usageDescription?: string }|null }} app
 */
function infoPlist({ appId, appName, version, localHttp, release, icon, urlSchemes = [], location = null }) {
    // A debug build loads the dev server and whatever a developer points it
    // at. A release loads plain HTTP only from this Mac or its network, and
    // only when its own address is one (WEBVIEW_CONFIG.allowPrivateHost).
    const transport = release
        ? localHttp && { NSAllowsLocalNetworking: true }
        : { NSAllowsArbitraryLoads: true }
    return {
        CFBundleIdentifier: appId,
        CFBundleName: appName,
        CFBundleDisplayName: appName,
        CFBundleExecutable: macProductName(appName),
        CFBundlePackageType: "APPL",
        CFBundleInfoDictionaryVersion: "6.0",
        CFBundleShortVersionString: version.marketing,
        CFBundleVersion: String(version.build),
        ...(icon ? { CFBundleIconFile: "AppIcon" } : {}),
        LSMinimumSystemVersion: MIN_MACOS,
        NSHighResolutionCapable: true,
        NSPrincipalClass: "NSApplication",
        ...(transport ? { NSAppTransportSecurity: transport } : {}),
        // The words of the iOS app (buildIos/config.js).
        NSCameraUsageDescription: "This app requires camera access to capture images",
        NSMicrophoneUsageDescription: "This app uses the microphone when a page asks to record audio",
        NSSpeechRecognitionUsageDescription:
            "This app uses speech recognition to turn what you say into text on your device",
        ...(location
            ? {
                  NSLocationWhenInUseUsageDescription:
                      location.usageDescription || DEFAULT_LOCATION_USAGE_DESCRIPTION,
              }
            : {}),
        ...(urlSchemes.length
            ? { CFBundleURLTypes: [{ CFBundleURLName: appId, CFBundleURLSchemes: urlSchemes }] }
            : {}),
    }
}

/** What the hardened runtime asks for. None of these needs a provisioning profile. */
const ENTITLEMENTS = {
    "com.apple.security.device.audio-input": true,
    "com.apple.security.device.camera": true,
}

/** What the app's plugins add to a plist. A text the shell sets, such as a usage description, may be replaced. */
function withPlugins(plist, { infoPlist: added = {}, urlSchemes = [] } = {}) {
    const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value)
    const merged = { ...plist }
    for (const [key, value] of Object.entries(added)) {
        merged[key] = isObject(merged[key]) && isObject(value) ? { ...merged[key], ...value } : value
    }
    const types = urlSchemes.map(({ name, schemes }) => ({
        CFBundleURLName: name,
        CFBundleURLSchemes: schemes,
    }))
    if (types.length) merged.CFBundleURLTypes = [...(merged.CFBundleURLTypes ?? []), ...types]
    return merged
}

/** What the shared Swift looks for in the app: the splash image and the notification sounds of the iPhone app. */
const IOS_ASSETS = [
    { source: "splashscreen", target: "launchscreen", extensions: ["png", "jpg", "jpeg"] },
    {
        source: "notification-sound-default",
        target: "notification_sound_default",
        extensions: ["caf", "wav", "m4a"],
    },
    {
        source: "notification-sound-urgent",
        target: "notification_sound_urgent",
        extensions: ["caf", "wav", "m4a"],
    },
]

function copyIosAssets(from, to) {
    for (const { source, target, extensions } of IOS_ASSETS) {
        const extension = extensions.find((ext) => fs.existsSync(path.join(from, `${source}.${ext}`)))
        if (extension) {
            fs.copyFileSync(
                path.join(from, `${source}.${extension}`),
                path.join(to, `${target}.${extension}`)
            )
        }
    }
}

function writePlist(file, value) {
    execFileSync("plutil", ["-convert", "xml1", "-o", file, "-"], { input: JSON.stringify(value) })
}

/** public/icon.png as an .icns. False when the app has no icon. */
function writeIcon(source, target) {
    if (!fs.existsSync(source)) return false
    const info = readPngInfo(fs.readFileSync(source))
    if (!info || info.width !== info.height) {
        throw nativeError("MAC-001", "public/icon.png is not a square PNG", {
            hint: "Replace public/icon.png with a square PNG, 1024x1024 or larger.",
        })
    }
    const work = fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-mac-icon-"))
    try {
        const iconset = path.join(work, "AppIcon.iconset")
        fs.mkdirSync(iconset)
        for (const size of ICON_SIZES) {
            for (const [pixels, suffix] of [
                [size, ""],
                [size * 2, "@2x"],
            ]) {
                const out = path.join(iconset, `icon_${size}x${size}${suffix}.png`)
                execFileSync("sips", ["-z", String(pixels), String(pixels), source, "--out", out], {
                    stdio: "pipe",
                })
            }
        }
        execFileSync("iconutil", ["-c", "icns", iconset, "-o", target], { stdio: "pipe" })
    } finally {
        fs.rmSync(work, { recursive: true, force: true })
    }
    return true
}

/** The codesign call for an app. The hardened runtime, which notarization asks for, needs a certificate. */
function codesignArgs(appPath, { identity, entitlements, release }) {
    const certificate =
        identity === AD_HOC_IDENTITY ? [] : ["--options", "runtime", ...(release ? ["--timestamp"] : [])]
    return ["--force", "--sign", identity, ...certificate, "--entitlements", entitlements, appPath]
}

/**
 * Write and sign the .app at appPath from the compiled shell.
 *
 * @param {string} appPath
 * @param {{ executable: string, publicPath: string, workDir: string, identity: string, plugins: object, push: ReturnType<import("./push.js").resolveMacPush>, app: Parameters<typeof infoPlist>[0] }} parts
 */
function writeApp(appPath, { executable, publicPath, workDir, identity, plugins, push, app }) {
    const contents = path.join(appPath, "Contents")
    const resources = path.join(contents, "Resources")
    fs.rmSync(appPath, { recursive: true, force: true })
    fs.mkdirSync(path.join(contents, "MacOS"), { recursive: true })
    fs.mkdirSync(resources)
    fs.copyFileSync(executable, path.join(contents, "MacOS", macProductName(app.appName)))
    const icon = writeIcon(path.join(publicPath, "icon.png"), path.join(resources, "AppIcon.icns"))
    writePlist(path.join(contents, "Info.plist"), {
        ...withPlugins(infoPlist({ ...app, icon }), plugins),
        ...push.infoPlist,
    })
    // Before codesign, which seals it: macOS reads what the app may claim from this file.
    if (push.profile) fs.copyFileSync(push.profile, path.join(contents, "embedded.provisionprofile"))
    if (push.googleServices) {
        fs.copyFileSync(push.googleServices, path.join(resources, GOOGLE_SERVICES_FILENAME))
    }
    const offline = path.join(publicPath, "offline.html")
    if (fs.existsSync(offline)) fs.copyFileSync(offline, path.join(resources, "offline.html"))

    copyIosAssets(path.join(publicPath, "ios"), resources)

    // Where an iOS app has them too: PluginResources/<plugin id>/... in the main bundle.
    for (const { sourcePath, bundleRelativePath } of plugins.resources) {
        // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - the composer keeps bundleRelativePath below PluginResources.
        const target = path.join(resources, bundleRelativePath)
        fs.mkdirSync(path.dirname(target), { recursive: true })
        fs.copyFileSync(sourcePath, target)
    }

    const entitlements = path.join(workDir, "MacShell.entitlements")
    writePlist(entitlements, {
        ...ENTITLEMENTS,
        ...(app.location ? { "com.apple.security.personal-information.location": true } : {}),
        ...plugins.entitlements,
        ...push.entitlements,
    })
    try {
        execFileSync("codesign", codesignArgs(appPath, { identity, entitlements, release: app.release }), {
            encoding: "utf8",
            stdio: "pipe",
        })
    } catch (error) {
        throw Object.assign(new Error(`codesign could not sign the app as "${identity}"`), {
            output: String(error.stderr || error.message),
        })
    }
}

/** build-output/mac/debug, or build-output/mac/<version>-<build> for a release. */
function macOutputDir(appRoot, { release, version }) {
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - appRoot is the local app; the folder name is sanitised.
    return path.resolve(appRoot, BUILD_OUTPUT_DIR, "mac", release ? releaseFolderName(version) : "debug")
}

/** Pids of the processes running from inside an app bundle, from `ps -axo pid=,comm=`. */
function pidsRunningFrom(appPath, psOutput) {
    return psOutput
        .split("\n")
        .map((line) => /^\s*(\d+)\s+(.*)$/.exec(line))
        .filter((match) => match && match[2].startsWith(`${appPath}/`))
        .map((match) => Number(match[1]))
}

/** Quit the copy of the app an earlier debug build launched, so the new one can take its place. */
async function quitRunningApp(
    appPath,
    {
        listProcesses = () => execFileSync("ps", ["-axo", "pid=,comm="], { encoding: "utf8" }),
        tries = 50,
    } = {}
) {
    for (let attempt = 0; attempt < tries; attempt++) {
        const pids = pidsRunningFrom(appPath, listProcesses())
        if (!pids.length) return
        for (const pid of pids) {
            try {
                if (attempt === 0) process.kill(pid, "SIGTERM")
            } catch (error) {
                if (error.code !== "ESRCH") throw error
            }
        }
        await new Promise((resolve) => setTimeout(resolve, 100))
    }
    throw new Error(`${path.basename(appPath)} is still running. Quit it and build again.`)
}

export {
    MIN_MACOS,
    codesignArgs,
    infoPlist,
    macOutputDir,
    macProductName,
    pidsRunningFrom,
    quitRunningApp,
    withPlugins,
    writeApp,
}
