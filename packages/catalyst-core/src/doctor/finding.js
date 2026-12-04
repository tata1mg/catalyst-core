/**
 * @typedef {"pass" | "fail" | "unknown" | "skip"} CheckStatus
 *
 * @typedef {object} CheckFinding
 * @property {"check"} kind
 * @property {string} id - the check that produced it
 * @property {string | null} code - registry code; null unless the check failed
 * @property {string | null} category
 * @property {"error" | "warning"} severity - the check's severity
 * @property {CheckStatus} status
 * @property {string} message
 * @property {string} [details] - the specifics behind message, e.g. which key
 * @property {string | null} remediation
 * @property {string | null} docUrl
 * @property {string} [file] - relative to the project root
 * @property {number} [line]
 *
 * @typedef {object} EventFinding - an error a running server reported
 *   (cli/diagnosticsChannel.js)
 * @property {"event"} kind
 * @property {string} id - the same for every repeat of one error: code and a hash
 *   of the cause's message and location
 * @property {number} seq - counts up from 1 in each server process
 * @property {string} ts - ISO time
 * @property {number} pid - the server process
 * @property {string} code
 * @property {string | null} category
 * @property {"error" | "warning"} severity
 * @property {string} message
 * @property {string | null} details
 * @property {string | null} remediation
 * @property {string | null} docUrl
 * @property {string | null} scope - where it happened, e.g. "GET /products · render"
 * @property {{name: string | null, message: string, at: {file: string, line: number, column: number} | null} | null} cause -
 *   what was thrown; `at` is the first frame in the app's own code, relative to the app root
 *
 * @typedef {CheckFinding | EventFinding} Finding
 *
 * @typedef {object} InstalledPackage
 * @property {string} dir - where Node finds it, under a node_modules folder
 * @property {string} realDir - dir with symlinks resolved
 * @property {any} manifest - its parsed package.json
 * @property {boolean} linked - realDir is outside every node_modules folder,
 *   as with an npm workspace, `npm link` or a file: folder dependency
 *
 * @typedef {object} Project
 * @property {string} root
 * @property {Record<string, string | undefined>} env - the environment Catalyst would start in
 * @property {(rel: string) => {value: any, error: any}} readJson
 * @property {(name: string, from?: string) => InstalledPackage | null} resolvePackage -
 *   the copy of `name` that an import from `from` (default: the root) loads
 *
 * @typedef {object} Check
 * @property {string} id
 * @property {"preflight" | "doctor" | "deep"} tier
 * @property {"error" | "warning"} severity
 * @property {string[]} [replaces] - ids of checks this one supersedes when both run
 * @property {(project: Project) => CheckFinding[] | Promise<CheckFinding[]>} run
 */

/**
 * @param {Check} check
 * @param {CheckStatus} status
 * @param {string} message
 * @returns {CheckFinding}
 */
function finding(check, status, message) {
    return {
        kind: "check",
        id: check.id,
        code: null,
        category: null,
        severity: check.severity,
        status,
        message,
        remediation: null,
        docUrl: null,
    }
}

/** @param {Check} check @param {string} message */
export const passed = (check, message) => finding(check, "pass", message)

/** @param {Check} check @param {string} message */
export const skipped = (check, message) => finding(check, "skip", message)

export const unknown = (check, error) =>
    finding(check, "unknown", `Check could not run: ${error?.message ?? error}`)

/**
 * The check ran but the input does not settle the answer.
 * @param {Check} check
 * @param {string} message
 * @param {{file?: string, line?: number}} [location]
 */
export const inconclusive = (check, message, location = {}) => ({
    ...finding(check, "unknown", message),
    ...location,
})

const registryErrorByFinding = new WeakMap()

/**
 * @param {Check} check
 * @param {import("../errors/index.js").CatalystError} error
 * @param {{file?: string, line?: number}} [location]
 * @returns {CheckFinding}
 */
export function failed(check, error, location = {}) {
    const result = {
        ...finding(check, "fail", error.message),
        code: error.code,
        category: error.category,
        details: error.details,
        remediation: error.suggestedAction,
        docUrl: error.docUrl,
        ...location,
    }
    registryErrorByFinding.set(result, error)
    return result
}

/**
 * @param {CheckFinding} finding
 * @returns {import("../errors/index.js").CatalystError}
 */
export const errorOf = (finding) => registryErrorByFinding.get(finding)
