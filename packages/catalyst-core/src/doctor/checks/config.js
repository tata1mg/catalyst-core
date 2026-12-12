import { createError, ERROR_CODES } from "../../errors/index.js"
import { passed, failed, skipped } from "../finding.js"

const CONFIG = "config/config.json"
const NOT_READ = "Not checked: config/config.json could not be read"

/**
 * config.json as an object, or null when the "config" check already reports
 * it as missing, unparsable or not an object.
 * @param {import("../finding.js").Project} project
 */
function readConfig(project) {
    const { value } = project.readJson(CONFIG)
    return value && typeof value === "object" && !Array.isArray(value) ? value : null
}

const show = (value) => {
    const text = JSON.stringify(value)
    return text.length > 40 ? `${text.slice(0, 37)}...` : text
}

const isString = (value) => typeof value === "string"
const isBoolean = (value) => typeof value === "boolean"
const isPort = (value) =>
    (typeof value === "number" || (typeof value === "string" && /^\d+$/.test(value))) &&
    Number.isInteger(Number(value)) &&
    Number(value) >= 0 &&
    Number(value) <= 65535
// The build reads a string as JSON, so '["API_URL"]' works too.
const isKeyList = (value) => {
    if (Array.isArray(value)) return true
    if (typeof value !== "string") return false
    try {
        return Array.isArray(JSON.parse(value))
    } catch {
        return false
    }
}

/**
 * What each key must hold, and what happens otherwise. Error only where the
 * wrong value makes Catalyst throw.
 * @type {{key: string, accepts: (value: unknown) => boolean, expected: string, effect: string, severity: "error" | "warning"}[]}
 */
const VALUE_RULES = [
    {
        key: "NODE_SERVER_HOSTNAME",
        accepts: isString,
        expected: 'a host name string, such as "localhost"',
        effect: "The server cannot start: Node's listen() rejects the host.",
        severity: "error",
    },
    {
        key: "NODE_SERVER_PORT",
        accepts: isPort,
        expected: "a port number from 0 to 65535",
        effect: "The server cannot start: Node's listen() rejects the port.",
        severity: "error",
    },
    {
        key: "BUILD_OUTPUT_PATH",
        accepts: isString,
        expected: 'a folder name string, such as "build"',
        effect: "Build and serve pass it to path.join(), which throws on a number or boolean.",
        severity: "error",
    },
    {
        key: "PUBLIC_STATIC_ASSET_PATH",
        accepts: isString,
        expected: 'a path string, such as "/assets/"',
        effect: "catalyst serve mounts the asset folder and builds asset URLs from it, so it fails at startup or serves assets at the wrong URL.",
        severity: "error",
    },
    {
        key: "CLIENT_ENV_VARIABLES",
        accepts: isKeyList,
        expected: 'an array of key names, such as ["API_URL"]',
        effect: "The build fails: it parses the value as JSON and iterates it as an array.",
        severity: "error",
    },
    {
        key: "PUBLIC_STATIC_ASSET_URL",
        accepts: isString,
        expected: 'a string: an origin such as "https://cdn.example.com", or "" for the page\'s own origin',
        effect: "Production pages build their script and style URLs from it, so those URLs point nowhere.",
        severity: "warning",
    },
    {
        key: "CSP_NONCE_ENABLE",
        accepts: isBoolean,
        expected: "true or false",
        effect: "Catalyst adds CSP nonces only when the value is the boolean true, so any other value leaves them off.",
        severity: "warning",
    },
    {
        key: "OTEL_ENABLE",
        accepts: isBoolean,
        expected: "true or false",
        effect: "Catalyst starts OpenTelemetry only when the value is the boolean true, so any other value leaves it off.",
        severity: "warning",
    },
]

// The CLI sets these for the server and build processes and lists them in
// filterKeys, so the environment's value wins over config.json for them.
const SET_BY_CLI = new Set(["src_path", "NODE_ENV", "APPLICATION", "CATALYST_WRAPPED", "VITE_BUILD_MODE"])

// The string loadEnvironmentVariables stores for a config.json value.
const asEnv = (value) => String(typeof value === "object" ? JSON.stringify(value) : value)

// In a URL, these hosts mean the machine the browser runs on.
const THIS_MACHINE = /^(localhost|127(\.\d+){3}|\[::1\]|0\.0\.0\.0)$/i
// Bound to one of these, the server is reachable only from this machine.
const LOOPBACK = /^(localhost|127(\.\d+){3}|::1)$/i

/** The host of an asset URL that names the browser's own machine, else null. */
function localHost(url) {
    if (typeof url !== "string" || !url) return null
    try {
        const { hostname } = new URL(url)
        return THIS_MACHINE.test(hostname) ? hostname : null
    } catch {
        return null
    }
}

// Every top-level config.json key catalyst-core reads.
// test/doctor/configKeys.test.ts derives the list from src and fails when
// the two drift.
export const CONFIG_KEYS = [
    "AI_CONFIG",
    "BUILD_OUTPUT_PATH",
    "CLIENT_ENV_VARIABLES",
    "CSP_NONCE_ENABLE",
    "NODE_SERVER_HOSTNAME",
    "NODE_SERVER_PORT",
    "OFFLINE_SNAPSHOTS_ENABLE",
    "OTEL_ENABLE",
    "PUBLIC_STATIC_ASSET_PATH",
    "PUBLIC_STATIC_ASSET_URL",
    "SCRIPT_INTEGRITY_ENABLE",
    "SENTRY_CONFIG",
    "SERVICE_NAME",
    "WEBVIEW_CONFIG",
]

function editDistance(a, b) {
    let previous = Array.from({ length: b.length + 1 }, (_, j) => j)
    for (let i = 1; i <= a.length; i++) {
        const current = [i]
        for (let j = 1; j <= b.length; j++) {
            current[j] = Math.min(
                previous[j] + 1,
                current[j - 1] + 1,
                previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
            )
        }
        previous = current
    }
    return previous[b.length]
}

const sharedPrefix = (a, b) => {
    let n = 0
    while (n < a.length && a[n] === b[n]) n++
    return n
}

// Edits allowed from a known key. A short key is mostly a generic part such
// as _CONFIG, so API_CONFIG or DB_CONFIG is an app's own key, not a typo of
// AI_CONFIG: under 10 characters only the case may differ.
const allowedEdits = (known) => (known.length >= 14 ? 2 : known.length >= 10 ? 1 : 0)

/**
 * The Catalyst key an unknown key most likely misspells: within
 * allowedEdits of it ignoring case, or cut short by up to four characters.
 * Of several, the one sharing the longest prefix, so NODE_SERVER_HOST means
 * NODE_SERVER_HOSTNAME, not NODE_SERVER_PORT.
 * @param {string} key - not in CONFIG_KEYS
 * @returns {string | undefined}
 */
function misspelt(key) {
    const upper = key.toUpperCase()
    return CONFIG_KEYS.filter((known) => {
        const edits = allowedEdits(known)
        return (
            (Math.abs(upper.length - known.length) <= edits && editDistance(upper, known) <= edits) ||
            (known.startsWith(upper) && known.length - upper.length <= 4)
        )
    }).sort((a, b) => sharedPrefix(upper, b) - sharedPrefix(upper, a))[0]
}

/** @type {import("../finding.js").Check[]} */
export const CONFIG_CHECKS = [
    {
        id: "config-values",
        tier: "doctor",
        severity: "error",
        run(project) {
            const config = readConfig(project)
            if (!config) return [skipped(this, NOT_READ)]
            const wrong = VALUE_RULES.filter(({ key, accepts }) => key in config && !accepts(config[key]))
            if (!wrong.length)
                return [passed(this, "Every Catalyst key in config/config.json has a valid value")]
            return wrong.map(({ key, expected, effect, severity }) => {
                const error = createError(ERROR_CODES.PREFLIGHT_CONFIG_VALUE_INVALID, {
                    message: `${key} in config/config.json is ${show(config[key])}, but must be ${expected}`,
                    details: effect,
                    suggestedAction: `Set ${key} to ${expected}.`,
                })
                return failed({ ...this, severity }, error, { file: CONFIG })
            })
        },
    },
    {
        id: "config-env-shadow",
        tier: "doctor",
        severity: "warning",
        run(project) {
            const config = readConfig(project)
            if (!config) return [skipped(this, NOT_READ)]
            const shadowed = Object.keys(config).filter(
                (key) =>
                    !SET_BY_CLI.has(key) &&
                    project.env[key] !== undefined &&
                    project.env[key] !== asEnv(config[key])
            )
            if (!shadowed.length)
                return [passed(this, "No config.json key replaces a different value set in the environment")]
            // Never print either value: these keys often hold credentials.
            return shadowed.map((key) => {
                const error = createError(ERROR_CODES.PREFLIGHT_CONFIG_SHADOWS_ENV, {
                    message: `config/config.json sets ${key}, which replaces the different ${key} already set in the environment`,
                    suggestedAction: `To use the environment's ${key}, remove it from config/config.json. To override config.json for one run, pass it after the command instead, e.g. \`npx catalyst serve ${key}=...\`.`,
                })
                return failed(this, error, { file: CONFIG })
            })
        },
    },
    {
        id: "config-asset-url",
        tier: "doctor",
        severity: "warning",
        run(project) {
            const config = readConfig(project)
            if (!config) return [skipped(this, NOT_READ)]
            const assetHost = localHost(config.PUBLIC_STATIC_ASSET_URL)
            const bind = config.NODE_SERVER_HOSTNAME ?? "localhost"
            if (!assetHost || typeof bind !== "string" || LOOPBACK.test(bind))
                return [passed(this, "PUBLIC_STATIC_ASSET_URL reaches every browser the server does")]
            const error = createError(ERROR_CODES.PREFLIGHT_CONFIG_ASSET_URL_LOCAL, {
                message: `PUBLIC_STATIC_ASSET_URL points at ${assetHost}, but NODE_SERVER_HOSTNAME ${JSON.stringify(bind)} lets other machines reach the server`,
            })
            return [failed(this, error, { file: CONFIG })]
        },
    },
    {
        id: "config-key-spelling",
        tier: "doctor",
        severity: "warning",
        run(project) {
            const config = readConfig(project)
            if (!config) return [skipped(this, NOT_READ)]
            const typos = Object.keys(config)
                .filter((key) => !CONFIG_KEYS.includes(key))
                .map((key) => [key, misspelt(key)])
                .filter(([, meant]) => meant)
            if (!typos.length) return [passed(this, "No config.json key misspells a Catalyst key")]
            return typos.map(([key, meant]) => {
                const error = createError(ERROR_CODES.PREFLIGHT_CONFIG_KEY_MISSPELT, {
                    message: `config/config.json has ${key}, which Catalyst does not read. Did you mean ${meant}?`,
                    suggestedAction: `Rename ${key} to ${meant}. If your app reads ${key} itself, ignore this warning.`,
                })
                return failed(this, error, { file: CONFIG })
            })
        },
    },
]
