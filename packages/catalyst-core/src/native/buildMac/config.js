import { nativeError } from "../utils.js"

/** codesign's ad hoc identity: signed on this Mac, for this Mac. */
const AD_HOC_IDENTITY = "-"

const DEFAULT_WINDOW = { width: 1200, height: 800, minWidth: 480, minHeight: 360 }
const TITLE_BARS = ["standard", "overlay"]
const PUSH_PROVIDERS = ["firebase", "apns"]
const MAC_KEYS = [
    "window",
    "titleBar",
    "settingsPath",
    "signingIdentity",
    "urlSchemes",
    "provisioningProfile",
    "push",
]

/** Schemes macOS or a browser owns, or the shell itself uses. */
const TAKEN_SCHEMES = [
    "http",
    "https",
    "file",
    "ftp",
    "mailto",
    "tel",
    "sms",
    "javascript",
    "data",
    "about",
    "blob",
    "catalyst",
]

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value)

function rejectUnknownKeys(value, allowed, field) {
    const unknown = Object.keys(value).find((key) => !allowed.includes(key))
    if (unknown) throw nativeError("MAC-001", `${field}.${unknown} is not a setting (${allowed.join(", ")})`)
}

function resolveWindow(raw) {
    if (raw === undefined || raw === null) return { ...DEFAULT_WINDOW }
    if (!isPlainObject(raw)) throw nativeError("MAC-001", "mac.window must be an object")
    rejectUnknownKeys(raw, Object.keys(DEFAULT_WINDOW), "mac.window")
    for (const [key, value] of Object.entries(raw)) {
        if (!Number.isInteger(value) || value < 1) {
            throw nativeError(
                "MAC-001",
                `mac.window.${key} is ${JSON.stringify(value)}, not a whole number of points`
            )
        }
    }
    const window = { ...DEFAULT_WINDOW, ...raw }
    // A default never contradicts a size the app set: a small window lowers
    // the default minimum, a large minimum raises the default window.
    for (const [size, min] of [
        ["width", "minWidth"],
        ["height", "minHeight"],
    ]) {
        if (window[size] >= window[min]) continue
        if (raw[size] !== undefined && raw[min] !== undefined) {
            throw nativeError("MAC-001", `mac.window.${size} is smaller than mac.window.${min}`)
        }
        if (raw[size] === undefined) window[size] = window[min]
        else window[min] = window[size]
    }
    return window
}

/**
 * WEBVIEW_CONFIG.mac, checked and with its defaults. MAC-001 names the first
 * setting that is not usable.
 *
 * @param {unknown} raw - WEBVIEW_CONFIG.mac as written in config.json
 * @returns {{ window: { width: number, height: number, minWidth: number, minHeight: number }, titleBar: "standard"|"overlay", settingsPath: string, signingIdentity: string, urlSchemes: string[], provisioningProfile: string, push: "firebase"|"apns" }}
 */
function resolveMacConfig(raw) {
    if (raw === undefined || raw === null) raw = {}
    if (!isPlainObject(raw)) throw nativeError("MAC-001", "WEBVIEW_CONFIG.mac must be an object")
    rejectUnknownKeys(raw, MAC_KEYS, "mac")

    const titleBar = raw.titleBar ?? "standard"
    if (!TITLE_BARS.includes(titleBar)) {
        throw nativeError("MAC-001", `mac.titleBar is ${JSON.stringify(titleBar)}, not standard or overlay`)
    }
    const settingsPath = raw.settingsPath ?? ""
    if (typeof settingsPath !== "string" || !/^(\/(?!\/)[^\s"\\]*)?$/.test(settingsPath)) {
        throw nativeError(
            "MAC-001",
            `mac.settingsPath is ${JSON.stringify(settingsPath)}, not a path in the app such as /settings`
        )
    }
    const signingIdentity = raw.signingIdentity ?? AD_HOC_IDENTITY
    if (typeof signingIdentity !== "string" || !/^[^\r\n]*\S[^\r\n]*$/.test(signingIdentity)) {
        throw nativeError(
            "MAC-001",
            `mac.signingIdentity is ${JSON.stringify(signingIdentity)}, not the name of a certificate`
        )
    }
    const urlSchemes = raw.urlSchemes ?? []
    if (!Array.isArray(urlSchemes)) throw nativeError("MAC-001", "mac.urlSchemes must be a list")
    const badScheme = urlSchemes.find(
        (scheme) =>
            typeof scheme !== "string" ||
            !/^[a-z][a-z0-9+.-]*$/.test(scheme) ||
            TAKEN_SCHEMES.includes(scheme)
    )
    if (badScheme !== undefined) {
        throw nativeError(
            "MAC-001",
            `mac.urlSchemes has ${JSON.stringify(badScheme)}, not a scheme of the app's own such as acme-shop`
        )
    }
    const provisioningProfile = raw.provisioningProfile ?? ""
    if (typeof provisioningProfile !== "string") {
        throw nativeError("MAC-001", "mac.provisioningProfile must be the path of a .provisionprofile file")
    }
    const push = raw.push ?? "firebase"
    if (!PUSH_PROVIDERS.includes(push)) {
        throw nativeError("MAC-001", `mac.push is ${JSON.stringify(push)}, not firebase or apns`)
    }
    return {
        window: resolveWindow(raw.window),
        titleBar,
        settingsPath,
        signingIdentity: signingIdentity.trim(),
        urlSchemes: [...new Set(urlSchemes)],
        provisioningProfile: provisioningProfile.trim(),
        push,
    }
}

export { AD_HOC_IDENTITY, resolveMacConfig }
