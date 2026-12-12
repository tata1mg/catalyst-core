import { realpathSync } from "fs"
import path from "path"
import { createError, ERROR_CODES } from "../../errors/index.js"
import { passed, failed, skipped } from "../finding.js"
import { satisfies } from "../versionRange.js"

// Expected versions come from the package.json files the app actually
// resolves: catalyst-core's engines, dependencies and peerDependencies, and
// the peerDependencies of each of catalyst-core's dependencies. Code adds only
// what package.json cannot say: one physical copy of React, and react-dom at
// react's version.

const CORE = "catalyst-core"
const NOT_INSTALLED = "Not checked: catalyst-core is not installed"

// An optional peer may be absent, but when it is installed npm still holds it
// to the range (`npm ls` calls it invalid), as with react-redux 9 and redux 4
// in #514.
/**
 * @param {any} manifest
 * @returns {[string, string, boolean][]} [name, range, optional]
 */
const peers = (manifest) =>
    Object.entries(manifest.peerDependencies ?? {}).map(([name, range]) => [
        name,
        range,
        Boolean(manifest.peerDependenciesMeta?.[name]?.optional),
    ])

/**
 * Where a package lives: relative to the app when inside it, else absolute.
 * Both sides are real paths, so an app under a symlinked folder (macOS /var)
 * still shows node_modules/x.
 * @param {import("../finding.js").Project} project
 * @param {import("../finding.js").InstalledPackage} pkg
 */
function where(project, pkg) {
    const relative = path.relative(realpathSync(project.root), pkg.realDir)
    return relative.startsWith("..") ? pkg.realDir : relative
}

/**
 * @typedef {object} Unmet
 * @property {string} name
 * @property {string} range
 * @property {string} neededBy - who declares the range, e.g. "catalyst-core 1.3.2"
 * @property {import("../finding.js").InstalledPackage | null} installed - null when missing
 */

/**
 * Each package in `wanted` that `from` resolves outside its range, or not at
 * all unless it is optional.
 * @param {import("../finding.js").Project} project
 * @param {[string, string, boolean?][]} wanted - [name, range, optional]
 * @param {string} from
 * @param {string} neededBy
 * @returns {Unmet[]}
 */
function unmet(project, wanted, from, neededBy) {
    return wanted.flatMap(([name, range, optional]) => {
        const installed = project.resolvePackage(name, from)
        const ok = installed ? satisfies(installed.manifest.version, range) !== false : optional
        return ok ? [] : [{ name, range, neededBy, installed }]
    })
}

/**
 * @param {Unmet} problem
 * @param {import("../finding.js").Project} project
 */
function unmetError({ name, range, neededBy, installed }, project) {
    if (!installed) {
        return createError(ERROR_CODES.PREFLIGHT_DEPENDENCY_MISSING, {
            message: `${name} is not installed, but ${neededBy} needs ${range}`,
            suggestedAction: `Run \`npm install\`. If ${name} is still missing, run \`npm install ${name}@"${range}"\`.`,
        })
    }
    const version = installed.manifest.version
    return createError(ERROR_CODES.PREFLIGHT_DEPENDENCY_VERSION, {
        message: `${name} ${version} is installed, but ${neededBy} needs ${range}`,
        details: `${name} resolves to ${where(project, installed)}`,
        suggestedAction: `Install a version of ${name} in ${range}. \`npm ls ${name}\` shows which package brought in ${version}.`,
    })
}

/** @type {import("../finding.js").Check[]} */
export const DEPENDENCY_CHECKS = [
    {
        id: "node-version",
        tier: "doctor",
        severity: "error",
        run(project) {
            const core = project.resolvePackage(CORE)
            if (!core) return [skipped(this, NOT_INSTALLED)]
            const range = core.manifest.engines?.node
            const ok = range ? satisfies(process.version, range) : null
            if (ok === null) return [skipped(this, `catalyst-core declares no Node.js range it can check`)]
            if (ok)
                return [
                    passed(this, `Node.js ${process.version} satisfies catalyst-core's engines (${range})`),
                ]
            const error = createError(ERROR_CODES.PREFLIGHT_NODE_VERSION, {
                message: `Node.js ${process.version} is running, but catalyst-core ${core.manifest.version} needs ${range}`,
                suggestedAction: `Switch to a Node.js version that satisfies ${range} (for example with nvm), then run \`npm install\` again.`,
            })
            return [failed(this, error)]
        },
    },
    {
        id: "catalyst-core-dependencies",
        tier: "doctor",
        severity: "error",
        run(project) {
            const core = project.resolvePackage(CORE)
            if (!core) return [skipped(this, NOT_INSTALLED)]
            const wanted = [...Object.entries(core.manifest.dependencies ?? {}), ...peers(core.manifest)]
            const problems = unmet(project, wanted, core.realDir, `catalyst-core ${core.manifest.version}`)
            if (!problems.length) {
                return [
                    passed(
                        this,
                        `catalyst-core's ${wanted.length} dependencies and peers are installed in range`
                    ),
                ]
            }
            return problems.map((problem) => failed(this, unmetError(problem, project)))
        },
    },
    {
        id: "dependency-peers",
        tier: "doctor",
        severity: "warning",
        run(project) {
            const core = project.resolvePackage(CORE)
            if (!core) return [skipped(this, NOT_INSTALLED)]
            const problems = Object.keys(core.manifest.dependencies ?? {}).flatMap((dependency) => {
                const installed = project.resolvePackage(dependency, core.realDir)
                if (!installed) return []
                const neededBy = `${dependency} ${installed.manifest.version}, a catalyst-core dependency,`
                return unmet(project, peers(installed.manifest), installed.realDir, neededBy)
            })
            if (!problems.length)
                return [passed(this, "catalyst-core's dependencies have their peers in range")]
            return problems.map((problem) => failed(this, unmetError(problem, project)))
        },
    },
    {
        id: "react-copies",
        tier: "doctor",
        severity: "error",
        run(project) {
            const app = project.resolvePackage("react")
            if (!app) return [skipped(this, "Not checked: react is not installed")]
            const core = project.resolvePackage(CORE)
            const dom = project.resolvePackage("react-dom")
            const loaders = [
                ["the app", app],
                ["catalyst-core", core && project.resolvePackage("react", core.realDir)],
                ["react-dom", dom && project.resolvePackage("react", dom.realDir)],
            ].filter(([, copy]) => copy)
            const copies = [...new Set(loaders.map(([, copy]) => copy.realDir))]
            if (copies.length === 1)
                return [passed(this, `One copy of react (${app.manifest.version}) is installed`)]
            const error = createError(ERROR_CODES.PREFLIGHT_REACT_DUPLICATE, {
                message: `${copies.length} copies of react are installed`,
                details: loaders
                    .map(
                        ([who, copy]) =>
                            `${who} loads react ${copy.manifest.version} from ${where(project, copy)}`
                    )
                    .join("\n"),
                ...(core?.linked && {
                    suggestedAction: `catalyst-core is linked from ${core.realDir}, so it loads react from that tree. Install catalyst-core from the registry or a tarball (\`npm pack\`) so it shares the app's react.`,
                }),
            })
            return [failed(this, error)]
        },
    },
    {
        id: "react-dom-version",
        tier: "doctor",
        severity: "error",
        run(project) {
            const react = project.resolvePackage("react")
            const dom = project.resolvePackage("react-dom")
            if (!react || !dom) return [skipped(this, "Not checked: react or react-dom is not installed")]
            const [a, b] = [react.manifest.version, dom.manifest.version]
            if (a === b) return [passed(this, `react and react-dom are both ${a}`)]
            const target = project.resolvePackage(CORE)?.manifest.dependencies?.react ?? b
            const error = createError(ERROR_CODES.PREFLIGHT_DEPENDENCY_VERSION, {
                message: `react ${a} and react-dom ${b} are installed; they must be the same version`,
                details: "react-dom works only with the react release of the same version.",
                suggestedAction: `Install the same version of both, e.g. \`npm install react@${target} react-dom@${target}\`.`,
            })
            return [failed(this, error, { file: "package.json" })]
        },
    },
    {
        id: "app-dependencies",
        tier: "doctor",
        severity: "error",
        run(project) {
            const pkg = project.readJson("package.json")
            if (pkg.error) return [skipped(this, "Not checked: package.json could not be read")]
            const wanted = Object.entries(pkg.value.dependencies ?? {})
            const problems = unmet(project, wanted, project.root, "package.json")
            if (!problems.length) {
                return [
                    passed(this, `All ${wanted.length} dependencies in package.json are installed in range`),
                ]
            }
            // A linked package (workspace, npm link) is deliberately not the
            // published version, so a range mismatch there is a warning.
            const linkedCheck = { ...this, severity: "warning" }
            return problems.map((problem) =>
                failed(problem.installed?.linked ? linkedCheck : this, unmetError(problem, project), {
                    file: "package.json",
                })
            )
        },
    },
]
