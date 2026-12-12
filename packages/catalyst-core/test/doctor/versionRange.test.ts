import { describe, it, expect } from "vitest"
import { readFileSync, readdirSync } from "fs"
import { createRequire } from "module"
import { fileURLToPath } from "url"
import path from "path"
import { satisfies } from "../../src/doctor/versionRange.js"

// The monorepo root's devDependency; catalyst-core itself does not ship it.
const semver = createRequire(import.meta.url)("semver")

const PACKAGE = fileURLToPath(new URL("../../package.json", import.meta.url))
const EXAMPLES = fileURLToPath(new URL("../../../../examples", import.meta.url))

// Prerelease tags are ignored by design, so pins like "0.3.0-beta.2" are left out.
function rangesIn(file: string) {
    const pkg = JSON.parse(readFileSync(file, "utf8"))
    return [pkg.engines?.node, ...Object.values({ ...pkg.dependencies, ...pkg.peerDependencies })].filter(
        (range): range is string =>
            typeof range === "string" && semver.validRange(range) !== null && !/\d-/.test(range)
    )
}

const RANGES = [
    ...rangesIn(PACKAGE),
    ...readdirSync(EXAMPLES, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .flatMap((entry) => rangesIn(path.join(EXAMPLES, entry.name, "package.json"))),
    "^18.0 || ^19",
    "^16.6.0 || ^17.0.0 || ^18.0.0",
    "^4.2.0 || ^5.0.0 || ^6.0.0 || ^7.0.0",
    "*",
    "",
    "1.x",
    "1.2.x",
    "~1.2",
    "~1",
    "~>1.2.3",
    ">1.2",
    ">1",
    ">1.2.3",
    "<1.2",
    "<=1.2",
    "<=1.2.3",
    "=1.2.3",
    "v1.2.3",
    "^0.0.3",
    "^0.0",
    "^0.2",
    "^0",
    "^1.2",
    "1.2.3 - 2.3",
    "1.2 - 2",
    ">= 1.2.3 < 2",
    ">=1.2.3 <1.4.0 || >=2",
]

const VERSIONS = ["0.0.0", "0.0.3", "0.0.4", "0.1.0", "0.2.3", "0.2.9", "0.3.0"].concat(
    ...[1, 2, 4, 7, 9, 16, 18, 19, 20, 22, 23].map((major) =>
        ["0.0", "1.0", "2.0", "2.3", "3.9", "4.0", "12.0", "18.1", "18.2", "18.3"].map(
            (rest) => `${major}.${rest}`
        )
    )
)

describe("satisfies", () => {
    it.each(RANGES)("agrees with semver on release versions for %j", (range) => {
        const disagreements = VERSIONS.filter(
            (version) => satisfies(version, range) !== semver.satisfies(version, range)
        )

        expect(disagreements).toEqual([])
    })

    it.each([
        "file:../lib",
        "workspace:*",
        "npm:react@^19",
        "github:owner/repo",
        "latest",
        "https://x.test/a.tgz",
    ])("returns null for the non-range spec %j", (spec) => {
        expect(satisfies("1.0.0", spec)).toBeNull()
    })

    it("rejects a version it cannot parse", () => {
        expect(satisfies("not-a-version", "*")).toBe(false)
    })

    // preServerInit used to hand-check react-router: strip the prerelease tag,
    // then require major 7 and at least 7.18.2. The peer range must keep that.
    it.each([
        ["7.18.2", true],
        ["7.18.1", false],
        ["7.18.2-rc.0", true],
        ["7.19.0-beta.1", true],
        ["7.30.0", true],
        ["8.0.0", false],
        ["6.30.0", false],
        ["garbage", false],
    ])("treats react-router %s under ^7.18.2 as the old startup check did (%s)", (version, ok) => {
        expect(satisfies(version, "^7.18.2")).toBe(ok)
    })
})
