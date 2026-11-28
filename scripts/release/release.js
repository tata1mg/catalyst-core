const fs = require("fs")
const path = require("path")
const { execFileSync } = require("child_process")
const semver = require("semver")

const repoRoot = path.resolve(__dirname, "..", "..")
const syncTemplatesScript = path.join(repoRoot, "scripts", "release", "sync-cca-templates.js")
const checkStableDepsScript = path.join(repoRoot, "scripts", "release", "check-stable-deps.js")
// Written by `version` on the release branch; a change to it on main is what runs a latest release.
const releaseMetaPath = path.join(repoRoot, ".release-meta.json")

const workspaces = {
    core: { dir: "packages/catalyst-core", name: "catalyst-core" },
    cca: { dir: "packages/create-catalyst-app", name: "create-catalyst-app" },
    ai: { dir: "packages/catalyst-ai", name: "catalyst-ai" },
    vite8: { dir: "packages/catalyst-core-vite8", name: "catalyst-core-vite8" },
}

const channelPatterns = {
    latest: /^\d+\.\d+\.\d+$/,
    beta: /^\d+\.\d+\.\d+-beta\.\d+$/,
    canary: /^\d+\.\d+\.\d+-canary\.\d+$/,
}

function fail(message) {
    console.error(message)
    process.exit(1)
}

function appendSummary(text) {
    if (process.env.GITHUB_STEP_SUMMARY) {
        fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text)
    }
}

// user-facing lines go to the job summary too
function log(line) {
    console.log(line)
    appendSummary(`- ${line}\n`)
}

function matchesChannel(channel, version) {
    return channelPatterns[channel].test(version)
}

function run(command, args, options = {}) {
    return execFileSync(command, args, { cwd: repoRoot, encoding: "utf8", stdio: "pipe", ...options })
}

function runInherit(command, args) {
    execFileSync(command, args, { cwd: repoRoot, stdio: "inherit" })
}

// The repo .npmrc sets min-release-age, which would hide versions published minutes ago.
function npmViewOrNull(args) {
    try {
        return run("npm", ["view", ...args, "--min-release-age=0"]).trim()
    } catch {
        return null
    }
}

function publishedVersions(packageName) {
    const output = npmViewOrNull([packageName, "versions", "--json"])
    if (!output) {
        return []
    }
    const parsed = JSON.parse(output)
    return Array.isArray(parsed) ? parsed : [parsed]
}

function versionExists(packageName, version) {
    return Boolean(npmViewOrNull([`${packageName}@${version}`, "version"]))
}

function manifestPath(workspace) {
    return path.join(repoRoot, workspace.dir, "package.json")
}

function readManifest(workspace) {
    return JSON.parse(fs.readFileSync(manifestPath(workspace), "utf8"))
}

function setVersion(workspace, version) {
    run("npm", ["pkg", "set", `version=${version}`, "--workspace", workspace.dir])
}

function selectedWorkspaces(includeAi, includeVite8) {
    const selected = [workspaces.core, workspaces.cca]
    if (includeAi) {
        selected.push(workspaces.ai)
    }
    if (includeVite8) {
        selected.push(workspaces.vite8)
    }
    return selected
}

function writeOutputs(entries) {
    const outputFile = process.env.GITHUB_OUTPUT
    if (!outputFile) {
        return
    }
    const lines = Object.entries(entries)
        .filter(([, value]) => value !== undefined && value !== null)
        .map(([key, value]) => `${key}=${value}\n`)
    fs.appendFileSync(outputFile, lines.join(""))
}

function parseArgs(argv) {
    const args = { flags: new Set(), values: {} }
    for (let index = 0; index < argv.length; index += 1) {
        const arg = argv[index]
        if (!arg.startsWith("--")) {
            fail(`unexpected argument '${arg}'`)
        }
        if (arg === "--include-ai" || arg === "--include-vite8" || arg === "--dry-run") {
            args.flags.add(arg)
            continue
        }
        const next = argv[index + 1]
        if (!next || next.startsWith("--")) {
            fail(`${arg} requires a value`)
        }
        args.values[arg] = next
        index += 1
    }
    return args
}

/** --version (core, cca), --ai-version (ai) or --vite8-version (vite8): the X.Y.Z base, always explicit. */
function requiredBase(args, workspace) {
    const flag =
        workspace === workspaces.ai
            ? "--ai-version"
            : workspace === workspaces.vite8
              ? "--vite8-version"
              : "--version"
    const base = args.values[flag]
    if (!base) fail(`${flag} is required (X.Y.Z)`)
    if (!channelPatterns.latest.test(base)) fail(`${flag} must be X.Y.Z (got '${base}')`)
    return base
}

function syncTemplates(coreVersion) {
    runInherit("node", [syncTemplatesScript, `--package-version=${coreVersion}`])
}

function commandVersion(args) {
    const includeAi = args.flags.has("--include-ai")
    const includeVite8 = args.flags.has("--include-vite8")
    const branch = args.values["--branch"]
    const versions = {}

    if (!branch) fail("--branch is required")

    for (const workspace of selectedWorkspaces(includeAi, includeVite8)) {
        const current = readManifest(workspace).version
        const next = requiredBase(args, workspace)

        if (versionExists(workspace.name, next)) {
            fail(`${workspace.name}@${next} already exists on npm`)
        }

        setVersion(workspace, next)
        versions[workspace.name] = next
        log(`${workspace.name}: ${current} -> ${next}`)
    }

    syncTemplates(versions[workspaces.core.name])
    runInherit("npm", ["install", "--package-lock-only", "--ignore-scripts"])

    // the branch makes every prepare change the file, so two branches prepared with the
    // same versions conflict instead of the second merge silently releasing nothing
    fs.writeFileSync(releaseMetaPath, `${JSON.stringify({ branch, packages: versions }, null, 2)}\n`)
    log(`wrote .release-meta.json for ${branch}`)

    writeOutputs({
        core_version: versions[workspaces.core.name],
        cca_version: versions[workspaces.cca.name],
        ai_version: versions[workspaces.ai.name],
        vite8_version: versions[workspaces.vite8.name],
    })
}

/**
 * Escapes regex metacharacters so `text` matches literally when interpolated into a
 * RegExp. Used for `base` and `channel`, which come from workflow inputs and must
 * never be interpreted as pattern syntax (semgrep detect-non-literal-regexp).
 */
function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

// highest `N` among `versions` shaped exactly `<base>-<channel>.N`, or 0 if none.
// Pure (takes the published version list) so it can be tested without `npm view`.
function highestPrereleaseNumberIn(versions, base, channel) {
    const pattern = new RegExp(`^${escapeRegExp(base)}-${escapeRegExp(channel)}\\.(\\d+)$`)
    const numbers = versions
        .map((version) => version.match(pattern))
        .filter(Boolean)
        .map((match) => Number(match[1]))
    return numbers.length > 0 ? Math.max(...numbers) : 0
}

// next prerelease number for `<base>-<channel>.N`, starting at 1
function highestPrereleaseNumber(packageName, base, channel) {
    return highestPrereleaseNumberIn(publishedVersions(packageName), base, channel)
}

/**
 * One N for every package sharing a base. If the highest N is missing from any
 * of them, an earlier run stopped part way, so that N is reused and the
 * packages already on npm are skipped at publish time. Otherwise N moves on.
 */
function resolvePrereleaseNumber(highestByPackage) {
    const highest = Math.max(...highestByPackage)
    if (highest === 0) return 1
    return highestByPackage.every((n) => n === highest) ? highest + 1 : highest
}

/**
 * Highest version on npm below `version` on the same channel or stable. Release notes
 * cover the commits since its gitHead, so the sha is only returned when npm has one.
 */
function previousRelease(packageName, version, channel) {
    const previous = publishedVersions(packageName)
        .filter((candidate) => matchesChannel(channel, candidate) || matchesChannel("latest", candidate))
        .filter((candidate) => semver.lt(candidate, version))
        .sort(semver.rcompare)[0]
    if (!previous) {
        return { version: "", sha: "" }
    }
    const gitHead = npmViewOrNull([`${packageName}@${previous}`, "gitHead"])
    return { version: previous, sha: /^[0-9a-f]{40}$/.test(gitHead || "") ? gitHead : "" }
}

function previousOutputs(coreVersion, channel) {
    const previous = previousRelease(workspaces.core.name, coreVersion, channel)
    if (previous.version) {
        const sha = previous.sha ? previous.sha.slice(0, 7) : "no gitHead"
        log(`previous release: ${workspaces.core.name}@${previous.version} (${sha})`)
    }
    return { previous_version: previous.version, previous_sha: previous.sha }
}

/**
 * Packages listed in .release-meta.json, in publish order. `manifestVersions` maps each
 * package name to its package.json version. Throws when the file and the manifests do
 * not line up, so a hand-edited file never publishes. Pure so it can be tested.
 */
function listedPackages(meta, manifestVersions) {
    const packages = meta && meta.packages
    if (!packages || typeof packages !== "object" || Array.isArray(packages)) {
        throw new Error(".release-meta.json must have a packages object")
    }
    const names = Object.keys(packages)
    if (names.length === 0) {
        throw new Error(".release-meta.json lists no packages")
    }
    for (const name of names) {
        if (!Object.values(workspaces).some((workspace) => workspace.name === name)) {
            throw new Error(`.release-meta.json lists unknown package '${name}'`)
        }
    }
    return Object.values(workspaces)
        .filter((workspace) => names.includes(workspace.name))
        .map((workspace) => {
            const version = packages[workspace.name]
            if (typeof version !== "string" || !channelPatterns.latest.test(version)) {
                throw new Error(`.release-meta.json: ${workspace.name} must be X.Y.Z (got '${version}')`)
            }
            if (manifestVersions[workspace.name] !== version) {
                throw new Error(
                    `.release-meta.json lists ${workspace.name}@${version} but package.json has ${manifestVersions[workspace.name]}`
                )
            }
            return { workspace, version }
        })
}

/**
 * What a latest run does with one listed package. `gitHead` is null when the version is
 * not on npm, otherwise the commit npm recorded for it ("" when there is none).
 * "published-here" lets a re-run of the same commit finish; "collision" means the version
 * shipped from another commit, so this run must not claim it.
 */
function releaseState(gitHead, head) {
    if (gitHead === null) return "new"
    return gitHead === head ? "published-here" : "collision"
}

// listed packages, after checking none of them was already published from another commit
function readReleaseMeta(head) {
    let meta
    try {
        meta = JSON.parse(fs.readFileSync(releaseMetaPath, "utf8"))
    } catch (error) {
        fail(`could not read .release-meta.json: ${error.message}`)
    }

    const manifestVersions = Object.fromEntries(
        Object.values(workspaces).map((workspace) => [workspace.name, readManifest(workspace).version])
    )
    let listed
    try {
        listed = listedPackages(meta, manifestVersions)
    } catch (error) {
        fail(error.message)
    }

    for (const { workspace, version } of listed) {
        const gitHead = versionExists(workspace.name, version)
            ? npmViewOrNull([`${workspace.name}@${version}`, "gitHead"]) || ""
            : null
        const state = releaseState(gitHead, head)
        if (state === "collision") {
            fail(
                `${workspace.name}@${version} was already published from ${gitHead || "unknown"}; prepare the branch again with a new version`
            )
        }
        if (state === "published-here") {
            log(`${workspace.name}@${version} was already published from this commit`)
        }
    }
    return listed
}

function waitForNpm(packageName, version, dryRun) {
    if (dryRun) {
        return
    }
    const attempts = 60
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
        if (versionExists(packageName, version)) {
            return
        }
        if (attempt < attempts) {
            console.log(`waiting for ${packageName}@${version} on npm (${attempt}/${attempts})`)
            execFileSync("sleep", ["10"])
        }
    }
    fail(`${packageName}@${version} was not visible on npm after ${attempts} attempts`)
}

function publishWorkspace(workspace, version, channel, dryRun) {
    if (versionExists(workspace.name, version)) {
        log(`${workspace.name}@${version} already on npm, skipping publish`)
        if (npmViewOrNull([`${workspace.name}@${channel}`, "version"]) !== version) {
            if (dryRun) {
                log(`would move dist-tag ${channel} to ${workspace.name}@${version}`)
            } else {
                runInherit("npm", ["dist-tag", "add", `${workspace.name}@${version}`, channel])
            }
        }
        return
    }

    const publishArgs = ["publish", "--workspace", workspace.dir, "--tag", channel, "--access", "public"]

    if (dryRun) {
        log(`would publish ${workspace.name}@${version} --tag ${channel}`)
        runInherit("npm", [...publishArgs, "--dry-run"])
        return
    }

    runInherit("npm", publishArgs)
    log(`published ${workspace.name}@${version}`)
}

function pushTag(workspace, version, dryRun) {
    const tag = `${workspace.name}@${version}`
    try {
        run("git", ["ls-remote", "--exit-code", "--tags", "origin", `refs/tags/${tag}`])
        log(`tag ${tag} already exists`)
        return
    } catch {
        // absent tag is the expected case
    }

    if (dryRun) {
        log(`would tag ${tag}`)
        return
    }

    run("git", ["tag", tag])
    runInherit("git", ["push", "origin", tag])
    log(`tagged ${tag}`)
}

function commandPublish(args) {
    const channel = args.values["--channel"]
    if (!channel || !channelPatterns[channel]) {
        fail("--channel must be latest, beta or canary")
    }

    const includeAi = args.flags.has("--include-ai")
    const includeVite8 = args.flags.has("--include-vite8")
    const dryRun = args.flags.has("--dry-run")
    const head = run("git", ["rev-parse", "HEAD"]).trim()
    const targets = []
    const pending = []

    appendSummary(`### Release: ${channel}${dryRun ? " (dry run)" : ""}\n\n`)

    // on latest .release-meta.json decides what ships; --include-ai and --include-vite8
    // only widen the prerelease channels
    if (channel === "latest") {
        targets.push(...readReleaseMeta(head))
    } else {
        for (const workspace of selectedWorkspaces(includeAi, includeVite8)) {
            const base = requiredBase(args, workspace)
            if (versionExists(workspace.name, base)) {
                fail(`${workspace.name}@${base} is already a published stable release, pick a new version`)
            }
            pending.push({ workspace, base })
        }
    }

    for (const base of new Set(pending.map((entry) => entry.base))) {
        const group = pending.filter((entry) => entry.base === base)
        const number = resolvePrereleaseNumber(
            group.map((entry) => highestPrereleaseNumber(entry.workspace.name, base, channel))
        )
        for (const { workspace } of group) {
            const version = `${base}-${channel}.${number}`
            setVersion(workspace, version)
            targets.push({ workspace, version })
        }
    }

    for (const target of targets) {
        if (!matchesChannel(channel, target.version)) {
            fail(`${target.workspace.name}@${target.version} is not a valid ${channel} version`)
        }
        log(`${target.workspace.name}@${target.version} -> ${channel}`)
    }

    const coreTarget = targets.find((target) => target.workspace === workspaces.core)
    const templatePin = coreTarget ? coreTarget.version : readManifest(workspaces.core).version

    if (!coreTarget && !versionExists(workspaces.core.name, templatePin)) {
        fail(`template pin catalyst-core@${templatePin} is not published on npm`)
    }

    const previous = previousOutputs(templatePin, channel)

    syncTemplates(templatePin)

    if (channel === "latest") {
        runInherit("node", [checkStableDepsScript, workspaces.core.dir, workspaces.cca.dir])
    }

    // core's prepublishOnly runs the build, under --dry-run too. Tag before waiting on
    // npm so a timed-out wait does not leave a published version untagged. Versions
    // already on npm (published-here on latest) are skipped but still tagged.
    for (const target of targets) {
        publishWorkspace(target.workspace, target.version, channel, dryRun)
        pushTag(target.workspace, target.version, dryRun)
        if (target.workspace === workspaces.core) {
            waitForNpm(target.workspace.name, target.version, dryRun)
        }
    }

    writeOutputs({
        core_version: templatePin,
        core_listed: String(Boolean(coreTarget)),
        sha: head,
        ...previous,
    })
}

module.exports = {
    resolvePrereleaseNumber,
    previousRelease,
    escapeRegExp,
    highestPrereleaseNumberIn,
    listedPackages,
    releaseState,
}

if (require.main === module) {
    const [subcommand, ...rest] = process.argv.slice(2)
    const parsed = parseArgs(rest)

    if (subcommand === "version") {
        commandVersion(parsed)
    } else if (subcommand === "publish") {
        commandPublish(parsed)
    } else {
        fail("usage: release.js <version|publish> [options]")
    }
}
