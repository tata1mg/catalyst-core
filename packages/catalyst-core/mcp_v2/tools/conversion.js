"use strict"
const fs = require("fs")
const path = require("path")
const {
    makeProjectHelpers,
    versionOlderThan,
    catalystGeneration,
    inspectWebBridgeInit,
    WEBBRIDGE_INIT_SNIPPET,
    VITE_RUNTIME_VERSION,
    SINGLE_APP_ICON_MIN_VERSION,
    checkSingleAppIcon,
    hasAndroidSizedIcons,
    hasIosSizedIcons,
} = require("../lib/helpers")

// Tasks that require a minimum catalyst-core version.
// Key = task ID, value = { minVersion, reason, upgradeNote }
const VERSION_GATES = {
    T7b_NATIVE_SCRIPTS: {
        minVersion: "0.0.3-canary.7",
        reason: "Native build scripts (buildApp:android, buildApp:ios, setupEmulator:*) were added in 0.0.3-canary.7. The one-step scripts (android, ios, android:release, ios:release) need catalyst-core 1.2.0 or later.",
        upgradeNote:
            "Update catalyst-core to 1.2.0 or later and run npm install, then add the android, ios, android:release and ios:release scripts.",
    },
    T8_CLIENT_ENTRY: {
        minVersion: "0.1.0-canary.1",
        reason: "WebBridge and the universal client entry pattern (WebBridge.init() + clientRouter) require canary.1+.",
        upgradeNote:
            "Update catalyst-core to ^0.1.0-canary.1 or later and run npm install. Also ensure client/index.js follows the new template pattern.",
    },
}

// From catalyst-core 1.2.0, `npm run android` / `npm run ios` set up the
// toolchain (after asking), start the dev server and run the app, and the
// :release scripts build the signed store files. Exact lines from the
// create-catalyst-app templates.
const ONE_STEP_NATIVE_SCRIPTS = {
    android: "catalyst buildApp:android",
    ios: "catalyst buildApp:ios",
    "android:release": "catalyst buildApp:android --release",
    "ios:release": "catalyst buildApp:ios --release",
}
const ONE_STEP_NATIVE_MIN_VERSION = "1.2.0"
// From 1.3.3 a plain <input type="file"> opens the system picker on Android too.
const FILE_INPUT_MIN_VERSION = "1.3.3"
// Before 1.2.0: build with buildApp:<platform>, set up with setupEmulator:<platform>.
const LEGACY_NATIVE_SCRIPTS = [
    "buildApp",
    "buildApp:ios",
    "buildApp:android",
    "setupEmulator",
    "setupEmulator:ios",
    "setupEmulator:android",
]

/** True when the installed catalyst-core has the one-step native scripts (1.2.0+, canaries included). */
function hasOneStepNativeScripts(installedVersion) {
    return Boolean(installedVersion) && !versionOlderThan(installedVersion, ONE_STEP_NATIVE_MIN_VERSION)
}

/**
 * What WEBVIEW_CONFIG still needs on 1.2.0+: appId (unless the platform key
 * sets it) and appName, plus an iOS-valid bundle id. Mirrors appIdSource /
 * appIdProblem in src/native/nativeConfig.js. url is not required: without
 * it a release builds its start URL from LOCAL_IP, port and useHttps (or
 * --url), so `noUrl` is advice, not a gap.
 */
function missingAppIdentity(webviewConfig, platform) {
    const wv = webviewConfig || {}
    const block = (wv[platform] && typeof wv[platform] === "object" && wv[platform]) || {}
    const keys = platform === "android" ? ["packageName"] : ["bundleIdentifier", "appBundleId"]
    const set = (value) => typeof value === "string" && value.trim()
    const platformKey = keys.find((key) => set(block[key]))
    const appId = platformKey ? block[platformKey].trim() : set(wv.appId) ? wv.appId.trim() : null
    const missing = []
    if (!appId) missing.push("appId")
    if (!set(wv.appName) && !set(block.appName)) missing.push("appName")
    const noUrl = !set(wv.url)
    const invalidIosId = platform === "ios" && appId && !/^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(appId)
    return { missing, appId, invalidIosId, noUrl }
}

// Advice for a 1.2.0+ app with no WEBVIEW_CONFIG.url; not a gap.
const NO_URL_NOTE =
    "WEBVIEW_CONFIG.url is not set. A release then uses LOCAL_IP, port and useHttps (or --url), and in a terminal asks for the website when that host is local or private. Set url to the deployed https:// origin to make releases explicit."

let _projectInfo
let _conversionTasks

function init(projectInfo, conversionTasks) {
    _projectInfo = projectInfo
    _conversionTasks = conversionTasks
}

// ── get_conversion_status ────────────────────────────────────────────────────

function handle_get_conversion_status({ project_path, include_not_applicable = false } = {}) {
    const root = project_path || _projectInfo.dir
    const { fileExists, readJson, readText, grepSrc } = makeProjectHelpers(root)

    // ── Version gate: read installed catalyst-core version ────────────────────
    const installedVersion = _projectInfo.installedVersion || null
    const generation = catalystGeneration(installedVersion)

    // ── Load project state once ────────────────────────────────────────────────
    const config = readJson("config/config.json")
    const webviewConfig = config && config.WEBVIEW_CONFIG ? config.WEBVIEW_CONFIG : null
    const pkg = readJson("package.json") || _projectInfo.pkg
    const allDeps = { ...pkg.dependencies, ...pkg.devDependencies }

    // ── Per-task detectors (3-step model) ─────────────────────────────────────
    //
    /** T13/T14 on 1.2.0+: public/icon.png, unless the platform's sized icons replace it. Null before 1.2.0. */
    function singleIconStatus(p) {
        if (installedVersion && versionOlderThan(installedVersion, SINGLE_APP_ICON_MIN_VERSION)) return null
        const sized = p === "android" ? hasAndroidSizedIcons(root) : hasIosSizedIcons(root)
        if (sized) return null
        const single = checkSingleAppIcon(root)
        const code = p === "android" ? "ANDROID-010" : "IOS-005"
        if (!single)
            return {
                status: "gap",
                native_risk: `No app icon, so the ${p === "android" ? "Android" : "iOS"} build uses the Catalyst placeholder.`,
                reason: "public/icon.png not found. Add a square PNG of at least 1024x1024 pixels with no transparency; both platforms build their icons from it.",
            }
        if (single.problem)
            return {
                status: "gap",
                native_risk: `public/icon.png ${single.problem}, so the build fails with ${code}.`,
                reason: `public/icon.png ${single.problem}`,
            }
        if (p === "ios" && single.info.hasAlpha)
            return {
                status: "gap",
                native_risk:
                    "public/icon.png has an alpha channel. Debug builds only warn, but an iOS release fails with IOS-006 (the App Store rejects transparent icons).",
                reason: "public/icon.png has transparency; flatten it onto a solid background",
            }
        return { status: "completed" }
    }

    function legacyAndroidIconStatus() {
        const required = ["mdpi", "hdpi", "xhdpi", "xxhdpi", "xxxhdpi"].map(
            (d) => `public/android/appIcons/icon-${d}.png`
        )
        const missing = required.filter((f) => !fileExists(f))
        if (missing.length)
            return {
                status: "gap",
                native_risk:
                    "Missing Android icon densities — build will fall back to bundled catalyst icon. Expected naming: icon-mdpi.png, icon-hdpi.png, icon-xhdpi.png, icon-xxhdpi.png, icon-xxxhdpi.png inside public/android/appIcons/. On catalyst-core 1.2.0+ one public/icon.png is enough.",
                reason: `Missing Android icons: ${missing.join(", ")}`,
            }
        return { status: "completed" }
    }

    function legacyIosIconStatus() {
        const required = [
            "icon-20x20-2x",
            "icon-20x20-3x",
            "icon-29x29-2x",
            "icon-29x29-3x",
            "icon-40x40-2x",
            "icon-40x40-3x",
            "icon-60x60-2x",
            "icon-60x60-3x",
            "icon-1024x1024-1x",
        ].map((name) => `public/ios/appIcons/${name}.png`)
        const missing = required.filter((f) => !fileExists(f))
        if (missing.length)
            return {
                status: "gap",
                native_risk:
                    "Missing iOS icon sizes — Xcode build may fail or App Store submission will be rejected. Expected naming: icon-{WxH}-{scale}.png e.g. icon-60x60-3x.png inside public/ios/appIcons/. On catalyst-core 1.2.0+ one public/icon.png is enough.",
                reason: `Missing iOS icons: ${missing.join(", ")}`,
            }
        return { status: "completed" }
    }

    // Each detector returns one of:
    //   { status: 'completed', note? }
    //   { status: 'gap',            native_risk, reason, files? }
    //   { status: 'needs_review',   native_risk, reason, review_context }
    //   { status: 'not_applicable', reason }
    //   { status: 'blocked',        blocked_by }
    //
    // Step 1 — feature_present:  is this web feature used at all?
    // Step 2 — risk_assessment:  what's the usage pattern? (derives native_risk from code)
    // Step 3 — mitigation_check: is the risk already handled?

    const detectors = {
        // ── Tier 1: Critical (always applicable — these are structural) ──────────

        T1_CONFIG: () => {
            if (!config)
                return {
                    status: "gap",
                    native_risk: "App will not start — catalyst-core requires config/config.json at boot.",
                    reason: "config/config.json not found",
                }
            // What catalyst start/build/serve refuse to start without, plus
            // WEBVIEW_CONFIG for native builds. API_URL is the app's own key.
            const missing = [
                "NODE_SERVER_HOSTNAME",
                "NODE_SERVER_PORT",
                "BUILD_OUTPUT_PATH",
                "PUBLIC_STATIC_ASSET_PATH",
                "PUBLIC_STATIC_ASSET_URL",
                "CLIENT_ENV_VARIABLES",
                "WEBVIEW_CONFIG",
            ].filter((k) => config[k] === undefined)
            if (missing.length)
                return {
                    status: "gap",
                    native_risk: `Missing required fields will cause build or runtime failures: ${missing.join(", ")}.`,
                    reason: `Missing fields: ${missing.join(", ")}`,
                }
            return { status: "completed" }
        },

        T2_ROUTER_DEP: () => {
            if (generation === "unknown")
                return {
                    status: "needs_review",
                    native_risk: "Router ownership differs between Catalyst 0.2.x and 0.3.x.",
                    reason: `Unable to determine the installed catalyst-core version. Confirm whether the target is legacy 0.2.x or current ${VITE_RUNTIME_VERSION}+ before changing router dependencies.`,
                    review_context: {
                        question: "Which catalyst-core version is this project targeting?",
                        what_correct_looks_like:
                            "0.2.x uses @tata1mg/router; 0.3.x removes it and imports router APIs from catalyst-core; 1.0.0+ imports router names from react-router.",
                        what_gap_looks_like:
                            "Router dependencies and imports are mixed across runtime generations.",
                    },
                }
            if (generation === "legacy") {
                if (!allDeps["@tata1mg/router"])
                    return {
                        status: "gap",
                        native_risk: "Catalyst 0.2.x requires its external router package for SSR routing.",
                        reason: "Legacy Catalyst detected but @tata1mg/router is missing",
                    }
                return { status: "completed", note: "Legacy 0.2.x external router dependency detected." }
            }
            if (allDeps["@tata1mg/router"])
                return {
                    status: "gap",
                    native_risk:
                        "Catalyst 0.3.x owns the router implementation. Keeping @tata1mg/router can install a second routing runtime and produce incompatible React elements.",
                    reason: "Remove @tata1mg/router and import router APIs from catalyst-core on 0.3.x, or from react-router on 1.0.0+",
                }
            return { status: "completed", note: "Current 0.3.x integrated router contract detected." }
        },

        T3_ROUTES_FILE: () => {
            const text = readText("src/js/routes/index.js")
            if (!text)
                return {
                    status: "gap",
                    native_risk:
                        "catalyst-core expects a static route array for SSR. Without it, server-side rendering fails and native app shell cannot hydrate.",
                    reason: "src/js/routes/index.js not found",
                }
            const hasArray =
                /const\s+\w+\s*=\s*\[[\s\S]*?\]\s*\n[\s\S]*export default\s+\w+|export default\s*\[|module\.exports\s*=\s*\[/.test(
                    text
                )
            if (!hasArray)
                return {
                    status: "gap",
                    native_risk:
                        "Route file exists but no route array found — RouterDataProvider cannot build the route tree.",
                    reason: "src/js/routes/index.js exists but does not export a route array",
                }
            return { status: "completed" }
        },

        T2b_RUNTIME_DEPS: () => {
            if (generation !== "current")
                return {
                    status: generation === "legacy" ? "completed" : "needs_review",
                    reason:
                        generation === "legacy"
                            ? "Legacy 0.2.x dependency contract retained."
                            : "Catalyst version is unknown; do not change React versions until the target is confirmed.",
                    native_risk:
                        generation === "unknown"
                            ? "Applying React 19 requirements to an unknown Catalyst runtime can break SSR."
                            : undefined,
                    review_context:
                        generation === "unknown"
                            ? { question: "Is this project staying on 0.2.x or targeting 0.3.x?" }
                            : undefined,
                }
            const invalid = []
            if (allDeps.react !== "19.0.0") invalid.push(`react=${allDeps.react || "missing"}`)
            if (allDeps["react-dom"] !== "19.0.0")
                invalid.push(`react-dom=${allDeps["react-dom"] || "missing"}`)
            if (allDeps["@loadable/component"]) invalid.push("@loadable/component is installed")
            if (invalid.length)
                return {
                    status: "gap",
                    native_risk:
                        "Mixed React or legacy loadable runtimes can cause invalid React child, hook, or hydration failures.",
                    reason: invalid.join(", "),
                }
            return { status: "completed" }
        },

        T4_DATA_FETCHING: () => {
            const useEffectFiles = grepSrc(
                /useEffect.*fetch|useEffect.*axios|useEffect.*\.get\(|useEffect.*\.post\(/
            )
            const fetcherFiles = grepSrc(/\.serverFetcher\s*=|\.clientFetcher\s*=/)
            if (useEffectFiles.length === 0) return { status: "completed" }
            return {
                status: "needs_review",
                native_risk:
                    "useEffect+fetch for page data works on web but breaks SSR hydration in catalyst-core. Native app will have blank pages or hydration mismatches on first load.",
                reason: `${useEffectFiles.length} file(s) with useEffect+fetch patterns. Review: are these unconverted page-level data loads or legitimate side effects?`,
                review_context: {
                    question:
                        "Do the files using useEffect for data fetching represent unconverted page-level data loading, or are they legitimate non-page effects (timers, subscriptions, animations)?",
                    what_correct_looks_like:
                        "Page components have .serverFetcher or .clientFetcher static functions attached. useEffect is only used for side effects (subscriptions, DOM mutations, timers), not initial data loads.",
                    what_gap_looks_like:
                        "Page components (in src/js/pages/ or src/js/containers/) call fetch/axios inside useEffect to load initial data, with no .serverFetcher or .clientFetcher attached.",
                    signal_files: {
                        old_pattern_files: useEffectFiles,
                        converted_files: fetcherFiles,
                    },
                },
            }
        },

        T5_ROUTER_DATA_PROVIDER: () => {
            const text = readText("src/js/routes/utils.js")
            if (!text)
                return {
                    status: "gap",
                    native_risk:
                        "Without RouterDataProvider, useCurrentRouteData() returns undefined in all components. Data-dependent pages will crash.",
                    reason: "src/js/routes/utils.js not found",
                }
            if (!text.includes("RouterDataProvider"))
                return {
                    status: "gap",
                    native_risk:
                        "utils.js exists but RouterDataProvider not wired in — same crash risk as missing file.",
                    reason: "utils.js exists but RouterDataProvider not used",
                }
            return { status: "completed" }
        },

        T6_APP_SHELL: () => {
            const text = readText("src/js/containers/App/index.js")
            if (!text)
                return {
                    status: "gap",
                    native_risk:
                        "App shell is required by catalyst-core SSR. Missing file means native app renders blank screen.",
                    reason: "src/js/containers/App/index.js not found",
                }
            if (!text.includes("Outlet"))
                return {
                    status: "gap",
                    native_risk:
                        "<Outlet /> is how catalyst-core injects SSR-rendered route content. Without it, all pages render empty inside the native shell.",
                    reason: "App/index.js exists but <Outlet /> not rendered",
                }
            return { status: "completed" }
        },

        T7_SERVER_FILES: () => {
            const missing = ["server/index.js", "server/server.js", "server/document.js"].filter(
                (f) => !fileExists(f)
            )
            if (missing.length)
                return {
                    status: "gap",
                    native_risk:
                        "Missing server files prevent catalyst-core SSR from running. Native app will fail at boot with module-not-found errors.",
                    reason: `Missing: ${missing.join(", ")}`,
                }
            return { status: "completed" }
        },

        T8_CLIENT_ENTRY: () => {
            const missing = ["client/index.js", "client/styles.js"].filter((f) => !fileExists(f))
            if (missing.length)
                return {
                    status: "gap",
                    native_risk:
                        "Client entry files are required for hydration. Without them the native WebView loads server HTML but JS never hydrates — app is non-interactive.",
                    reason: `Missing: ${missing.join(", ")}`,
                }
            const clientEntry = readText("client/index.js") || ""
            if (generation === "current" && /@loadable\/component|loadableReady/.test(clientEntry))
                return {
                    status: "gap",
                    native_risk:
                        "Catalyst 0.3.x uses its Vite split hydration contract; loadableReady belongs to the legacy webpack runtime.",
                    reason: "Replace loadableReady with hydrationReady from catalyst-core",
                }
            const bridge = inspectWebBridgeInit(root)
            if (bridge.state === "missing-init" || bridge.state === "missing-import" || bridge.state === "misplaced")
                return {
                    status: "gap",
                    native_risk:
                        "Without WebBridge.init() in the client entry, window.WebBridge is never set and every native hook silently runs with isNative=false inside the Android/iOS WebView.",
                    reason:
                        bridge.state === "missing-init"
                            ? `${bridge.entry} never calls WebBridge.init() but native hooks are used (${bridge.hookFiles[0]})`
                            : bridge.state === "missing-import"
                              ? `${bridge.entry} calls WebBridge.init() without importing WebBridge from catalyst-core/WebBridge`
                              : `${bridge.entry} calls WebBridge.init() before hydrationReady(); it must run inside hydrationReady().then(...) just before hydrateRoot`,
                    fix: WEBBRIDGE_INIT_SNIPPET,
                }
            return { status: "completed" }
        },

        T7b_NATIVE_SCRIPTS: () => {
            const scripts = pkg.scripts || {}
            if (hasOneStepNativeScripts(installedVersion)) {
                // 1.2.0+: the four one-step scripts. buildApp:* and setupEmulator:*
                // still work but are not needed.
                const missing = Object.keys(ONE_STEP_NATIVE_SCRIPTS).filter((name) => !scripts[name])
                if (missing.length)
                    return {
                        status: "gap",
                        native_risk: `Native Catalyst commands are unavailable: ${missing.join(", ")}.`,
                        reason: `Missing package scripts: ${missing.join(", ")}. Add to package.json scripts: ${missing
                            .map((name) => `"${name}": "${ONE_STEP_NATIVE_SCRIPTS[name]}"`)
                            .join(", ")}`,
                    }
            } else {
                const missing = LEGACY_NATIVE_SCRIPTS.filter((name) => !scripts[name])
                if (missing.length)
                    return {
                        status: "gap",
                        native_risk: `Native Catalyst commands are unavailable: ${missing.join(", ")}.`,
                        reason: `Missing package scripts: ${missing.join(", ")}. On catalyst-core 1.2.0 or later, add the android, ios, android:release and ios:release scripts instead.`,
                    }
            }
            if (generation === "current" && (scripts.devBuild || scripts.devServe))
                return {
                    status: "gap",
                    native_risk: "devBuild and devServe were removed from the Catalyst 0.3.x CLI.",
                    reason: "Remove devBuild/devServe and use start for development or build + serve for production",
                }
            return { status: "completed" }
        },

        // ── Tier 2: Native Build (always applicable once T1 passes) ─────────────

        T9_WEBVIEW_ANDROID: () => {
            if (!webviewConfig)
                return {
                    status: "gap",
                    native_risk: "No WEBVIEW_CONFIG — Android build cannot start.",
                    reason: "WEBVIEW_CONFIG missing (see T1_CONFIG)",
                }
            if (hasOneStepNativeScripts(installedVersion)) {
                // 1.2.0+: the build installs the SDK, JDK and emulator itself, so
                // only the app's identity is needed (the android block is optional).
                const { missing, noUrl } = missingAppIdentity(webviewConfig, "android")
                if (missing.length)
                    return {
                        status: "gap",
                        native_risk: `A release asks for a missing app id (or, without a terminal, fails with NATIVE-003), and a missing appName keeps the template's default display name. Missing: ${missing.map((k) => `WEBVIEW_CONFIG.${k}`).join(", ")}.`,
                        reason: `WEBVIEW_CONFIG missing: ${missing.join(", ")}. Set appId (e.g. "com.acme.shop") and appName; url (the deployed https:// origin) is recommended.`,
                    }
                return noUrl ? { status: "completed", note: NO_URL_NOTE } : { status: "completed" }
            }
            const android = webviewConfig.android
            if (!android)
                return {
                    status: "gap",
                    native_risk:
                        "WEBVIEW_CONFIG.android block missing — catalyst-core cannot generate the Android project.",
                    reason: "WEBVIEW_CONFIG.android block missing",
                }
            const missing = ["buildType", "sdkPath", "emulatorName", "appName"].filter(
                (k) => android[k] === undefined
            )
            if (missing.length)
                return {
                    status: "gap",
                    native_risk: `Android build will fail or produce unnamed app. Missing: ${missing.join(", ")}.`,
                    reason: `WEBVIEW_CONFIG.android missing fields: ${missing.join(", ")}`,
                }
            return { status: "completed" }
        },

        T10_WEBVIEW_IOS: () => {
            if (!webviewConfig)
                return {
                    status: "gap",
                    native_risk: "No WEBVIEW_CONFIG — iOS build cannot start.",
                    reason: "WEBVIEW_CONFIG missing (see T1_CONFIG)",
                }
            if (hasOneStepNativeScripts(installedVersion)) {
                const { missing, appId, invalidIosId, noUrl } = missingAppIdentity(webviewConfig, "ios")
                if (invalidIosId)
                    return {
                        status: "gap",
                        native_risk: `"${appId}" is not a valid iOS bundle id (letters, digits and - only), so every iOS build fails with NATIVE-010.`,
                        reason: "Set WEBVIEW_CONFIG.ios.bundleIdentifier to an id without underscores; it wins over appId on iOS.",
                    }
                if (missing.length)
                    return {
                        status: "gap",
                        native_risk: `A release asks for a missing app id (or, without a terminal, fails with NATIVE-003), and a missing appName keeps the template's default display name. Missing: ${missing.map((k) => `WEBVIEW_CONFIG.${k}`).join(", ")}.`,
                        reason: `WEBVIEW_CONFIG missing: ${missing.join(", ")}. Set appId (e.g. "com.acme.shop") and appName; url (the deployed https:// origin) is recommended.`,
                    }
                return noUrl ? { status: "completed", note: NO_URL_NOTE } : { status: "completed" }
            }
            const ios = webviewConfig.ios
            if (!ios)
                return {
                    status: "gap",
                    native_risk:
                        "WEBVIEW_CONFIG.ios block missing — catalyst-core cannot generate the Xcode project.",
                    reason: "WEBVIEW_CONFIG.ios block missing",
                }
            const missing = ["buildType", "appBundleId", "simulatorName", "appName"].filter(
                (k) => ios[k] === undefined
            )
            if (missing.length)
                return {
                    status: "gap",
                    native_risk: `iOS build will fail or be rejected by App Store. Missing: ${missing.join(", ")}.`,
                    reason: `WEBVIEW_CONFIG.ios missing fields: ${missing.join(", ")}`,
                }
            return { status: "completed" }
        },

        T11_ACCESS_CONTROL: () => {
            if (!webviewConfig)
                return {
                    status: "gap",
                    native_risk: "No WEBVIEW_CONFIG — access control cannot be configured.",
                    reason: "WEBVIEW_CONFIG missing (see T1_CONFIG)",
                }
            const ac = webviewConfig.accessControl
            if (!ac)
                return {
                    status: "gap",
                    native_risk:
                        "Without accessControl, the WebView allows navigation to any URL. Deep links or redirects could take users outside your app with no way back.",
                    reason: "WEBVIEW_CONFIG.accessControl block missing",
                }
            if (!ac.enabled)
                return {
                    status: "gap",
                    native_risk:
                        "accessControl.enabled=false means URL allowlist is ignored — same risk as missing block.",
                    reason: "accessControl.enabled is not true",
                }
            if (!Array.isArray(ac.allowedUrls) || ac.allowedUrls.length === 0)
                return {
                    status: "gap",
                    native_risk:
                        "allowedUrls is empty — ALL navigation URLs will be blocked including your own API calls. App will appear to hang on every network request.",
                    reason: "accessControl.allowedUrls is empty — ALL URLs will be blocked",
                }
            return { status: "completed" }
        },

        T12_SPLASH_SCREEN: () => {
            if (!config)
                return {
                    status: "gap",
                    native_risk: "No config — splash screen config cannot be read.",
                    reason: "config/config.json not found",
                }
            if (!webviewConfig || !webviewConfig.splashScreen)
                return {
                    status: "gap",
                    native_risk:
                        "Without WEBVIEW_CONFIG.splashScreen the Catalyst splash is skipped and the app goes straight to the WebView while JS loads. Not a crash, but poor UX on slow devices.",
                    reason: config.splashScreen
                        ? "splashScreen is at the top level of config/config.json; the native builds read only WEBVIEW_CONFIG.splashScreen"
                        : "WEBVIEW_CONFIG.splashScreen missing from config/config.json",
                }
            // Images are optional (Android falls back to the launcher icon, iOS to a loader), so a
            // missing image is not a gap.
            return { status: "completed" }
        },

        // From 1.2.0 public/icon.png is the app icon on both platforms; the sized
        // sets in public/<platform>/appIcons are optional overrides. Before
        // 1.2.0 only the sized sets count.
        T13_ANDROID_ICONS: () => singleIconStatus("android") || legacyAndroidIconStatus(),

        T14_IOS_ICONS: () => singleIconStatus("ios") || legacyIosIconStatus(),

        T15_OFFLINE_HTML: () => {
            if (!fileExists("public/offline.html"))
                return {
                    status: "gap",
                    native_risk:
                        "Without offline.html, the native WebView shows a system error page when the device goes offline. Bad UX; should show a branded offline screen.",
                    reason: "public/offline.html not found",
                }
            return { status: "completed" }
        },

        // ── Tier 3: Enhancements (feature-presence gated) ───────────────────────

        T17a_USE_FILEPICKER: () => {
            const oldPatternFiles = grepSrc(/<input[^>]*type=['"]file['"]/)
            if (oldPatternFiles.length === 0)
                return {
                    status: "not_applicable",
                    reason: 'No <input type="file"> found in project — file upload feature not used.',
                }
            if (installedVersion && !versionOlderThan(installedVersion, FILE_INPUT_MIN_VERSION))
                return {
                    status: "completed",
                    reason: `${oldPatternFiles.length} file(s) with <input type="file">. On catalyst-core 1.3.3+ it opens the system picker on Android too, so useFilePicker is optional.`,
                }
            const hookUsageFiles = grepSrc(/useFilePicker/)
            return {
                status: "needs_review",
                native_risk:
                    'Before catalyst-core 1.3.3, <input type="file"> does nothing in the Android app. Upgrade to 1.3.3+, or use useFilePicker, which opens the native picker on both platforms.',
                reason: `${oldPatternFiles.length} file(s) with <input type="file"> found. Review: does useFilePicker exist in the component tree (hook may be in a parent)?`,
                review_context: {
                    question:
                        "Do files with <input type='file'> have a native branch using useFilePicker, or is the hook used somewhere in the component tree (parent passes execute/isNative as props)?",
                    what_correct_looks_like:
                        "Component uses useFilePicker from catalyst-core/hooks. Checks isNative and calls execute() on native. May keep <input type='file'> as web fallback only. Hook may live in a parent and be passed down as props.",
                    what_gap_looks_like:
                        "<input type='file'> used directly with no useFilePicker anywhere in the component tree. No isNative check. No native branch.",
                    signal_files: {
                        old_pattern_files: oldPatternFiles,
                        hook_usage_files: hookUsageFiles,
                    },
                },
            }
        },

        T17b_USE_CAMERA: () => {
            const oldPatternFiles = grepSrc(/accept=['"]image[^>]*capture|<input[^>]+capture/)
            if (oldPatternFiles.length === 0)
                return {
                    status: "not_applicable",
                    reason: "No camera capture inputs (<input capture>) found — camera feature not used.",
                }
            const hookUsageFiles = grepSrc(/useCamera/)
            return {
                status: "needs_review",
                native_risk:
                    "Camera capture via <input capture> does NOT work reliably in native WebView. On iOS it may trigger the permission flow but fail silently. On Android it often does nothing. useCamera is required for guaranteed camera access with proper permission handling.",
                reason: `${oldPatternFiles.length} file(s) with camera capture inputs. Review: does useCamera exist in the component tree?`,
                review_context: {
                    question:
                        "Do files with <input accept='image/*' capture> have a native branch using useCamera, or is the hook in the component tree?",
                    what_correct_looks_like:
                        "Component uses useCamera from catalyst-core/hooks. Checks isNative and calls takePhoto() on native. May keep capture input as web fallback.",
                    what_gap_looks_like:
                        "<input capture> used with no useCamera in component tree. No isNative check. No native camera branch.",
                    signal_files: {
                        old_pattern_files: oldPatternFiles,
                        hook_usage_files: hookUsageFiles,
                    },
                },
            }
        },

        T18_USE_HAPTIC: () => {
            const oldPatternFiles = grepSrc(/navigator\.vibrate/)
            if (oldPatternFiles.length === 0)
                return {
                    status: "not_applicable",
                    reason: "No navigator.vibrate() calls found — haptic feedback not used.",
                }
            const hookUsageFiles = grepSrc(/useHapticFeedback/)
            return {
                status: "needs_review",
                native_risk:
                    "navigator.vibrate() is a web API that silently does nothing inside native WebView on both Android and iOS. The vibration call succeeds but the device never vibrates. useHapticFeedback routes to the native haptic engine.",
                reason: `${oldPatternFiles.length} file(s) with navigator.vibrate. Review: are these in active component code (gap) or test/polyfill files (acceptable)?`,
                review_context: {
                    question:
                        "Are navigator.vibrate() calls unconverted haptic triggers, or are they in test files, comments, or polyfills?",
                    what_correct_looks_like:
                        "useHapticFeedback imported from catalyst-core/hooks. trigger() called with type string. navigator.vibrate only appears in web polyfills (if at all).",
                    what_gap_looks_like:
                        "navigator.vibrate() called directly in component or utility code with no useHapticFeedback import.",
                    signal_files: {
                        old_pattern_files: oldPatternFiles,
                        hook_usage_files: hookUsageFiles,
                    },
                },
            }
        },

        T19_USE_NOTIFICATIONS: () => {
            if (!webviewConfig || !webviewConfig.notifications || !webviewConfig.notifications.enabled) {
                const pushFiles = grepSrc(/firebase|FCM|pushNotif|useNotification/)
                if (pushFiles.length === 0)
                    return {
                        status: "not_applicable",
                        reason: "notifications.enabled not set and no push notification code found.",
                    }
                return {
                    status: "gap",
                    native_risk:
                        "Project appears to use push notifications but notifications.enabled is not set in WEBVIEW_CONFIG. Firebase integration will not be wired into the native build — push notifications will silently not work.",
                    reason: `Push notification code found (${pushFiles.length} file(s)) but WEBVIEW_CONFIG.notifications.enabled is not true.`,
                    files: pushFiles,
                }
            }
            const missing = ["google-services.json", "GoogleService-Info.plist"].filter((f) => !fileExists(f))
            if (missing.length)
                return {
                    status: "gap",
                    native_risk:
                        "notifications.enabled=true but Firebase config files missing — native build will fail at compile time.",
                    reason: `notifications.enabled=true but Firebase files missing: ${missing.join(", ")}`,
                }
            return { status: "completed" }
        },

        T20_USE_DEVICE_INFO: () => {
            const oldPatternFiles = grepSrc(
                /navigator\.userAgent|\/Android\/i\.test|\/iPhone\/i\.test|\/iPad\/i\.test/
            )
            if (oldPatternFiles.length === 0)
                return {
                    status: "not_applicable",
                    reason: "No navigator.userAgent / UA-sniffing found — platform detection not used.",
                }
            const correctPatternFiles = grepSrc(
                /isNative|window\.NativeBridge|nativeBridge\.isAndroid|nativeBridge\.isIOS/
            )
            return {
                status: "needs_review",
                native_risk:
                    "navigator.userAgent inside native WebView returns the WebView UA string, not Android/iOS. UA-sniffing for platform branching gives wrong results — features guarded by /Android/i.test() may never activate on native.",
                reason: `${oldPatternFiles.length} file(s) with UA-sniffing. Review: is this platform detection in component code (gap) or analytics/server code (acceptable)?`,
                review_context: {
                    question:
                        "Are navigator.userAgent patterns used for platform detection in component/utility code, or in analytics, SSR utilities, or third-party code where UA is acceptable?",
                    what_correct_looks_like:
                        "Platform detection uses isNative from catalyst hooks (e.g. const { isNative } = useNetworkStatus()), or window.NativeBridge presence for imperative code. navigator.userAgent only in analytics or server-side code.",
                    what_gap_looks_like:
                        "Component or utility code branches UI/behavior on navigator.userAgent. Unreliable inside WebView.",
                    signal_files: {
                        old_pattern_files: oldPatternFiles,
                        correct_pattern_files: correctPatternFiles,
                    },
                },
            }
        },
    }

    // ── Run all detectors, respect depends_on + version gates ─────────────────
    const taskMap = Object.fromEntries(_conversionTasks.map((t) => [t.id, t]))
    const results = {}

    function runTask(id) {
        if (results[id]) return results[id]
        const task = taskMap[id]

        // Check version gate before anything else
        const gate = VERSION_GATES[id]
        if (gate && installedVersion && versionOlderThan(installedVersion, gate.minVersion)) {
            results[id] = {
                status: "blocked_by_version",
                installed_version: installedVersion,
                required_version: gate.minVersion,
                reason: gate.reason,
                upgrade_note: gate.upgradeNote,
            }
            return results[id]
        }

        for (const dep of task.depends_on) {
            const depResult = runTask(dep)
            if (depResult.status !== "completed" && depResult.status !== "not_applicable") {
                results[id] = { status: "blocked", blocked_by: dep }
                return results[id]
            }
        }
        const detector = detectors[id]
        results[id] = detector
            ? detector()
            : { status: "gap", native_risk: "Unknown", reason: "No detector implemented" }
        return results[id]
    }

    for (const task of _conversionTasks) runTask(task.id)

    // ── Build output ───────────────────────────────────────────────────────────
    const completed = []
    const gaps = []
    const needs_review = []
    const blocked = []
    const blocked_by_version = []
    const not_applicable = []

    for (const task of _conversionTasks) {
        const r = results[task.id]
        switch (r.status) {
            case "completed":
                completed.push({ id: task.id, tier: task.tier, title: task.title, note: r.note || null })
                break
            case "blocked":
                blocked.push({ id: task.id, tier: task.tier, title: task.title, blocked_by: r.blocked_by })
                break
            case "blocked_by_version":
                blocked_by_version.push({
                    id: task.id,
                    tier: task.tier,
                    title: task.title,
                    installed_version: r.installed_version,
                    required_version: r.required_version,
                    reason: r.reason,
                    upgrade_note: r.upgrade_note,
                })
                break
            case "needs_review":
                needs_review.push({
                    id: task.id,
                    tier: task.tier,
                    title: task.title,
                    native_risk: r.native_risk,
                    reason: r.reason,
                    review_context: r.review_context,
                    fix_guide: task.fix_guide,
                    verify_hint: task.verify_hint || null,
                    depends_on: task.depends_on,
                })
                break
            case "not_applicable":
                not_applicable.push({ id: task.id, tier: task.tier, title: task.title, reason: r.reason })
                break
            default: // gap
                gaps.push({
                    id: task.id,
                    tier: task.tier,
                    title: task.title,
                    native_risk: r.native_risk,
                    reason: r.reason,
                    files: r.files || null,
                    fix_guide: task.fix_guide,
                    verify_hint: task.verify_hint || null,
                    depends_on: task.depends_on,
                })
        }
    }

    const applicableTotal = _conversionTasks.length - not_applicable.length
    const tierSummary = { 1: { total: 0, done: 0 }, 2: { total: 0, done: 0 }, 3: { total: 0, done: 0 } }
    for (const task of _conversionTasks) {
        if (results[task.id].status === "not_applicable") continue
        tierSummary[task.tier].total++
        if (results[task.id].status === "completed") tierSummary[task.tier].done++
    }

    // Version banner — shown when any tasks are blocked by version
    const versionBanner =
        blocked_by_version.length > 0
            ? {
                  warning: `⚠️  catalyst-core version too old for ${blocked_by_version.length} task(s)`,
                  installed: installedVersion || "unknown",
                  tasks_blocked: blocked_by_version.map((t) => t.id),
                  action: `Update catalyst-core in package.json to the required version and run npm install. After upgrading, run node .catalyst/mcp/setup.js to re-sync the knowledge base.`,
                  upgrade_options: [
                      "npm install catalyst-core@latest",
                      "Or pin to specific: npm install github:tata1mg/catalyst-core#v0.1.0-canary.4",
                  ],
              }
            : null

    // ── Project context — raw signals for LLM to infer source framework ─────────
    let topLevelFiles = []
    try {
        topLevelFiles = fs
            .readdirSync(root)
            .filter((f) => !["node_modules", ".git", "build", "dist"].includes(f))
    } catch {
        // Best-effort project root scan; keep empty context on failure.
    }
    let srcStructure = []
    try {
        srcStructure = fs.readdirSync(path.join(root, "src"))
    } catch {
        // src/ may not exist yet in partially converted projects.
    }

    const project_context = {
        top_level_files: topLevelFiles,
        src_structure: srcStructure,
        dependencies: Object.keys(pkg.dependencies || {}),
        dev_dependencies: Object.keys(pkg.devDependencies || {}),
    }

    const output = {
        project: pkg.name || root,
        scanned_at: new Date().toISOString(),
        catalyst_core_version: installedVersion || "unknown",
        catalyst_generation: generation,
        guidance:
            generation === "unknown"
                ? `Specify a target Catalyst version before applying router, build, or hydration changes. Current Vite guidance starts at ${VITE_RUNTIME_VERSION}.`
                : generation === "legacy"
                  ? "Using legacy Catalyst 0.2.x webpack/router guidance. Request an upgrade plan explicitly to target 0.3.x."
                  : "Using current Catalyst 0.3.x Vite/integrated-router guidance.",
        project_context,
        ...(versionBanner ? { version_warning: versionBanner } : {}),
        summary: {
            applicable_total: applicableTotal,
            completed: completed.length,
            gaps: gaps.length,
            needs_review: needs_review.length,
            blocked: blocked.length,
            blocked_by_version: blocked_by_version.length,
            not_applicable: not_applicable.length,
            tier_1: `${tierSummary[1].done}/${tierSummary[1].total} critical`,
            tier_2: `${tierSummary[2].done}/${tierSummary[2].total} native build`,
            tier_3: `${tierSummary[3].done}/${tierSummary[3].total} enhancements`,
        },
        gaps,
        needs_review,
        blocked,
        blocked_by_version,
        completed,
    }

    if (include_not_applicable) output.not_applicable = not_applicable
    return output
}

// ── get_conversion_tasks ──────────────────────────────────────────────────────

function handle_get_conversion_tasks({ project_path, filter = "all", include_not_applicable = false } = {}) {
    const status = handle_get_conversion_status({ project_path, include_not_applicable })

    const TIER_FILTERS = { all: null, critical: [1], native: [2], enhancements: [3] }
    const tierFilter = TIER_FILTERS[filter] || null
    const taskMap = Object.fromEntries(_conversionTasks.map((t) => [t.id, t]))

    function applyFilter(arr) {
        if (!tierFilter) return arr
        return arr.filter((item) => tierFilter.includes(taskMap[item.id]?.tier))
    }

    const actionable = applyFilter(status.gaps).map((g) => {
        const task = taskMap[g.id]
        return {
            id: g.id,
            tier: task.tier,
            title: task.title,
            status: "gap",
            native_risk: g.native_risk,
            reason: g.reason,
            files: g.files || null,
            fix_guide: task.fix_guide,
            verify_hint: task.verify_hint || null,
            how_to_check: task.how_to_check,
            depends_on: task.depends_on,
            blocked_by: null,
        }
    })

    const reviewList = applyFilter(status.needs_review).map((r) => {
        const task = taskMap[r.id]
        return {
            id: r.id,
            tier: task.tier,
            title: task.title,
            status: "needs_review",
            native_risk: r.native_risk,
            reason: r.reason,
            review_context: r.review_context,
            fix_guide: task.fix_guide,
            verify_hint: task.verify_hint || null,
            how_to_check: task.how_to_check,
            depends_on: task.depends_on,
            blocked_by: null,
        }
    })

    const blockedList = applyFilter(status.blocked).map((b) => {
        const task = taskMap[b.id]
        return {
            id: b.id,
            tier: task.tier,
            title: task.title,
            status: "blocked",
            reason: `Blocked by ${b.blocked_by} — fix that first`,
            files: null,
            fix_guide: task.fix_guide,
            how_to_check: task.how_to_check,
            depends_on: task.depends_on,
            blocked_by: b.blocked_by,
        }
    })

    const blockedByVersionList = applyFilter(status.blocked_by_version || []).map((b) => {
        const task = taskMap[b.id]
        return {
            id: b.id,
            tier: task.tier,
            title: task.title,
            status: "blocked_by_version",
            reason: b.reason,
            installed_version: b.installed_version,
            required_version: b.required_version,
            upgrade_note: b.upgrade_note,
            fix_guide: task.fix_guide,
            how_to_check: task.how_to_check,
            depends_on: task.depends_on,
        }
    })

    const notApplicableList = include_not_applicable
        ? applyFilter(status.not_applicable || []).map((n) => {
              const task = taskMap[n.id]
              return {
                  id: n.id,
                  tier: task.tier,
                  title: task.title,
                  status: "not_applicable",
                  reason: n.reason,
              }
          })
        : []

    return {
        project: status.project,
        scanned_at: status.scanned_at,
        filter,
        summary: {
            total_gaps: actionable.length,
            total_needs_review: reviewList.length,
            total_blocked: blockedList.length,
            total_blocked_by_version: blockedByVersionList.length,
            total_not_applicable: (status.not_applicable || []).length,
            completed: status.completed.length,
            overall: `${status.summary.completed}/${status.summary.applicable_total} applicable done`,
        },
        ...(status.version_warning ? { version_warning: status.version_warning } : {}),
        tasks: [...actionable, ...reviewList, ...blockedList, ...blockedByVersionList, ...notApplicableList],
    }
}

module.exports = {
    init,
    handle_get_conversion_status,
    handle_get_conversion_tasks,
    hasOneStepNativeScripts,
    missingAppIdentity,
    ONE_STEP_NATIVE_SCRIPTS,
}
