// The npm range grammar that package.json files use, without a semver
// dependency. A prerelease or build tag is ignored, so 19.0.0-rc.1 counts as
// 19.0.0.

const PARTIAL = /^v?(\d+|[xX*])(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/

/**
 * @param {string} text - "1.2.3", "1.2", "1.x", "*"
 * @returns {(number | null)[] | undefined} three parts, null where unspecified
 */
function parsePartial(text) {
    const match = PARTIAL.exec(text)
    if (!match) return undefined
    const parts = match
        .slice(1, 4)
        .map((part) => (part === undefined || /[xX*]/.test(part) ? null : Number(part)))
    for (let i = 1; i < 3; i++) if (parts[i - 1] === null) parts[i] = null
    return parts
}

/**
 * @param {string} version
 * @returns {number[] | null} [major, minor, patch]
 */
export function parseVersion(version) {
    const parts = parsePartial(String(version).trim())
    return parts && parts.every((part) => part !== null) ? parts : null
}

const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]

// The lowest version above every version that matches the first `count` parts.
const after = (parts, count) => [...parts.slice(0, count - 1), parts[count - 1] + 1, 0, 0].slice(0, 3)

const ANY = () => true
const NONE = () => false
const atLeast = (low) => (v) => compare(v, low) >= 0
const below = (high) => (v) => compare(v, high) < 0
const between = (low, high) => (v) => compare(v, low) >= 0 && compare(v, high) < 0

/**
 * @param {string} op
 * @param {(number | null)[]} parts
 * @returns {(v: number[]) => boolean}
 */
function comparator(op, parts) {
    const count = parts.filter((part) => part !== null).length
    const low = parts.map((part) => part ?? 0)
    const full = count === 3
    if (count === 0) return op === "<" || op === ">" ? NONE : ANY
    switch (op) {
        case ">=":
            return atLeast(low)
        case ">":
            return full ? (v) => compare(v, low) > 0 : atLeast(after(parts, count))
        case "<":
            return below(low)
        case "<=":
            return full ? (v) => compare(v, low) <= 0 : below(after(parts, count))
        case "~":
        case "~>":
            return between(low, after(parts, Math.min(count, 2)))
        case "^": {
            const firstNonZero = parts.findIndex((part) => part !== 0)
            const significant = firstNonZero === -1 || firstNonZero >= count ? count : firstNonZero + 1
            return between(low, after(parts, significant))
        }
        default:
            return full ? (v) => compare(v, low) === 0 : between(low, after(parts, count))
    }
}

/**
 * @param {string} set - one `||` alternative, e.g. ">=1.2.3 <2" or "1.2 - 1.4"
 * @returns {((v: number[]) => boolean)[] | null}
 */
function parseSet(set) {
    const hyphen = /^(\S+)\s+-\s+(\S+)$/.exec(set)
    if (hyphen) {
        const [from, to] = [parsePartial(hyphen[1]), parsePartial(hyphen[2])]
        return from && to ? [comparator(">=", from), comparator("<=", to)] : null
    }
    const tokens = set
        .replace(/(<=|>=|<|>|=|\^|~>?)\s+/g, "$1")
        .split(/\s+/)
        .filter(Boolean)
    const tests = []
    for (const token of tokens) {
        const [, op, rest] = /^(<=|>=|<|>|=|\^|~>?|)(.*)$/.exec(token)
        const parts = parsePartial(rest)
        if (!parts) return null
        tests.push(comparator(op, parts))
    }
    return tests
}

/**
 * Whether an installed version satisfies a package.json range.
 * @param {string} version - an installed version, e.g. "19.0.0"
 * @param {string} range - e.g. "^7.18.2", ">=22.12", "^18.0 || ^19"
 * @returns {boolean | null} null when the range is not a version range, e.g.
 *   "file:../lib", "workspace:*", a git URL or a dist-tag
 */
export function satisfies(version, range) {
    const sets = String(range)
        .trim()
        .split("||")
        .map((set) => parseSet(set.trim()))
    if (sets.some((set) => set === null)) return null
    const parsed = parseVersion(version)
    return parsed !== null && sets.some((set) => set.every((test) => test(parsed)))
}
