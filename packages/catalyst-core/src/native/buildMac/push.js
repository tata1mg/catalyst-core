import { execFileSync } from "child_process"
import fs from "fs"
import os from "os"
import path from "path"
import swiftPackage from "../swiftPackage.js"
import { nativeError } from "../utils.js"
import { AD_HOC_IDENTITY } from "./config.js"

// What a Mac app needs for push: a provisioning profile, which lets the
// signature carry the push entitlement, and with Firebase the project's
// GoogleService-Info.plist. All of it is checked before anything is compiled.

const { FIREBASE_MESSAGING } = swiftPackage

const GOOGLE_SERVICES_FILENAME = "GoogleService-Info.plist"
const APS_ENVIRONMENT = "com.apple.developer.aps-environment"
/** Who the app is. macOS compares these with the profile, and opens the keychain Firebase uses for them. */
const IDENTITY_ENTITLEMENTS = ["com.apple.application-identifier", "com.apple.developer.team-identifier"]

const settingError = (key, problem, hint) =>
    nativeError("MAC-001", `mac.${key}: ${problem}`, hint ? { hint } : undefined)

/** plutil reads one key and not the whole file: a profile holds dates and certificates, which JSON cannot. */
function readPlistKey(file, keyPath) {
    try {
        return execFileSync("plutil", ["-extract", keyPath, "raw", "-o", "-", file], {
            encoding: "utf8",
            stdio: ["ignore", "pipe", "ignore"],
        }).trim()
    } catch (error) {
        // The key is not there.
        return ""
    }
}

/** The fields of a .provisionprofile the build uses. A dot in an entitlement's name is escaped for plutil. */
function readProfile(file) {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-mac-profile-"))
    try {
        const decoded = path.join(work, "profile.plist")
        execFileSync("security", ["cms", "-D", "-i", file, "-o", decoded], { stdio: "pipe" })
        const entitlement = (name) =>
            readPlistKey(decoded, `Entitlements.${name.replaceAll(".", String.raw`\.`)}`)
        return {
            expires: readPlistKey(decoded, "ExpirationDate"),
            platform: readPlistKey(decoded, "Platform.0"),
            environment: entitlement(APS_ENVIRONMENT),
            identity: Object.fromEntries(IDENTITY_ENTITLEMENTS.map((name) => [name, entitlement(name)])),
        }
    } catch (error) {
        throw settingError("provisioningProfile", `${path.basename(file)} is not a provisioning profile`)
    } finally {
        fs.rmSync(work, { recursive: true, force: true })
    }
}

function checkedProfile(file, { appId, signingIdentity }) {
    const name = path.basename(file)
    if (!fs.existsSync(file)) throw settingError("provisioningProfile", `${name} does not exist`)
    if (signingIdentity === AD_HOC_IDENTITY) {
        throw settingError(
            "provisioningProfile",
            "an ad hoc signature cannot use a provisioning profile",
            "Set mac.signingIdentity to the certificate the profile was made with. security find-identity -v -p codesigning lists yours."
        )
    }
    const profile = readProfile(file)
    const [identifier] = IDENTITY_ENTITLEMENTS.map((key) => profile.identity[key])
    if (profile.platform !== "OSX" || !identifier) {
        throw settingError("provisioningProfile", `${name} is not for a Mac app`)
    }
    if (new Date(profile.expires) <= new Date()) {
        throw settingError("provisioningProfile", `${name} expired on ${profile.expires}`)
    }
    // TEAM.com.acme.shop, or TEAM.* for any app. An app with push has an id of its own.
    const allowed = identifier.slice(identifier.indexOf(".") + 1)
    const matches = allowed.endsWith("*") ? appId.startsWith(allowed.slice(0, -1)) : allowed === appId
    if (!matches) throw settingError("provisioningProfile", `${name} is for ${allowed}, not ${appId}`)
    const team = identifier.slice(0, identifier.indexOf("."))
    return {
        file,
        environment: profile.environment,
        entitlements: { ...profile.identity, [IDENTITY_ENTITLEMENTS[0]]: `${team}.${appId}` },
    }
}

/**
 * @param {object} options
 * @param {string} options.appRoot
 * @param {string} options.appId
 * @param {ReturnType<import("./config.js").resolveMacConfig>} options.mac
 * @param {boolean} options.notifications - WEBVIEW_CONFIG.notifications.enabled
 * @returns {{ provider: "firebase"|"apns"|"", environment: string, off: string, profile: string, googleServices: string, entitlements: object, dependencies: object[], infoPlist: object }}
 * `off` says why there is no push.
 */
function resolveMacPush({ appRoot, appId, mac, notifications }) {
    const none = {
        provider: "",
        environment: "",
        off: "",
        profile: "",
        googleServices: "",
        entitlements: {},
        dependencies: [],
        infoPlist: {},
    }
    if (!mac.provisioningProfile) return { ...none, off: "mac.provisioningProfile is not set" }

    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - a file the developer names in the app's own config.
    const file = path.resolve(appRoot, mac.provisioningProfile)
    const { environment, entitlements } = checkedProfile(file, { appId, ...mac })
    const signed = { ...none, profile: file, entitlements }
    if (!notifications) return { ...signed, off: "notifications.enabled is not true" }
    if (!environment) return { ...signed, off: "the provisioning profile does not have push notifications" }

    const push = {
        ...signed,
        provider: mac.push,
        environment,
        entitlements: { ...entitlements, [APS_ENVIRONMENT]: environment },
    }
    if (mac.push === "apns") return push

    // Where the iOS and Android builds look for theirs: the root of the app.
    const googleServices = path.join(appRoot, GOOGLE_SERVICES_FILENAME)
    if (!fs.existsSync(googleServices)) {
        throw settingError(
            "push",
            `firebase needs ${GOOGLE_SERVICES_FILENAME} in the root of the app`,
            `Download ${GOOGLE_SERVICES_FILENAME} from the Firebase console, or set mac.push to "apns" when your server sends to Apple itself.`
        )
    }
    const firebaseApp = readPlistKey(googleServices, "BUNDLE_ID")
    if (firebaseApp !== appId) {
        throw settingError(
            "push",
            `${GOOGLE_SERVICES_FILENAME} is for ${firebaseApp || "no app"}, not ${appId}`
        )
    }
    return {
        ...push,
        googleServices,
        dependencies: [FIREBASE_MESSAGING],
        infoPlist: { FirebaseAppDelegateProxyEnabled: false, FirebaseMessagingAutoInitEnabled: false },
    }
}

export { GOOGLE_SERVICES_FILENAME, resolveMacPush }
