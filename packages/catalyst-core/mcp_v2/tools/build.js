"use strict"

const {
    makeProjectHelpers,
    findCatalystRoot,
    catalystGeneration,
    versionOlderThan,
    VITE_RUNTIME_VERSION,
} = require("../lib/helpers")
const { isStaleLanAddress, STALE_LAN_ADDRESS_MESSAGE } = require("./config")

let _db

function init(db) {
    _db = db
}

// ─── Master flows ────────────────────────────────────────────────────────────
// These are fixed — they describe how the framework works.
// Dynamic sections are filled in at call time from the project's config.

const MASTER_FLOWS = {
    web_dev: [
        {
            step: 1,
            cmd: "catalyst start",
            label: "Start dev server",
            detail: "Starts the Vite middleware-mode development server and Catalyst SSR server on NODE_SERVER_PORT. Hot reload and React Fast Refresh are enabled, including for JSX in .js files (1.0.2+). Since 1.0.2 the terminal shows a short header and one line per step; add --verbose for every step and the full tool output, or --debug for stacks and the environment.",
        },
        {
            step: 2,
            cmd: null,
            label: "Browser / WebView loads",
            detail: "Web: browser hits localhost. Universal debug builds load the same dev server: Android over adb reverse on localhost, the iOS simulator on localhost, an iPhone on <mac>.local. Nothing is written to config.json.",
        },
    ],

    web_build: [
        {
            step: 1,
            cmd: "catalyst build",
            label: "Production build",
            detail: "Runs parallel client and SSR builds with the app's supported Vite pair (Vite 6/Rollup or Vite 8/Rolldown). Outputs client assets to build/client, the renderer to build/server, Vite manifests under build/.vite, and offline runtime files at the build root. The default output includes the registry code and docs link on failure, with a file, line and hint when available. Known bundler causes use BUNDLE-001 (missing export) and BUNDLE-002 (unresolved import), plus BUNDLE-003 (syntax) and BUNDLE-004 (plugin) on Vite 8 only; BUNDLE-000 is the fallback. An offline manifest failure uses PROCESS-003. Add --verbose for the full tool output or --debug for stacks and the environment. It also writes <BUILD_OUTPUT_PATH>/.catalyst-build.json with the config values inlined into the bundles.",
        },
        {
            step: 2,
            cmd: "catalyst serve",
            label: "Serve built app (local)",
            detail: "Serves from build/ — same as production but local. Use for smoke-testing the build before deploy. Since 1.0.2 it exits if there is no build, and refuses a stale build (PREFLIGHT-022) when PUBLIC_STATIC_ASSET_URL, PUBLIC_STATIC_ASSET_PATH or a CLIENT_ENV_VARIABLES value changed in config/config.json after the build; rebuild, then serve. The app's own output passes through unchanged.",
        },
    ],

    web_prod: [
        {
            step: 1,
            cmd: "catalyst build",
            label: "Build",
            detail: "Production Vite client and SSR build. Set BUILD_ENV=production in env or config.",
        },
        {
            step: 2,
            cmd: "NODE_ENV=production BUILD_ENV=production pm2-runtime ./ecosystem.config.js --wait-ready --listen-timeout 15000",
            label: "Serve via PM2 (production)",
            detail: "ecosystem.config.js controls process name, memory limit, restart policy. --wait-ready waits for app to signal ready before PM2 marks it live.",
        },
        {
            step: 3,
            cmd: null,
            label: "PM2 process config",
            detail: "Key fields in ecosystem.config.js: name, autorestart, max_memory_restart (default 1000M), kill_timeout (3000ms). Logs routed to stdout/stderr for container compatibility.",
        },
    ],

    web_staging: [
        {
            step: 1,
            cmd: "catalyst build",
            label: "Build",
            detail: "Same Vite build — staging is config-only, not a different build target.",
        },
        {
            step: 2,
            cmd: "NODE_ENV=production BUILD_ENV=staging pm2-runtime ./ecosystem.config.js --wait-ready",
            label: "Serve via PM2 (staging)",
            detail: "BUILD_ENV=staging changes API URLs and feature flags. NODE_ENV=production keeps Node in production mode for performance.",
        },
    ],

    android_debug: [
        {
            step: 1,
            cmd: "npm run android",
            label: "Android debug build",
            detail: "catalyst buildApp:android. Checks JDK 17 to 23 and the Android SDK (sdkPath, ANDROID_HOME, ANDROID_SDK_ROOT, default location) and installs what is missing after asking (--yes / --accept-licenses without a terminal). Since 1.0.2 Gradle runs behind one progress line; on failure --verbose or --debug add the ANDROID-000 report.",
        },
        {
            step: 2,
            cmd: null,
            label: "Target",
            detail: "The emulator (android.emulatorName, else the last one used, else catalyst-api36, created when missing). With a phone connected, a terminal run asks; --device uses the phone (ANDROID_SERIAL picks one without a terminal). The pick is remembered in .catalyst/local.json.",
        },
        {
            step: 3,
            cmd: null,
            label: "Dev server",
            detail: "Starts `catalyst start` when nothing answers on NODE_SERVER_PORT and waits until it answers; a running server is reused. No separate npm start needed.",
        },
        {
            step: 4,
            cmd: null,
            label: "Install, reverse, launch",
            detail: "Installs <appId>.debug, runs adb reverse for NODE_SERVER_PORT, the HMR port and every localhost:<port> in config.json, then launches. The app loads http://localhost:<port>, or WEBVIEW_CONFIG.LOCAL_IP when that is a real host (public or private, not localhost or this machine's own address); WEBVIEW_CONFIG.url is ignored in debug.",
        },
        {
            step: 5,
            cmd: null,
            label: "Shareable debug APK",
            detail: "Each debug build also saves the APK to build-output/android/debug/ (git-ignored in new apps). It installs on any phone that allows unknown apps, and loads the same dev server, so it is for testers on your network, not the store.",
        },
    ],

    android_release: [
        {
            step: 1,
            cmd: null,
            label: "Pre-check: config",
            detail: "WEBVIEW_CONFIG.url (or --url) is the production origin; a localhost/LAN/.local/example host fails with NATIVE-001 unless allowPrivateHost is true. The app id (android.packageName when set, else appId) must not be com.example.* or a template id (NATIVE-003). In a terminal, a missing app id or website is asked once and saved to config.json; without one (CI) these fail as described. Version from package.json; build number = minutes since 2024-01-01 UTC, or CATALYST_BUILD_NUMBER.",
        },
        {
            step: 2,
            cmd: null,
            label: "Pre-check: upload key",
            detail: "credentials/android/upload.jks + keystore.properties. The first release in a terminal asks to create it (never without a terminal, even with --yes: ANDROID-005) and refuses if the app is already on Google Play. Back it up with `catalyst credentials:export android`; CI reads the same value from CATALYST_ANDROID_CREDENTIALS.",
        },
        {
            step: 3,
            cmd: "npm run android:release",
            label: "Android release build",
            detail: "catalyst buildApp:android --release. Signs the AAB with the upload key (passwords via environment, never argv). targetSdk 36, 16 KB aligned native libraries. Run `catalyst build` first only with android.buildOptimisation.",
        },
        {
            step: 4,
            cmd: null,
            label: "Release output",
            detail: "build-output/android/<version>-<build>/ holds <name>.aab (upload to Play Console, Testing > Internal testing, by hand; Catalyst does not publish), <name>.apk signed with the same upload key (installs directly on test phones; uninstall a Play-installed copy first) and upload_certificate.pem (for an upload key reset). The run ends with a table of these paths.",
        },
    ],

    ios_debug: [
        {
            step: 1,
            cmd: "npm run ios",
            label: "iOS debug build",
            detail: 'catalyst buildApp:ios. Checks full Xcode, offers the Xcode licence and first-launch steps, installs a simulator runtime, and uses an existing iPhone simulator (ios.simulatorName, else the last pick, a booted one or the newest), creating "Catalyst iPhone" after asking only when there is none.',
        },
        {
            step: 2,
            cmd: null,
            label: "Target",
            detail: "Simulator by default; with an iPhone connected a terminal run asks; --device uses the iPhone (ios.deviceUDID picks one without a terminal). The pick is remembered in .catalyst/local.json. An iPhone needs ios.developmentTeam and an Apple account signed in to Xcode once (a free account works).",
        },
        {
            step: 3,
            cmd: null,
            label: "Dev server",
            detail: "Starts `catalyst start` when nothing answers and waits. Simulator: localhost. iPhone: <LocalHostName>.local (else the LAN IP), with the server bound to the network; a server already running for localhost only fails with NATIVE-006. Debug builds add NSAllowsLocalNetworking and ignore WEBVIEW_CONFIG.url; a LOCAL_IP that is a real host (not localhost or this Mac) is loaded instead of the dev server.",
        },
        {
            step: 4,
            cmd: null,
            label: "GoogleSignIn (if set)",
            detail: "If WEBVIEW_CONFIG.googleSignIn.enabled: injects clientId + iosClientId into Info.plist and Info-Release.plist. GoogleService-Info.plist must exist in project.",
        },
    ],

    ios_release: [
        {
            step: 1,
            cmd: null,
            label: "Pre-check: config",
            detail: "WEBVIEW_CONFIG.url (or --url), the app id (ios.bundleIdentifier or ios.appBundleId when set, else appId; not com.example.*; a terminal run asks for a missing id or url once and saves it), and something to sign with (step 2, else IOS-010). Version from package.json, build number from the clock or CATALYST_BUILD_NUMBER.",
        },
        {
            step: 2,
            cmd: null,
            label: "Pre-check: signing",
            detail: "Signs with the first of: (1) a .p12 + .mobileprovision + p12Password in credentials/ios/signing.properties (temporary keychain, removed after the build; bad p12/profile: IOS-012); (2) ios.provisioningProfile, an installed profile with its certificate in the login keychain; (3) an App Store Connect API key, AuthKey_<KEYID>.p8 (Admin role) + ascIssuerId in credentials/ios/signing.properties (bad key inputs: IOS-011); (4) an App Store profile installed on this Mac for this exact bundle id (app-store-connect export only; a terminal run saves it as ios.provisioningProfile); (5) the Apple account signed in to Xcode (one team is used, several are asked once and saved as ios.developmentTeam; personal teams are skipped). So a Mac signed in to Xcode needs no files; CI, where no one is signed in, uses (1) or (3) from CATALYST_IOS_CREDENTIALS (`catalyst credentials:export ios`). None of the five: IOS-010.",
        },
        {
            step: 3,
            cmd: "npm run ios:release",
            label: "iOS release build",
            detail: "catalyst buildApp:ios --release. No Xcode UI: xcodebuild archive (Release, generic/platform=iOS), then -exportArchive with ios.exportMethod (default app-store-connect). Writes build-output/ios/<version>-<build>/<name>.ipa and <name>-dSYMs.zip. ITSAppUsesNonExemptEncryption=false. From 1.3.2, ios.deviceFamily (iphone, ipad or universal; universal when unset) sets the devices, and an App Store release that targets iPad with the sized icons in public/ios/appIcons stops with IOS-017.",
        },
        {
            step: 4,
            cmd: null,
            label: "Upload and release",
            detail: "Upload the IPA with Transporter or `xcrun altool --upload-app` (Catalyst does not upload), test through TestFlight, complete App Store Connect metadata and privacy details, and submit for App Review.",
        },
    ],
}

// Native flows for catalyst-core 0.3.x to 1.1.x, before the one-step
// scripts, credentials/ and build-output/ (1.2.0). Kept as the 1.1.0 MCP
// described them.
const NATIVE_FLOWS_MIN_VERSION = "1.2.0"
const PRE_120_NATIVE_FLOWS = {
    android_debug: [
        {
            step: 1,
            cmd: null,
            label: "Pre-check: config",
            detail: 'Reads config/config.json → WEBVIEW_CONFIG.android. Requires: sdkPath, emulatorName, buildType="debug" (or "Debug").',
        },
        {
            step: 2,
            cmd: "catalyst build",
            label: "Build web assets",
            detail: "Compiles web app to build/. Android build embeds these as the WebView content.",
        },
        {
            step: 3,
            cmd: "npm run buildApp:android",
            label: "Android debug build",
            detail: "Runs buildAppAndroid.js: validates ADB + emulator path from sdkPath, launches emulator (emulatorName), copies web assets to androidProject/, runs Gradle debug build, installs APK. Since 1.0.2 Gradle runs behind one progress line that shows the current task; on failure --verbose or --debug add the ANDROID-000 report with the full Gradle output.",
        },
        {
            step: 4,
            cmd: null,
            label: "WebView startup",
            detail: "App launches → WebView loads http://<LOCAL_IP>:<port> → bridge initialises → hooks available.",
        },
    ],

    android_release: [
        {
            step: 1,
            cmd: null,
            label: "Pre-check: config",
            detail: 'Requires WEBVIEW_CONFIG.android.buildType="release". keystoreConfig must be present with real passwords (not placeholder values).',
        },
        {
            step: 2,
            cmd: null,
            label: "Pre-check: keystore fields",
            detail: "Required keystoreConfig fields: keyAlias, storePassword, keyPassword, organizationInfo (companyName, city, state, countryCode).",
        },
        {
            step: 3,
            cmd: "catalyst build",
            label: "Build web assets",
            detail: "Production web build. Assets are consumed by the Android release build.",
        },
        {
            step: 4,
            cmd: "npm run buildApp:android",
            label: "Android release build",
            detail: "Skips emulator validation. Runs Gradle release build. Calls buildAndroidAAB() — renames project, creates/verifies keystore, signs AAB. Output goes to ./deployment/.",
        },
        {
            step: 5,
            cmd: null,
            label: "AAB output",
            detail: "Signed .aab in ./deployment/. Upload to Play Console. Not directly installable — use bundletool to test on device.",
        },
    ],

    ios_debug: [
        {
            step: 1,
            cmd: null,
            label: "Pre-check: config",
            detail: "Reads WEBVIEW_CONFIG and WEBVIEW_CONFIG.ios. Confirm the development URL, appBundleId, simulatorName, plugins, and selected public/ios assets.",
        },
        {
            step: 2,
            cmd: "npm run buildApp:ios",
            label: "iOS simulator build",
            detail: "Generates native configuration and plugin code in the package-owned Xcode project, syncs selected assets, compiles with Xcode's Debug configuration, installs the .app, and launches it.",
        },
        {
            step: 3,
            cmd: null,
            label: "Remote web application",
            detail: "The iOS shell loads the configured remote URL. buildApp:ios does not bundle the full Catalyst web client, so the target web application must be reachable.",
        },
        {
            step: 4,
            cmd: null,
            label: "GoogleSignIn (if set)",
            detail: "If WEBVIEW_CONFIG.googleSignIn.enabled: injects clientId + iosClientId into Info.plist and Info-Release.plist. GoogleService-Info.plist must exist in project.",
        },
    ],

    ios_release: [
        {
            step: 1,
            cmd: null,
            label: "Deploy the production web application",
            detail: "Deploy the web application first and confirm its production URL is reachable over HTTPS. The iOS shell loads this remote URL; it does not embed the full web client bundle.",
        },
        {
            step: 2,
            cmd: null,
            label: "Pre-check: config",
            detail: "Finalize WEBVIEW_CONFIG, appBundleId, app name, version, incremented build number, access-control rules, plugins, permissions, capabilities, icons, splash assets, and privacy declarations.",
        },
        {
            step: 3,
            cmd: "npm run buildApp:ios",
            label: "Prepare the native project",
            detail: "Run from the consuming Catalyst app root. This generates native configuration and plugin code, syncs selected assets, and performs a Debug native build. It does not create an App Store archive.",
        },
        {
            step: 4,
            cmd: null,
            label: "Open the generated Xcode project",
            detail: "Open node_modules/catalyst-core/dist/native/iosnativeWebView/iosnativeWebView.xcodeproj (or the resolved package equivalent). Confirm the iosnativeWebView scheme's Archive action uses Release.",
        },
        {
            step: 5,
            cmd: null,
            label: "Configure signing and archive",
            detail: "Select the correct Apple Developer team, distribution signing, capabilities, entitlements, bundle ID, version, and build. Choose a generic iOS device destination, then Product → Archive.",
        },
        {
            step: 6,
            cmd: null,
            label: "Validate and upload",
            detail: "In Xcode Organizer, run Validate App, then Distribute App → TestFlight & App Store and upload the build.",
        },
        {
            step: 7,
            cmd: null,
            label: "Complete the release",
            detail: "Wait for App Store Connect processing, test through TestFlight, complete store metadata and privacy disclosures, select the processed build, and submit it for App Review.",
        },
    ],
}

const LEGACY_WEB_FLOWS = {
    web_dev: [
        {
            step: 1,
            cmd: "catalyst start",
            label: "Start legacy dev server",
            detail: "Starts the Catalyst 0.2.x webpack development and SSR servers with hot reload.",
        },
        {
            step: 2,
            cmd: null,
            label: "Browser / WebView loads",
            detail: "The browser or native WebView loads the configured development origin.",
        },
    ],
    web_build: [
        {
            step: 1,
            cmd: "catalyst build",
            label: "Legacy production build",
            detail: "Runs the Catalyst 0.2.x webpack build, including loadable metadata and SSR output.",
        },
        {
            step: 2,
            cmd: "catalyst serve",
            label: "Serve legacy build",
            detail: "Serves the webpack-era production output for smoke testing.",
        },
    ],
    web_prod: null,
    web_staging: null,
}
LEGACY_WEB_FLOWS.web_prod = MASTER_FLOWS.web_prod.map((step) => ({
    ...step,
    detail: step.detail.replace("Vite client and SSR", "legacy webpack"),
}))
LEGACY_WEB_FLOWS.web_staging = MASTER_FLOWS.web_staging.map((step) => ({
    ...step,
    detail: step.detail.replace("Vite", "legacy webpack"),
}))

// ─── Architecture diagrams ───────────────────────────────────────────────────

const MASTER_DIAGRAMS = {
    universal_app: {
        title: "Universal App Architecture",
        description: "How a Catalyst web app runs inside a native WebView container.",
        layers: [
            {
                layer: "web",
                label: "React App (Web Layer)",
                detail: "Standard React/SSR app. Runs identically on browser and inside WebView. No React Native code.",
            },
            {
                layer: "server",
                label: "Node SSR Server",
                detail: "Express server runs inside the native app process (via Node-on-Mobile or localhost tunnel). Serves HTML, handles API proxying.",
            },
            {
                layer: "bridge",
                label: "WebBridge (JS ↔ Native)",
                detail: "window.WebBridge injected by native shell. Hooks call WebBridge.postMessage(). Native shell receives, executes platform API, calls back via WebBridge.onMessage().",
            },
            {
                layer: "native",
                label: "Native Shell (Android / iOS)",
                detail: "Android: WebViewActivity + JavascriptInterface. iOS: WKWebView + WKScriptMessageHandler. Handles camera, haptics, file picker, notifications, security checks.",
            },
        ],
        flow: [
            "User action in React component",
            "→ Catalyst hook called (e.g. useCamera, useHapticFeedback)",
            "→ hook checks isNative flag (set by WebBridge at init)",
            "→ [native path] WebBridge.postMessage({ command, payload })",
            "→ Native shell receives, executes platform API",
            "→ Native calls back → hook resolves with { data, isNative: true }",
            "→ [web path] hook falls back to browser API (navigator.vibrate, <input type=file>, etc.)",
        ],
        configurable_today: [
            "appId: Android application id and iOS bundle id; android.packageName / ios.bundleIdentifier / ios.appBundleId win when set (release refuses com.example.*)",
            "appName: name under the app icon on both platforms",
            "ios.deviceFamily (1.3.2+): iphone, ipad or universal; universal when unset",
            "ios.orientation: portrait keeps the iPhone app upright; it turns with the phone when unset",
            "url: production origin release builds load (--url overrides); debug builds use the dev server",
            "allowPrivateHost: lets a release load a private host (internal apps)",
            "bundled: the release carries the web app inside it and needs no server or url",
            "accessControl.allowedUrls — whitelist for outbound requests from WebView",
            "googleSignIn.enabled / clientId / iosClientId",
            "splashScreen — duration, minDuration, backgroundColor, image size; optional animated public/splashscreen.html (1.0.2+)",
            "notifications.enabled — push notification permission prompt",
            "android.buildOptimisation — enables build caching",
            "version: package.json version; build number from the clock or CATALYST_BUILD_NUMBER",
            "signing: credentials/android/ and credentials/ios/ (CI: CATALYST_ANDROID_CREDENTIALS / CATALYST_IOS_CREDENTIALS)",
        ],
    },

    request_lifecycle: {
        title: "Request Lifecycle (Tri-Transport)",
        description: "How a data fetch travels from a React component to the API and back.",
        layers: [
            {
                layer: "component",
                label: "React Component",
                detail: "Calls useDataFetching (or fetch/axios). No transport awareness needed.",
            },
            {
                layer: "hook",
                label: "useDataFetching hook",
                detail: "Determines transport based on runtime context: isNative + server reachability.",
            },
            {
                layer: "transport",
                label: "Transport Selection",
                detail: "3 options: (1) Localhost Server — Node server running in-process, fastest. (2) Native Bridge — postMessage to native, native makes HTTP call. (3) Cloudflare proxy — fallback for external domains not in whitelist.",
            },
            {
                layer: "api",
                label: "API / Backend",
                detail: "Response flows back through same transport. Hook normalises response shape regardless of transport used.",
            },
        ],
        flow: [
            "Component calls useDataFetching({ url, method, body })",
            "→ hook checks: is window.WebBridge available? (isNative)",
            "→ [native] checks if url is in WEBVIEW_CONFIG.accessControl.allowedUrls",
            "→   [allowed] sends via localhost Node server (fastest, avoids CORS)",
            "→   [not allowed] routes via native bridge postMessage → native HTTP client",
            "→ [web] standard fetch — browser handles CORS normally",
            "→ response normalised → component receives { data, loading, error }",
        ],
        known_pitfalls: [
            "Localhost server transport requires allowedUrls to include localhost entry",
            "Intent (bridge message) size limit: check KB for limit — large payloads silently fail",
            "Cloudflare routing adds latency — prefer localhost server for internal APIs",
        ],
    },

    build_pipeline: {
        title: "Build Pipeline (Framework Internals)",
        description: "What happens inside catalyst build and how the native build consumes it.",
        layers: [
            {
                layer: "web",
                label: "Vite (catalyst build)",
                detail: "Runs client and SSR builds in parallel. Produces build/client, build/server, Vite manifests, categorized assets, and root offline runtime files.",
            },
            {
                layer: "prepare",
                label: "catalyst-core prepare",
                detail: "Copies the ESM web runtime into dist and Babel-compiles native/CommonJS compatibility outputs. Package metadata, bin, and dist form one package contract.",
            },
            {
                layer: "copy",
                label: "Dev copy workflow",
                detail: "After prepare, copy dist, bin, and package.json together. Copying only dist creates a mixed package with incompatible exports and CLI code.",
            },
            {
                layer: "native",
                label: "Native build consumes dist/",
                detail: 'buildAppAndroid.js and buildAppIos.js resolve catalyst-core via require.resolve("catalyst-core/package.json"). Load androidProject and iosnativeWebView from dist/native/.',
            },
        ],
        flow: [
            "[Framework dev] Edit catalyst-core/src/",
            "→ npm run prepare (in catalyst-core)",
            "→ dist/ updated",
            "→ Replace test-app node_modules/catalyst-core dist + bin + package.json together",
            "",
            "[App build] In app project root:",
            "→ catalyst build (Vite client + SSR output)",
            "→ npm run android / npm run ios (catalyst buildApp:android / buildApp:ios)",
            "→ native build script reads WEBVIEW_CONFIG from config/config.json",
            "→ copies build/ assets into native project",
            "→ compiles native project (Gradle / xcodebuild)",
            "→ installs on emulator/simulator or produces APK/AAB/IPA",
        ],
    },

    bridge_architecture: {
        title: "Native Bridge Architecture",
        description: "How JS hooks communicate with native platform APIs through the bridge.",
        layers: [
            {
                layer: "js",
                label: "JS Hook Layer",
                detail: "useCamera, useFilePicker, useHapticFeedback, useNetworkStatus, useSafeArea, useDeviceInfo, useNotification, useDataProtection, useLocation, useStorage. All check isNative at runtime.",
            },
            {
                layer: "bridge",
                label: "WebBridge Interface",
                detail: "Android: JavascriptInterface (@JavascriptInterface annotated methods). iOS: WKScriptMessageHandler. Both expose postMessage(jsonString) and trigger JS callback via evaluateJavascript.",
            },
            {
                layer: "android",
                label: "Android Bridge",
                detail: "WebViewActivity hosts WebView. Bridge file: src/native/androidProject/app/src/main/java/.../WebAppInterface.java. 11 native commands + 14 callback events implemented.",
            },
            {
                layer: "ios",
                label: "iOS Bridge",
                detail: "WKWebView with WKUserContentController. Bridge file: src/native/iosnativeWebView/. ConfigConstants.swift generated at build time from WEBVIEW_CONFIG (bundleId, URL, port).",
            },
        ],
        flow: [
            "JS: hook.execute() called",
            "→ hook serialises command + payload to JSON",
            "→ window.WebBridge.postMessage(JSON.stringify({ command, requestId, payload }))",
            "→ Native receives in JavascriptInterface (Android) / messageHandler (iOS)",
            "→ Native dispatches to command handler (camera, filepicker, haptic, etc.)",
            "→ Native executes platform API",
            '→ Native calls back: webView.evaluateJavascript("WebBridgeCallback(requestId, result)")',
            "→ JS resolves hook promise → { data, isNative: true, isWeb: false }",
        ],
    },

    routing: {
        title: "Routing Architecture",
        description: "How routes are defined, loaded, and rendered in a Catalyst app.",
        layers: [
            {
                layer: "definition",
                label: "routes.js / routes.jsx",
                detail: "Central route definitions. Each route: { path, component, exact, data (for RouterDataProvider), preload }.",
            },
            {
                layer: "provider",
                label: "RouterDataProvider",
                detail: "Wraps app. Fetches route-level data server-side (SSR) or client-side on navigation. Passes data as props to route component.",
            },
            {
                layer: "shell",
                label: "App Shell",
                detail: "Persistent layout wrapper. Renders header/footer/nav outside route transitions. Route component renders inside shell outlet.",
            },
            {
                layer: "ssr",
                label: "SSR + Hydration",
                detail: "Server renders full HTML from routes. Client hydrates. RouterDataProvider re-fetches data on client transitions after hydration.",
            },
        ],
        flow: [
            "Request arrives at Node server",
            "→ Router matches path to route definition",
            "→ RouterDataProvider fetches route.data() server-side",
            "→ App Shell rendered with matched route component + fetched data",
            "→ HTML streamed to client",
            "→ Client hydrates React tree",
            "→ Client-side navigation: RouterDataProvider intercepts link clicks",
            "→ Fetches next route data client-side",
            "→ Route component swaps inside shell (no full page reload)",
        ],
    },
}

const LEGACY_BUILD_PIPELINE = {
    title: "Legacy Build Pipeline (Catalyst 0.2.x)",
    description: "The webpack-era Catalyst build and native consumption flow.",
    layers: [
        {
            layer: "web",
            label: "Webpack",
            detail: "Produces webpack client chunks, SSR output, and @loadable/component metadata.",
        },
        {
            layer: "prepare",
            label: "Babel prepare",
            detail: "Compiles catalyst-core source into the legacy dist package.",
        },
        {
            layer: "native",
            label: "Native build",
            detail: "buildApp:android and buildApp:ios consume the prepared web and native assets.",
        },
    ],
    flow: [
        "catalyst build (webpack)",
        "→ catalyst serve for production-style validation",
        "→ npm run android or npm run ios",
    ],
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function getProjectContext(root) {
    const { readJson, fileExists } = makeProjectHelpers(root)
    const config = readJson("config/config.json") || {}
    const pkg = readJson("package.json") || {}
    const wv = config.WEBVIEW_CONFIG || {}
    const scripts = pkg.scripts || {}

    return {
        config,
        wv,
        scripts,
        hasAndroid: !!wv.android,
        hasIos: !!wv.ios,
        androidBuildType: (wv.android?.buildType || "debug").toLowerCase(),
        iosBuildType: (wv.ios?.buildType || "debug").toLowerCase(),
        hasGoogleSignIn: !!wv.googleSignIn?.enabled,
        hasNotifications: !!wv.notifications?.enabled,
        hasEcosystem: fileExists("ecosystem.config.js"),
        port: wv.port,
        useHttps: !!wv.useHttps,
        accessControl: wv.accessControl || {},
    }
}

// The ids isPlaceholderAppId in src/native/nativeConfig.js refuses for a
// release (TEMPLATE_APP_IDS, plus any com.example.* id). Copied because
// mcp_v2 does not import from src/native; keep the two in step.
const PLACEHOLDER_APP_IDS = ["io.yourname.androidproject", "com.catalyst.framework.app", "com.debug.webview"]

function isPlaceholderAppId(appId) {
    const id = String(appId || "")
        .trim()
        .toLowerCase()
    return !id || id.startsWith("com.example.") || PLACEHOLDER_APP_IDS.includes(id)
}

// LOCAL_IP values a store build refuses when there is no url: empty, this
// machine, a private or link-local IPv4 address, or a .local name (the same
// hosts privateHostReason in src/native/nativeConfig.js fails with NATIVE-001).
function isLocalOnlyHost(value) {
    const host = String(value || "")
        .trim()
        .toLowerCase()
        .replace(/^\[|\]$/g, "")
    return (
        !host ||
        ["localhost", "::1", "0.0.0.0"].includes(host) ||
        host.endsWith(".local") ||
        /^(0|10|127)\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host) ||
        /^(192\.168|169\.254|172\.(1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}$/.test(host)
    )
}

// The first non-blank string, trimmed: appIdSource in nativeConfig.js skips
// blank platform keys the same way.
const firstSet = (...values) => values.map((v) => (typeof v === "string" ? v.trim() : "")).find(Boolean)

/** Warnings shared by both platforms for appId, url and LOCAL_IP (catalyst-core 1.2.0+). */
function appIdentityWarnings(ctx, isRelease, warnings, platform) {
    const wv = ctx.wv
    // The platform key wins over the shared appId, as in nativeConfig.js.
    const appId =
        platform === "android"
            ? firstSet(wv.android?.packageName, wv.appId)
            : firstSet(wv.ios?.bundleIdentifier, wv.ios?.appBundleId, wv.appId)
    if (isRelease && isPlaceholderAppId(appId)) {
        warnings.push(
            "The app id (the platform key when set, else WEBVIEW_CONFIG.appId) is missing or a template placeholder (com.example.*, io.yourname.androidproject, com.catalyst.framework.app or com.debug.webview): a terminal run asks for it once, and without a terminal the release fails with NATIVE-003. Set your own reverse-DNS id."
        )
    }
    const isBundled = wv.bundled === true
    if (isRelease && !isBundled && !wv.url && isLocalOnlyHost(wv.LOCAL_IP) && wv.allowPrivateHost !== true) {
        warnings.push(
            "WEBVIEW_CONFIG.url not set and LOCAL_IP is empty, this machine, a private address or a .local name, so the release would load a host users' devices cannot reach and fails with NATIVE-001. Set the production origin (e.g. https://shop.acme.com) or pass --url."
        )
    }
    if (isStaleLanAddress(ctx.config || { WEBVIEW_CONFIG: wv })) {
        warnings.push(STALE_LAN_ADDRESS_MESSAGE(wv.LOCAL_IP))
    } else if (
        wv.LOCAL_IP &&
        !["localhost", "127.0.0.1", "::1", "0.0.0.0"].includes(String(wv.LOCAL_IP).trim())
    ) {
        warnings.push(
            `WEBVIEW_CONFIG.LOCAL_IP is ${wv.LOCAL_IP}: a debug build loads that host instead of the dev server, unless it is this machine's own address (which the first 1.2.0 debug build puts back to localhost, but only once per checkout: after an earlier 1.2.0 debug build, for example a canary, it stays). Set it to "localhost" by hand to develop against the dev server.`
        )
    }
}

function getKnownErrors(keywords) {
    if (!keywords || !keywords.length) return []
    // Score known_errors rows by keyword overlap
    const rows = _db
        .prepare(
            `
    SELECT title, content, tags FROM framework_knowledge
    WHERE section = 'known_errors'
  `
        )
        .all()

    const tokens = keywords.map((k) => k.toLowerCase())
    return rows
        .map((r) => {
            const blob = [r.title, r.content, r.tags].join(" ").toLowerCase()
            const score = tokens.filter((t) => blob.includes(t)).length
            return { ...r, score }
        })
        .filter((r) => r.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 3)
        .map(({ title, content }) => ({ title, content }))
}

// ─── Tool: get_build_flow ────────────────────────────────────────────────────

// `catalystRoot` is for tests; the tool itself finds the project.
function handle_get_build_flow({ platform, mode, symptom } = {}, catalystRoot = findCatalystRoot()) {
    if (!catalystRoot) {
        return { error: "No catalyst-core project found. Run from inside a Catalyst app." }
    }

    const ctx = getProjectContext(catalystRoot.dir)
    const installedVersion = catalystRoot.installedVersion || catalystRoot.catalystVersion
    const generation = catalystGeneration(installedVersion)
    if (generation === "unknown") {
        return {
            error: "catalyst_version_required",
            message: `Unable to determine whether this project targets legacy 0.2.x or current ${VITE_RUNTIME_VERSION}+. Confirm the target version before applying build guidance.`,
        }
    }
    const p = (platform || "web").toLowerCase()
    const m = (mode || "dev").toLowerCase() // dev | build | production | staging | release
    // The one-step scripts, credentials/ and build-output/ are 1.2.0+.
    const pre120 = generation === "current" && versionOlderThan(installedVersion, NATIVE_FLOWS_MIN_VERSION)

    let flow_key
    let warnings = []
    let notes = []

    // ── Web ──────────────────────────────────────────────────────────────────
    if (p === "web") {
        if (m === "production" || m === "prod") {
            flow_key = "web_prod"
            if (!ctx.hasEcosystem)
                warnings.push(
                    "ecosystem.config.js not found — PM2 serve step will fail. Create one or use `catalyst serve` for local serving."
                )
        } else if (m === "staging" || m === "stag") {
            flow_key = "web_staging"
            if (!ctx.hasEcosystem)
                warnings.push("ecosystem.config.js not found — staging serve step will fail.")
        } else if (m === "build") {
            flow_key = "web_build"
        } else {
            flow_key = "web_dev"
        }

        notes.push(`Port: ${ctx.port || "not set in WEBVIEW_CONFIG"}`)
        notes.push(`useHttps: ${ctx.useHttps}`)
        if (ctx.accessControl.allowedUrls) {
            notes.push(`accessControl.allowedUrls: ${ctx.accessControl.allowedUrls.join(", ")}`)
        }
    }

    // ── Android ──────────────────────────────────────────────────────────────
    else if (p === "android") {
        // WEBVIEW_CONFIG.android is optional from 1.2.0 (appId, appName and url
        // are enough); before it, the build read everything from that block.
        if (pre120 && !ctx.hasAndroid) {
            warnings.push(
                `WEBVIEW_CONFIG.android block missing from config/config.json. catalyst-core ${installedVersion} reads sdkPath, emulatorName and buildType from it, so the Android build fails without it. From 1.2.0 the block is optional.`
            )
        }

        const isRelease = m === "release" || ctx.androidBuildType === "release"
        flow_key = isRelease ? "android_release" : "android_debug"
        if (!pre120) appIdentityWarnings(ctx, isRelease, warnings, "android")
        if (!pre120 && ctx.androidBuildType === "release") {
            warnings.push(
                'android.buildType "release" is deprecated: use `npm run android:release` and set buildType to "debug" or remove it.'
            )
        }

        if (ctx.wv.android?.sdkPath) notes.push(`sdkPath: ${ctx.wv.android.sdkPath}`)
        if (ctx.wv.android?.emulatorName) notes.push(`emulatorName: ${ctx.wv.android.emulatorName}`)
        if (ctx.wv.android?.buildOptimisation) notes.push("buildOptimisation: enabled")
    }

    // ── iOS ──────────────────────────────────────────────────────────────────
    else if (p === "ios") {
        if (pre120 && !ctx.hasIos) {
            warnings.push(
                `WEBVIEW_CONFIG.ios block missing from config/config.json. catalyst-core ${installedVersion} reads appBundleId and simulatorName from it, so the iOS build fails without it. From 1.2.0 the block is optional.`
            )
        }

        const isRelease = m === "release" || ctx.iosBuildType === "release"
        flow_key = isRelease ? "ios_release" : "ios_debug"
        if (!pre120) appIdentityWarnings(ctx, isRelease, warnings, "ios")
        if (!pre120 && ctx.iosBuildType === "release") {
            warnings.push(
                'ios.buildType "release" is deprecated: use `npm run ios:release` and set buildType to "debug" or remove it.'
            )
        }
        if (!pre120 && isRelease && !ctx.wv.ios?.developmentTeam && !ctx.wv.ios?.provisioningProfile) {
            // Not an error by itself: an installed App Store profile or the
            // Xcode account can still sign. Only a Mac with neither (CI) needs files.
            notes.push(
                "ios.developmentTeam and ios.provisioningProfile are not set. On a Mac the release can still sign with an installed App Store profile for this bundle id or the Apple account signed in to Xcode. In CI, with no one signed in, put a .p12 and its profile or an App Store Connect API key in credentials/ios/ (CATALYST_IOS_CREDENTIALS); with nothing to sign with, the release fails with IOS-010."
            )
        }
        if (ctx.hasGoogleSignIn && !ctx.wv.googleSignIn?.iosClientId) {
            warnings.push(
                "googleSignIn.enabled=true but iosClientId may be missing. Check WEBVIEW_CONFIG.googleSignIn.iosClientId."
            )
        }
        if (isRelease && ctx.hasNotifications) {
            warnings.push(
                "Push notifications are enabled: review the generated aps-environment entitlement and the release provisioning profile."
            )
        }

        if (ctx.wv.ios?.simulatorName) notes.push(`simulatorName: ${ctx.wv.ios.simulatorName}`)
        if (ctx.wv.ios?.developmentTeam) notes.push(`developmentTeam: ${ctx.wv.ios.developmentTeam}`)
        if (ctx.hasGoogleSignIn) notes.push("googleSignIn: enabled")
    } else {
        return { error: `Unknown platform "${platform}". Use: web | android | ios` }
    }

    if (pre120 && (p === "android" || p === "ios")) {
        notes.push(
            `catalyst-core ${installedVersion} predates 1.2.0, so these are the buildApp:${p} steps. catalyst-core 1.2.0 adds npm run ${p} and npm run ${p}:release, signing from credentials/${p}/ and outputs in build-output/; see the knowledge base entry 'Upgrading catalyst-core 1.1.x to 1.2.0'.`
        )
    }

    // ── Related errors (debug assist) ────────────────────────────────────────
    const errorKeywords = [p, flow_key.replace("_", " ")]
    if (symptom) errorKeywords.push(...symptom.toLowerCase().split(/\s+/))
    const related_errors = getKnownErrors(errorKeywords)

    return {
        platform: p,
        mode: flow_key,
        project_root: catalystRoot.dir,
        catalyst_version: catalystRoot.catalystVersion,
        catalyst_generation: generation,
        steps:
            generation === "legacy" && LEGACY_WEB_FLOWS[flow_key]
                ? LEGACY_WEB_FLOWS[flow_key]
                : pre120 && PRE_120_NATIVE_FLOWS[flow_key]
                  ? PRE_120_NATIVE_FLOWS[flow_key]
                  : MASTER_FLOWS[flow_key],
        project_config: notes,
        warnings: warnings.length ? warnings : undefined,
        related_errors: related_errors.length ? related_errors : undefined,
    }
}

// ─── Tool: get_architecture_diagram ─────────────────────────────────────────

function handle_get_architecture_diagram({ feature, symptom } = {}) {
    const catalystRoot = findCatalystRoot()
    if (!catalystRoot) {
        return { error: "No catalyst-core project found. Run from inside a Catalyst app." }
    }

    const ctx = getProjectContext(catalystRoot.dir)
    const generation = catalystGeneration(catalystRoot.installedVersion || catalystRoot.catalystVersion)

    // Match feature to a diagram key
    const f = (feature || "").toLowerCase()
    let diagram_key = null

    if (/universal|webview|native.*app|app.*arch/i.test(f)) diagram_key = "universal_app"
    else if (/request|fetch|data.*fetch|transport|api.*flow/i.test(f)) diagram_key = "request_lifecycle"
    else if (/build.*pipe|pipeline|webpack|compile|prepare/i.test(f)) diagram_key = "build_pipeline"
    else if (/bridge|postmessage|js.*native|native.*js/i.test(f)) diagram_key = "bridge_architecture"
    else if (/rout|navigation|page.*flow/i.test(f)) diagram_key = "routing"

    if (!diagram_key) {
        // Fall back: search KB for the feature
        const rows = _db
            .prepare(
                `
      SELECT title, content, section FROM framework_knowledge
      WHERE title LIKE ? OR content LIKE ?
      ORDER BY id LIMIT 5
    `
            )
            .all(`%${feature}%`, `%${feature}%`)

        return {
            feature,
            matched_diagram: null,
            note: `No master diagram for "${feature}". Here are related KB entries:`,
            kb_matches: rows,
        }
    }

    if (diagram_key === "build_pipeline" && generation === "unknown") {
        return {
            error: "catalyst_version_required",
            message: `Build architecture differs between legacy 0.2.x and current ${VITE_RUNTIME_VERSION}+. Confirm the target Catalyst version.`,
        }
    }

    const diagram =
        diagram_key === "build_pipeline" && generation === "legacy"
            ? LEGACY_BUILD_PIPELINE
            : MASTER_DIAGRAMS[diagram_key]

    // ── Annotate with project-specific context ────────────────────────────────
    const project_context = []

    if (diagram_key === "universal_app") {
        project_context.push(`Port: ${ctx.port || "not configured"}`)
        project_context.push(`useHttps: ${ctx.useHttps}`)
        project_context.push(`Android configured: ${ctx.hasAndroid}`)
        project_context.push(`iOS configured: ${ctx.hasIos}`)
        if (ctx.hasGoogleSignIn) project_context.push("googleSignIn: enabled")
        const { readJson } = makeProjectHelpers(catalystRoot.dir)
        const splash = (readJson("config/config.json") || {}).WEBVIEW_CONFIG?.splashScreen
        if (splash)
            project_context.push(`splashScreen: configured (duration: ${splash.duration || "default"})`)
    }

    if (diagram_key === "request_lifecycle") {
        project_context.push(
            `allowedUrls: ${(ctx.accessControl.allowedUrls || []).join(", ") || "none configured"}`
        )
        project_context.push(`accessControl.enabled: ${ctx.accessControl.enabled ?? "not set"}`)
        project_context.push(`port: ${ctx.port || "not set"}`)
    }

    if (diagram_key === "build_pipeline") {
        project_context.push(`catalyst version: ${catalystRoot.catalystVersion}`)
        project_context.push(`android build type: ${ctx.androidBuildType || "not configured"}`)
        project_context.push(`iOS build type: ${ctx.iosBuildType || "not configured"}`)
    }

    if (diagram_key === "routing") {
        const { grepSrc } = makeProjectHelpers(catalystRoot.dir)
        const routeFiles = grepSrc(/RouterDataProvider|createBrowserRouter|<Route/)
        project_context.push(
            `RouterDataProvider found in: ${routeFiles.length ? routeFiles.slice(0, 3).join(", ") : "not detected"}`
        )
    }

    // ── Related errors ────────────────────────────────────────────────────────
    const errorKeywords = [diagram_key.replace(/_/g, " ")]
    if (symptom) errorKeywords.push(...symptom.toLowerCase().split(/\s+/))
    const related_errors = getKnownErrors(errorKeywords)

    return {
        feature,
        catalyst_generation: generation,
        matched_diagram: diagram_key,
        title: diagram.title,
        description: diagram.description,
        layers: diagram.layers,
        flow: diagram.flow,
        configurable_today: diagram.configurable_today || undefined,
        known_pitfalls: diagram.known_pitfalls || undefined,
        project_context,
        related_errors: related_errors.length ? related_errors : undefined,
    }
}

module.exports = {
    init,
    handle_get_build_flow,
    handle_get_architecture_diagram,
    appIdentityWarnings,
    MASTER_FLOWS,
}
