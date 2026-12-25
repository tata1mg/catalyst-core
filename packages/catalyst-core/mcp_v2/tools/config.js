"use strict"
const fs = require("fs")
const os = require("os")
const path = require("path")
const {
    versionOlderThan,
    installedCatalystVersion,
    checkSingleAppIcon,
    hasAndroidSizedIcons,
    hasIosSizedIcons,
} = require("../lib/helpers")

// The release that added appId/url, NATIVE-010 and public/icon.png.
const NATIVE_120 = "1.2.0"
// The release that added ios.deviceFamily, IOS-016 and IOS-017.
const DEVICE_FAMILY_VERSION = "1.3.2"
const IOS_DEVICE_FAMILIES = ["iphone", "ipad", "universal"]

let _projectInfo

function init(projectInfo) {
    _projectInfo = projectInfo
}

function projectPath(root, rel) {
    const normalized = path.normalize(rel)
    if (path.isAbsolute(normalized) || normalized === ".." || normalized.startsWith(`..${path.sep}`)) {
        return null
    }
    return `${root}${path.sep}${normalized}`
}

/** This machine's own addresses and hostname, as nativeConfig.js localMachineHosts() sees them. */
function _machineAddresses() {
    const hosts = new Set()
    try {
        for (const entries of Object.values(os.networkInterfaces())) {
            for (const entry of entries || []) hosts.add(String(entry.address).toLowerCase())
        }
        hosts.add(os.hostname().toLowerCase())
    } catch {
        // Nothing to compare against.
    }
    return hosts
}

// 10/8, 172.16/12, 192.168/16 and link-local 169.254/16, as in
// planLanAddressMigration (src/native/setupServer.js).
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/
const PRIVATE_LAN_IPV4 = /^(?:10|172\.(?:1[6-9]|2\d|3[01])|192\.168|169\.254)\./

/**
 * True when WEBVIEW_CONFIG.LOCAL_IP is a private IPv4 address that
 * NODE_SERVER_HOSTNAME also holds: an older setup wrote this machine's LAN
 * address (maybe from another network) into both. The first debug build on
 * catalyst-core 1.2.0 puts localhost back, once per checkout, unless
 * allowPrivateHost is true.
 */
function isStaleLanAddress(config) {
    const wv = config?.WEBVIEW_CONFIG || {}
    if (wv.allowPrivateHost === true) return false
    const localIp = typeof wv.LOCAL_IP === "string" ? wv.LOCAL_IP.trim() : ""
    return (
        IPV4.test(localIp) &&
        PRIVATE_LAN_IPV4.test(localIp) &&
        typeof config.NODE_SERVER_HOSTNAME === "string" &&
        config.NODE_SERVER_HOSTNAME.trim() === localIp
    )
}

const STALE_LAN_ADDRESS_MESSAGE = (ip) =>
    `WEBVIEW_CONFIG.LOCAL_IP and NODE_SERVER_HOSTNAME are both "${ip}", a LAN address an older setup saved. If this machine's address has changed, the dev server cannot start on it and the app cannot reach it. The first debug build on catalyst-core 1.2.0 (npm run android or npm run ios) puts localhost back in both and prints the change, but only once per checkout (recorded in .catalyst/local.json). If this checkout already ran a 1.2.0 debug build (for example a canary), set WEBVIEW_CONFIG.LOCAL_IP and NODE_SERVER_HOSTNAME to "localhost" by hand (or to this machine's current IP for a phone on the same Wi-Fi).`

function handle_check_config({ project_path, platform = "both" } = {}) {
    const root = project_path || _projectInfo.dir
    const configPath = path.join(root, "config", "config.json")
    const catalystVersion =
        (_projectInfo && root === _projectInfo.dir && _projectInfo.installedVersion) ||
        installedCatalystVersion(root)
    // Unknown counts as current: the checks then describe the latest builds.
    const before120 = Boolean(catalystVersion) && versionOlderThan(catalystVersion, NATIVE_120)
    const issues = []
    const warnings = []
    const passed = []

    if (!fs.existsSync(configPath)) {
        return {
            project_path: root,
            platform,
            config_found: false,
            config_path: configPath,
            issues: [
                {
                    field: "config/config.json",
                    severity: "error",
                    message:
                        "config/config.json not found. catalyst-core requires this file at project root/config/config.json.",
                },
            ],
            warnings: [],
            passed: [],
            summary: { errors: 1, warnings: 0, passed: 0, valid: false },
        }
    }

    let config
    try {
        config = JSON.parse(fs.readFileSync(configPath, "utf8"))
    } catch (e) {
        return {
            project_path: root,
            platform,
            config_found: true,
            config_path: configPath,
            issues: [
                {
                    field: "config/config.json",
                    severity: "error",
                    message: `config/config.json is not valid JSON: ${e.message}`,
                },
            ],
            warnings: [],
            passed: [],
            summary: { errors: 1, warnings: 0, passed: 0, valid: false },
        }
    }

    // ── Top-level required fields ──────────────────────────────────────────────
    if (config.NODE_SERVER_PORT === undefined) {
        issues.push({
            field: "NODE_SERVER_PORT",
            severity: "error",
            message: "NODE_SERVER_PORT is required. Set to the port your web server runs on (e.g. 3000).",
        })
    } else if (typeof config.NODE_SERVER_PORT !== "number") {
        issues.push({
            field: "NODE_SERVER_PORT",
            severity: "error",
            message: `NODE_SERVER_PORT must be a number, got ${typeof config.NODE_SERVER_PORT}.`,
        })
    } else {
        passed.push({ field: "NODE_SERVER_PORT", value: config.NODE_SERVER_PORT })
    }

    // The keys `catalyst start`, `build` and `serve` refuse to start without
    // (validateConfigFile in src/server/utils/validator.ts). NODE_SERVER_PORT
    // is checked above.
    for (const key of [
        "NODE_SERVER_HOSTNAME",
        "BUILD_OUTPUT_PATH",
        "PUBLIC_STATIC_ASSET_PATH",
        "PUBLIC_STATIC_ASSET_URL",
        "CLIENT_ENV_VARIABLES",
    ]) {
        if (config[key] === undefined) {
            issues.push({
                field: key,
                severity: "error",
                message: `${key} is required: catalyst start, build and serve exit before starting without it.`,
            })
        }
    }

    // API_URL is the app's own key: the template ships it empty and lists it
    // in CLIENT_ENV_VARIABLES, and nothing in catalyst-core requires it.
    if (config.API_URL !== undefined && config.API_URL !== null && typeof config.API_URL !== "string") {
        warnings.push({
            field: "API_URL",
            message: `API_URL is usually a string (your backend's base URL), got ${typeof config.API_URL}.`,
        })
    } else if (config.API_URL) {
        passed.push({ field: "API_URL", value: config.API_URL })
    }

    if (!config.WEBVIEW_CONFIG) {
        issues.push({
            field: "WEBVIEW_CONFIG",
            severity: "error",
            message: "WEBVIEW_CONFIG object is required. Missing this will prevent native builds.",
        })
        return _buildResult({ root, configPath, platform, config, issues, warnings, passed })
    } else {
        passed.push({ field: "WEBVIEW_CONFIG", note: "block present" })
    }

    const wc = config.WEBVIEW_CONFIG

    // ── App identity and production URL (catalyst-core 1.2.0+) ─────────────────
    // appName applies to both platforms and wins over the per-platform appName.
    // appId applies to both platforms, but a platform key wins over it
    // (android.packageName; ios.bundleIdentifier, then ios.appBundleId). url is
    // the origin a release build loads; debug builds ignore it.
    const PLACEHOLDER_APP_IDS = [
        "io.yourname.androidproject",
        "com.catalyst.framework.app",
        "com.debug.webview",
    ]
    const isPlaceholderId = (id) =>
        String(id).toLowerCase().startsWith("com.example.") ||
        PLACEHOLDER_APP_IDS.includes(String(id).toLowerCase())
    const legacyAppId = wc.android?.packageName || wc.ios?.bundleIdentifier || wc.ios?.appBundleId
    const appId = typeof wc.appId === "string" && wc.appId.trim() ? wc.appId.trim() : null
    if (appId) {
        if (isPlaceholderId(appId)) {
            warnings.push({
                field: "WEBVIEW_CONFIG.appId",
                message: `appId "${appId}" is a placeholder. Debug builds work; a release build in a terminal asks for your own id once and saves it, and without a terminal refuses it (NATIVE-003). Set your own reverse-DNS id, e.g. "com.yourcompany.app"; it cannot change after the first store upload.`,
            })
        } else {
            passed.push({ field: "WEBVIEW_CONFIG.appId", value: appId })
        }
    } else if (!legacyAppId) {
        warnings.push({
            field: "WEBVIEW_CONFIG.appId",
            message:
                'WEBVIEW_CONFIG.appId not set. It is the Android application id and the iOS bundle id (e.g. "com.yourcompany.app"); a release build in a terminal asks for it once and saves it, and without a terminal refuses to ship without one (NATIVE-003).',
        })
    }
    if (typeof wc.appName === "string" && wc.appName.trim()) {
        passed.push({ field: "WEBVIEW_CONFIG.appName", value: wc.appName })
    }
    if (wc.url) {
        let parsed = null
        try {
            parsed = new URL(String(wc.url))
        } catch {
            parsed = null
        }
        // The same rules as parseAppUrl in src/native/nativeConfig.js.
        let urlProblem = null
        if (!String(wc.url).trim()) {
            urlProblem = "is empty"
        } else if (!parsed) {
            urlProblem = "is not a URL (expected e.g. https://shop.acme.com)"
        } else if (!["http:", "https:"].includes(parsed.protocol)) {
            urlProblem = "must start with https:// or http://"
        } else if (parsed.username || parsed.password) {
            urlProblem = "must not contain a user name or password"
        } else if ((parsed.pathname && parsed.pathname !== "/") || parsed.search || parsed.hash) {
            urlProblem = "must be an origin only, without a path, query or fragment"
        } else if (!parsed.hostname) {
            urlProblem = "has no host"
        } else if (parsed.protocol === "https:" && parsed.port && parsed.port !== "443") {
            urlProblem = "uses HTTPS on a port other than 443"
        }
        if (urlProblem) {
            issues.push({
                field: "WEBVIEW_CONFIG.url",
                severity: "error",
                message: `WEBVIEW_CONFIG.url "${wc.url}" ${urlProblem}. Use an http(s) origin, e.g. "https://shop.acme.com". A release build fails with NATIVE-004.`,
            })
        } else if (
            /^(localhost|::1|0\.0\.0\.0)$|^(127|10|192\.168|169\.254|172\.(1[6-9]|2\d|3[01]))\.|\.local(host)?$/i.test(
                parsed.hostname.replace(/^\[|\]$/g, "")
            ) &&
            wc.allowPrivateHost !== true
        ) {
            warnings.push({
                field: "WEBVIEW_CONFIG.url",
                message: `WEBVIEW_CONFIG.url "${wc.url}" is a local or private host. A release build refuses it (NATIVE-001) unless WEBVIEW_CONFIG.allowPrivateHost is true.`,
            })
        } else {
            passed.push({ field: "WEBVIEW_CONFIG.url", value: wc.url })
        }
    } else if (wc.bundled === true && platform === "android") {
        passed.push({ field: "WEBVIEW_CONFIG.bundled", value: true })
    } else {
        warnings.push({
            field: "WEBVIEW_CONFIG.url",
            message:
                'WEBVIEW_CONFIG.url not set. Release builds load this production origin (e.g. "https://shop.acme.com"); without it they fall back to LOCAL_IP/port/useHttps. Debug builds do not need it.',
        })
    }

    // ── WEBVIEW_CONFIG.LOCAL_IP ───────────────────────────────────────────────
    // With LOCAL_IP localhost, debug builds reach the dev server on their own
    // (adb reverse on Android, localhost on the simulator, <mac>.local on an
    // iPhone). A real host (public, or a private VPN/LAN staging server) is
    // loaded by debug builds instead. This machine's own address, saved by an
    // older setup, is put back to localhost by the first debug build (once
    // per checkout).
    const localIp = String(wc.LOCAL_IP || "")
        .trim()
        .toLowerCase()
    if (localIp && !["localhost", "127.0.0.1", "::1", "0.0.0.0"].includes(localIp)) {
        if (isStaleLanAddress(config)) {
            warnings.push({
                field: "WEBVIEW_CONFIG.LOCAL_IP",
                message: STALE_LAN_ADDRESS_MESSAGE(wc.LOCAL_IP),
            })
        } else if (_machineAddresses().has(localIp)) {
            warnings.push({
                field: "WEBVIEW_CONFIG.LOCAL_IP",
                message: `WEBVIEW_CONFIG.LOCAL_IP is "${wc.LOCAL_IP}", this machine's own address, so debug builds use the dev server. The first 1.2.0 debug build puts it back to "localhost", once per checkout; if this checkout already ran one (for example a canary), set it to "localhost" by hand. Put the production address in WEBVIEW_CONFIG.url.`,
            })
        } else {
            passed.push({
                field: "WEBVIEW_CONFIG.LOCAL_IP",
                value: wc.LOCAL_IP,
                note: 'debug builds load this host instead of the dev server; set it to "localhost" to develop against the dev server',
            })
        }
    } else {
        passed.push({ field: "WEBVIEW_CONFIG.LOCAL_IP", value: wc.LOCAL_IP || "localhost (default)" })
    }

    // ── WEBVIEW_CONFIG.appInfo (optional) ─────────────────────────────────────
    // A free-form string useDeviceInfo() reports. The iOS build writes "" when
    // it is missing (buildIos/config.js), so nothing breaks without it.
    if (wc.appInfo) {
        passed.push({ field: "WEBVIEW_CONFIG.appInfo", value: wc.appInfo })
    }

    // ── WEBVIEW_CONFIG.port ────────────────────────────────────────────────────
    if (wc.port === undefined) {
        issues.push({
            field: "WEBVIEW_CONFIG.port",
            severity: "error",
            message:
                "WEBVIEW_CONFIG.port is required. Must match NODE_SERVER_PORT (e.g. 3000). The native WebView connects to this port.",
        })
    } else if (
        !(typeof wc.port === "number" || (typeof wc.port === "string" && /^\d+$/.test(wc.port.trim()))) ||
        !(Number(wc.port) >= 1 && Number(wc.port) <= 65535)
    ) {
        // The template ships "3005": both shells read it as text.
        issues.push({
            field: "WEBVIEW_CONFIG.port",
            severity: "error",
            message: `WEBVIEW_CONFIG.port must be a port number from 1 to 65535 (a number or a string such as "3005"), got ${JSON.stringify(wc.port)}.`,
        })
    } else {
        if (config.NODE_SERVER_PORT !== undefined && Number(wc.port) !== Number(config.NODE_SERVER_PORT)) {
            warnings.push({
                field: "WEBVIEW_CONFIG.port",
                message: `WEBVIEW_CONFIG.port (${wc.port}) does not match NODE_SERVER_PORT (${config.NODE_SERVER_PORT}). WebView may connect to wrong port.`,
            })
        } else {
            passed.push({ field: "WEBVIEW_CONFIG.port", value: wc.port })
        }
    }

    // ── accessControl (optional) ───────────────────────────────────────────────
    // Both shells default to accessControlEnabled = false, and the template
    // ships without the block, so its absence is a suggestion, not an error.
    // An empty allowlist only matters once it is enabled. iOS also accepts a
    // comma-separated string.
    const allowedUrlList = (value) =>
        Array.isArray(value)
            ? value
            : typeof value === "string"
              ? value
                    .split(",")
                    .map((u) => u.trim())
                    .filter(Boolean)
              : []
    if (!wc.accessControl) {
        warnings.push({
            field: "WEBVIEW_CONFIG.accessControl",
            message:
                'Optional: no accessControl block, so the WebView may load any URL. To keep navigation inside your domains, add { "enabled": true, "allowedUrls": [...] }. Debug builds add the dev server to allowedUrls themselves.',
        })
    } else {
        const allowedUrls = allowedUrlList(wc.accessControl.allowedUrls)
        if (!wc.accessControl.enabled) {
            warnings.push({
                field: "WEBVIEW_CONFIG.accessControl.enabled",
                message: "accessControl.enabled is not true, so allowedUrls is ignored and any URL may load.",
            })
        } else {
            passed.push({ field: "WEBVIEW_CONFIG.accessControl.enabled", value: true })
        }
        if (allowedUrls.length === 0 && wc.accessControl.enabled) {
            issues.push({
                field: "WEBVIEW_CONFIG.accessControl.allowedUrls",
                severity: "error",
                message:
                    "allowedUrls is empty. When accessControl is enabled and allowedUrls is empty, ALL URLs are blocked — including your own API calls. App will hang on every network request.",
            })
        } else if (allowedUrls.length) {
            const hasLocalhost = allowedUrls.some((u) => String(u).includes("localhost"))
            if (!hasLocalhost) {
                warnings.push({
                    field: "WEBVIEW_CONFIG.accessControl.allowedUrls",
                    message:
                        'No localhost entry in allowedUrls. If your app uses the localhost server transport (file downloads, progress tracking), add "http://localhost:*" to allowedUrls.',
                })
            }
            passed.push({
                field: "WEBVIEW_CONFIG.accessControl.allowedUrls",
                value: `${allowedUrls.length} entries${hasLocalhost ? " (localhost included)" : ""}`,
            })
        }
    }

    // ── Android fields ─────────────────────────────────────────────────────────
    // Everything here is optional: buildApp:android finds or installs the SDK,
    // JDK and emulator itself, after asking (or with --yes / --accept-licenses).
    if ((platform === "android" || platform === "both") && wc.android) {
        const a = wc.android
        if (a.sdkPath && !fs.existsSync(a.sdkPath.replace(/^~(?=$|\/)/, process.env.HOME || "~"))) {
            warnings.push({
                field: "WEBVIEW_CONFIG.android.sdkPath",
                message: `android.sdkPath "${a.sdkPath}" does not exist on this machine. Remove it to let the build use ANDROID_HOME, ANDROID_SDK_ROOT or the default SDK location (and install the SDK there).`,
            })
        } else if (a.sdkPath) {
            passed.push({ field: "WEBVIEW_CONFIG.android.sdkPath", value: a.sdkPath })
        }
        if (a.emulatorName)
            passed.push({ field: "WEBVIEW_CONFIG.android.emulatorName", value: a.emulatorName })
        if (!wc.appName && a.appName)
            passed.push({ field: "WEBVIEW_CONFIG.android.appName", value: a.appName })
        // packageName wins over appId for Android.
        if (a.packageName && isPlaceholderId(a.packageName)) {
            warnings.push({
                field: "WEBVIEW_CONFIG.android.packageName",
                message: `android.packageName "${a.packageName}" is a placeholder and wins over WEBVIEW_CONFIG.appId. Remove it to use appId, or set your own id; a release build refuses it (NATIVE-003).`,
            })
        } else if (a.packageName) {
            passed.push({ field: "WEBVIEW_CONFIG.android.packageName", value: a.packageName })
        }
        if (String(a.buildType || "").toLowerCase() === "release") {
            warnings.push({
                field: "WEBVIEW_CONFIG.android.buildType",
                message:
                    'android.buildType "release" is deprecated. Use `npm run android:release` (catalyst buildApp:android --release) and set buildType back to "debug" or remove it.',
            })
        }
        const keystoreBlocks = [a.keystore, a.keystoreConfig].filter(Boolean)
        if (keystoreBlocks.some((block) => block.storePassword || block.keyPassword)) {
            warnings.push({
                field: "WEBVIEW_CONFIG.android.keystoreConfig",
                message:
                    "Keystore passwords in config.json are not used for signing. The upload key lives in credentials/android/ (created by the first release build in a terminal; CI uses the CATALYST_ANDROID_CREDENTIALS secret from `catalyst credentials:export android`). Delete the passwords.",
            })
        }
        if (a.cachePattern !== undefined && typeof a.cachePattern !== "string") {
            warnings.push({
                field: "WEBVIEW_CONFIG.android.cachePattern",
                message: `android.cachePattern should be a comma-separated glob string (e.g. "*.css,*.js,*.png"), got ${typeof a.cachePattern}.`,
            })
        } else if (a.cachePattern) {
            passed.push({ field: "WEBVIEW_CONFIG.android.cachePattern", value: a.cachePattern })
        }
        if (a.security && typeof a.security.allowBackup !== "boolean") {
            warnings.push({
                field: "WEBVIEW_CONFIG.android.security.allowBackup",
                message:
                    "android.security.allowBackup should be a boolean. Controls Google cloud backup of app data.",
            })
        }
    }

    // ── iOS fields ─────────────────────────────────────────────────────────────
    // buildApp:ios picks an existing iPhone simulator (ios.simulatorName
    // first), creates "Catalyst iPhone" only when there is none, and
    // finishes Xcode setup itself. Signing files live
    // in credentials/ios/ (CI: CATALYST_IOS_CREDENTIALS), never in config.json.
    if (platform === "ios" || platform === "both") {
        const ios = wc.ios || {}
        // bundleIdentifier, then appBundleId, wins over appId for iOS.
        const iosKey = ios.bundleIdentifier ? "bundleIdentifier" : ios.appBundleId ? "appBundleId" : null
        if (iosKey) {
            const iosId = String(ios[iosKey])
            if (!/^[a-z0-9][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*){1,}$/i.test(iosId)) {
                // From 1.2.0 the build checks the id first and stops with NATIVE-010;
                // before, it reached Xcode unchecked.
                const finding = {
                    field: `WEBVIEW_CONFIG.ios.${iosKey}`,
                    message: before120
                        ? `${iosKey} "${iosId}" is not a valid iOS bundle id: use letters, digits, "-" and "." only, like "com.company.app". It wins over WEBVIEW_CONFIG.appId. From catalyst-core 1.2.0 every iOS build fails on it with NATIVE-010.`
                        : `${iosKey} "${iosId}" is not a valid iOS bundle id, so every iOS build fails with NATIVE-010 (catalyst-core 1.2.0+). Use letters, digits, "-" and "." only, like "${iosId.replace(/_/g, "")}". It wins over WEBVIEW_CONFIG.appId.`,
                }
                if (platform === "ios" && !before120) issues.push({ ...finding, severity: "error" })
                else warnings.push(finding)
            } else if (isPlaceholderId(iosId)) {
                warnings.push({
                    field: `WEBVIEW_CONFIG.ios.${iosKey}`,
                    message: `ios.${iosKey} "${iosId}" is a placeholder and wins over WEBVIEW_CONFIG.appId. Remove it to use appId, or set your own id; a release build refuses it (NATIVE-003).`,
                })
            } else {
                passed.push({ field: `WEBVIEW_CONFIG.ios.${iosKey}`, value: iosId })
            }
        } else if (appId && appId.includes("_")) {
            // Valid on Android, but an iOS bundle id allows only letters,
            // digits, "-" and ".". A breaking change in 1.2.0: every iOS build
            // now stops with NATIVE-010 instead of passing the id to Xcode.
            const finding = {
                field: "WEBVIEW_CONFIG.appId",
                message: `appId "${appId}" has an underscore, which an iOS bundle id cannot contain. Since catalyst-core 1.2.0 every iOS build fails on it with NATIVE-010 (1.1.x and earlier passed it to Xcode unchecked). Set WEBVIEW_CONFIG.ios.bundleIdentifier to an id without one (e.g. "${appId.replace(/_/g, "")}"); it wins over appId on iOS, and Android keeps appId.`,
            }
            if (platform === "ios") issues.push({ ...finding, severity: "error" })
            else warnings.push(finding)
        }
        if (ios.simulatorName)
            passed.push({ field: "WEBVIEW_CONFIG.ios.simulatorName", value: ios.simulatorName })
        if (String(ios.buildType || "").toLowerCase() === "release") {
            warnings.push({
                field: "WEBVIEW_CONFIG.ios.buildType",
                message:
                    'ios.buildType "release" is deprecated. Use `npm run ios:release` (catalyst buildApp:ios --release) and set buildType back to "debug" or remove it.',
            })
        }
        if (ios.developmentTeam) {
            passed.push({ field: "WEBVIEW_CONFIG.ios.developmentTeam", value: ios.developmentTeam })
        } else {
            warnings.push({
                field: "WEBVIEW_CONFIG.ios.developmentTeam",
                message:
                    "ios.developmentTeam not set. The simulator does not need it, but a physical iPhone (--device) and a release with cloud or Xcode-account signing do (IOS-010). Set your 10-character Apple team ID.",
            })
        }
        // iOS reads an array of patterns; a string becomes one literal
        // pattern (not split on commas, unlike android.cachePattern).
        const iosPattern = ios.cachePattern
        const iosPatternOk = Array.isArray(iosPattern)
            ? iosPattern.every((item) => typeof item === "string")
            : typeof iosPattern === "string"
        if (iosPattern !== undefined && !iosPatternOk) {
            warnings.push({
                field: "WEBVIEW_CONFIG.ios.cachePattern",
                message: `ios.cachePattern should be an array of glob strings (e.g. ["*.css", "*.js"]), got ${JSON.stringify(iosPattern)}.`,
            })
        } else if (typeof iosPattern === "string" && iosPattern.includes(",")) {
            warnings.push({
                field: "WEBVIEW_CONFIG.ios.cachePattern",
                message: `ios.cachePattern "${iosPattern}" is one literal pattern on iOS, not a comma-separated list. Use an array, e.g. ["*.css", "*.js"].`,
            })
        } else if (iosPattern && iosPattern.length) {
            passed.push({ field: "WEBVIEW_CONFIG.ios.cachePattern", value: iosPattern })
        }

        // ios.deviceFamily (catalyst-core 1.3.2+): iphone, ipad or universal.
        // Without it, and on older versions, the app targets iPhone and iPad.
        const family = ios.deviceFamily
        const familyName = typeof family === "string" ? family.trim().toLowerCase() : family
        const familyUnset = family === undefined || family === null || familyName === ""
        const beforeDeviceFamily =
            Boolean(catalystVersion) && versionOlderThan(catalystVersion, DEVICE_FAMILY_VERSION)
        let targetsIpad = true
        if (beforeDeviceFamily) {
            if (!familyUnset)
                warnings.push({
                    field: "WEBVIEW_CONFIG.ios.deviceFamily",
                    message: `ios.deviceFamily works from catalyst-core ${DEVICE_FAMILY_VERSION}; ${catalystVersion} ignores it and builds for iPhone and iPad.`,
                })
        } else if (!familyUnset && !IOS_DEVICE_FAMILIES.includes(familyName)) {
            issues.push({
                field: "WEBVIEW_CONFIG.ios.deviceFamily",
                severity: "error",
                message: `ios.deviceFamily ${JSON.stringify(family)} is not a device family, so the build fails with IOS-016. Use "iphone", "ipad" or "universal".`,
            })
        } else if (!familyUnset) {
            targetsIpad = familyName !== "iphone"
            passed.push({ field: "WEBVIEW_CONFIG.ios.deviceFamily", value: familyName })
        }
        // The sized icons are iPhone sizes only; App Store Connect wants iPad
        // icons from an app that targets iPad.
        if (targetsIpad && hasIosSizedIcons(root)) {
            warnings.push({
                field: "public/ios/appIcons",
                message: beforeDeviceFamily
                    ? `The app targets iPhone and iPad, but the sized icons in public/ios/appIcons cover iPhone only, so App Store Connect rejects the upload for missing iPad icons. Replace them with a single 1024x1024 public/icon.png, or upgrade to catalyst-core ${DEVICE_FAMILY_VERSION} and set ios.deviceFamily to "iphone".`
                    : 'The app targets iPad (ios.deviceFamily is "ipad" or "universal", and a config without the key is universal), but the sized icons in public/ios/appIcons cover iPhone only. A release for App Store Connect fails with IOS-017. For an iPhone-only app set ios.deviceFamily to "iphone"; to keep iPad, replace the sized icons with a single 1024x1024 public/icon.png.',
            })
        }
    }

    // ── splashScreen (inside WEBVIEW_CONFIG; the native builds read only that) ──
    const splash = wc.splashScreen
    const hasSplashHtml = fs.existsSync(path.join(root, "public", "splashscreen.html"))
    if (!splash) {
        warnings.push({
            field: "WEBVIEW_CONFIG.splashScreen",
            message: config.splashScreen
                ? "splashScreen is at the top level of config/config.json, where the native builds never read it. Move it into WEBVIEW_CONFIG.splashScreen."
                : `WEBVIEW_CONFIG.splashScreen not set, so the native splash screen is off${hasSplashHtml ? " and public/splashscreen.html is ignored" : ""}. Add WEBVIEW_CONFIG.splashScreen (e.g. { "backgroundColor": "#ffffff" }) to turn it on.`,
        })
    } else {
        // Images are optional: Android falls back to the launcher icon, iOS to a loader.
        const found = (dir, exts) =>
            exts
                .map((ext) => `public/${dir}/splashscreen.${ext}`)
                // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - root is the local project root; f comes from a fixed candidate list.
                .find((f) => fs.existsSync(path.join(root, f)))
        const androidImage = found("android", ["png", "jpg", "jpeg", "gif", "bmp", "webp"])
        const iosImage = found("ios", ["png", "jpg", "jpeg"])
        passed.push({
            field: "WEBVIEW_CONFIG.splashScreen",
            note: `android image: ${androidImage || "none (launcher icon)"}, ios image: ${iosImage || "none (loader)"}`,
        })
        // Same rule as the iOS build (buildIos/config.js): anything else is ignored with a warning.
        const { minDuration } = splash
        if (
            minDuration !== undefined &&
            !(typeof minDuration === "number" && Number.isFinite(minDuration) && minDuration >= 0)
        ) {
            warnings.push({
                field: "WEBVIEW_CONFIG.splashScreen.minDuration",
                message: `splashScreen.minDuration must be a non-negative number of milliseconds. Got ${JSON.stringify(minDuration)}; the build ignores it and uses 0.`,
            })
        }
        if (hasSplashHtml) {
            passed.push({
                field: "public/splashscreen.html",
                note: `HTML splash on (catalyst-core 1.0.2+): shown after the native image until the first page loads, for at least minDuration (${minDuration || 0} ms), at most 10 s; duration is ignored`,
            })
        }
    }

    // ── App icon (public/icon.png, catalyst-core 1.2.0+) ──────────────────────
    // Each build prefers its sized icons (public/android/appIcons icon-<density>,
    // public/ios/appIcons), then public/icon.png, then a placeholder. Same
    // checks as src/native/appIcon.js: a PNG, square, at least 1024px
    // (ANDROID-010 / IOS-005); alpha fails an iOS release (IOS-006).
    {
        const platforms = platform === "both" ? ["android", "ios"] : [platform]
        const usesSingle = {
            android: !hasAndroidSizedIcons(root),
            ios: !hasIosSizedIcons(root),
        }
        const single = checkSingleAppIcon(root)
        const users = platforms.filter((p) => usesSingle[p])
        if (single && before120) {
            if (users.length)
                warnings.push({
                    field: "public/icon.png",
                    message: `public/icon.png is used as the app icon from catalyst-core 1.2.0; ${catalystVersion} ignores it, so ${users.join(" and ")} builds use ${users.length > 1 ? "their" : "its"} placeholder icon. Upgrade, or add sized icons in public/<platform>/appIcons.`,
                })
        } else if (single && users.length) {
            if (single.problem) {
                for (const p of users) {
                    issues.push({
                        field: "public/icon.png",
                        severity: "error",
                        message: `public/icon.png ${single.problem}, so ${p === "android" ? "Android" : "iOS"} builds fail with ${p === "android" ? "ANDROID-010" : "IOS-005"}. Replace it with a square PNG of at least 1024x1024 pixels, or add sized icons in public/${p}/appIcons.`,
                    })
                }
            } else if (single.info.hasAlpha && users.includes("ios")) {
                const finding = {
                    field: "public/icon.png",
                    message:
                        "public/icon.png has an alpha channel. Debug builds only warn, but an iOS release fails with IOS-006 because the App Store rejects icons with transparency. Flatten it onto a solid background.",
                }
                if (String((wc.ios || {}).buildType || "").toLowerCase() === "release")
                    issues.push({ ...finding, severity: "error" })
                else warnings.push(finding)
            } else {
                passed.push({
                    field: "public/icon.png",
                    note: `${single.info.width}x${single.info.height} PNG, the app icon for ${users.join(" and ")}`,
                })
            }
        } else if (!single && !before120 && users.length) {
            warnings.push({
                field: "public/icon.png",
                message: `No app icon for ${users.join(" and ")}, so the build uses the Catalyst placeholder. Add public/icon.png: a square PNG of at least 1024x1024 pixels with no transparency, used by both platforms.`,
            })
        }
    }

    // ── notifications (optional, validate if present) ─────────────────────────
    if (wc.notifications && wc.notifications.enabled) {
        const missingFirebase = ["google-services.json", "GoogleService-Info.plist"].filter((f) => {
            const filePath = projectPath(root, f)
            return !filePath || !fs.existsSync(filePath)
        })
        if (missingFirebase.length) {
            issues.push({
                field: "WEBVIEW_CONFIG.notifications",
                severity: "error",
                message: `notifications.enabled=true but Firebase config files missing: ${missingFirebase.join(", ")}. Native build will fail at compile time.`,
            })
        } else {
            passed.push({
                field: "WEBVIEW_CONFIG.notifications",
                note: "enabled=true and Firebase files present",
            })
        }
    }

    // ── ai (optional, on-device AI via catalyst-ai) ───────────────────────────
    if (wc.ai && wc.ai.enabled) {
        const aiPkg = path.join(root, "node_modules", "catalyst-ai", "package.json")
        if (!fs.existsSync(aiPkg)) {
            issues.push({
                field: "WEBVIEW_CONFIG.ai",
                severity: "error",
                message:
                    "ai.enabled=true but catalyst-ai is not installed. The native AI plugin is silently skipped and on-device AI will not work. Run: npm install catalyst-ai",
            })
        } else {
            passed.push({ field: "WEBVIEW_CONFIG.ai", note: "enabled=true and catalyst-ai installed" })
        }
        const browser = (config.AI_CONFIG && config.AI_CONFIG.browser) || {}
        const engine = browser.engine
        if (engine !== undefined && !["auto", "litert", "foundation-models"].includes(engine)) {
            issues.push({
                field: "AI_CONFIG.browser.engine",
                severity: "error",
                message: `Unknown engine "${engine}". Use "auto", "litert" (Gemma 4 E2B) or "foundation-models" (Apple, iOS 26+).`,
            })
        }
        if (browser.provider === "foundation-models" && platform === "android") {
            warnings.push({
                field: "AI_CONFIG.browser.provider",
                message:
                    "foundation-models is iOS-only (iOS 26+, Apple Intelligence devices). Android needs provider 'litert' or 'native'.",
            })
        }
    } else if (
        config.AI_CONFIG &&
        config.AI_CONFIG.browser &&
        /^(native|litert|foundation-models)$/.test(config.AI_CONFIG.browser.provider || "")
    ) {
        warnings.push({
            field: "WEBVIEW_CONFIG.ai.enabled",
            message: `AI_CONFIG.browser.provider is "${config.AI_CONFIG.browser.provider}" (on-device) but WEBVIEW_CONFIG.ai.enabled is not true — the native AI module is not built into the app.`,
        })
    }

    return _buildResult({ root, configPath, platform, config, issues, warnings, passed })
}

// Settings that only the JSON boolean true turns on (1.4.0): a string leaves them off without a message.
const BOOLEAN_ONLY_FLAGS = ["CLOUDFLARE_EARLY_HINTS_ENABLE", "PRELOAD_STATIC_IMPORTS_ENABLE"]

/** The version of a package installed in the app, or null. */
function _installedVersion(root, name) {
    try {
        // Resolved the way Node would from the app, so a hoisted workspace install is found too.
        const file = require.resolve(`${name}/package.json`, { paths: [root] })
        return JSON.parse(fs.readFileSync(file, "utf8")).version || null
    } catch {
        return null
    }
}

/** Web settings added in 1.4.0 that are easy to set in a way that silently does nothing. */
function _checkRenderingSettings(root, config, warnings) {
    for (const key of BOOLEAN_ONLY_FLAGS) {
        if (typeof config[key] === "string") {
            warnings.push({
                field: key,
                severity: "warning",
                message: `${key} is the string ${JSON.stringify(config[key])}. Only the JSON boolean true turns it on, so it is off. Write it without quotes.`,
            })
        }
    }
    if (config.PPR_ENABLE === true || config.PPR_ENABLE === "true") {
        const react = _installedVersion(root, "react-dom")
        const [major, minor] = (react || "").split(".").map(Number)
        if (Number.isFinite(major) && Number.isFinite(minor) && (major < 19 || (major === 19 && minor < 2))) {
            warnings.push({
                field: "PPR_ENABLE",
                severity: "warning",
                message: `PPR_ENABLE is on but react-dom ${react} is installed. Partial prerendering needs React 19.2 or newer; until then routes with renderMode "ppr" render on the streaming path. Run: npm install react@19.2.9 react-dom@19.2.9`,
            })
        }
    }
}

function _buildResult({ root, configPath, platform, config, issues, warnings, passed }) {
    if (config) _checkRenderingSettings(root, config, warnings)
    const errorCount = issues.filter((i) => i.severity === "error").length
    return {
        project_path: root,
        platform,
        config_found: true,
        config_path: configPath,
        issues,
        warnings,
        passed,
        summary: {
            errors: errorCount,
            warnings: warnings.length,
            passed: passed.length,
            valid: errorCount === 0,
            verdict:
                errorCount === 0
                    ? warnings.length === 0
                        ? "Config is valid."
                        : `Config is valid with ${warnings.length} warning(s).`
                    : `Config has ${errorCount} error(s) that will cause build or runtime failures.`,
        },
    }
}

module.exports = { init, handle_check_config, isStaleLanAddress, STALE_LAN_ADDRESS_MESSAGE }
