#!/usr/bin/env node
// tar 8 (and this CLI) require Node 22+. Check before loading any dependency.
if (parseInt(process.versions.node.split(".")[0], 10) < 22) {
    console.error(
        `create-catalyst-app requires Node.js 22 or later (found ${process.versions.node}). Please upgrade Node and retry.`
    )
    process.exit(1)
}
const { execFileSync, execSync } = require("child_process")
const Commander = require("commander")
const { Option } = require("commander")
// @clack/prompts is ESM-only. require() of ESM is only on by default from
// Node 20.19 / 22.12 (engines now requires >=22), so it is imported lazily in the
// scaffold action -- the only path that uses it.
/** @type {typeof import("@clack/prompts")} */
let clack
const { red, green, cyan, gray, bold } = require("ansis")
const { extractScaffoldArchive, extractMcpArchive } = require("./extractArchives.cjs")
const path = require("path")
const fs = require("fs")
var validate = require("validate-npm-package-name")
const packageJson = require("../package.json")
const {
    CCAError,
    createError,
    wrapForeignError,
    formatError,
    resolveOutputMode,
    getDebugEnvInfo,
} = require("./errors.cjs")
const { applyAppIdentity } = require("./appIdentity.cjs")
const { resolveStateManagement } = require("./options.cjs")
const { writeAgentFiles } = require("./agentFiles.cjs")
const outputMode = resolveOutputMode(process.argv)
// Colored (red) prefix only applies in default mode — verbose/debug boxes
// own their coloring internally (see errors.cjs#box).
const printError = (err) => {
    const debugEnv = outputMode === "debug" ? getDebugEnvInfo() : undefined
    const formatted = formatError(err, outputMode, debugEnv)
    console.error(outputMode === "default" ? red(formatted) : formatted)
}
// Inside a clack session: close it with a one-line reason tagged with the
// error's code and its docs link, on stderr like every other error.
// --verbose/--debug follow it with the registry's full report, which carries
// the link itself.
const cancelWithError = (err, message = err.message) => {
    const docs = outputMode === "default" && err.docUrl ? `\n   ${gray(`Docs: ${err.docUrl}`)}` : ""
    clack.cancel(`${message} ${gray(`[${err.code}]`)}${docs}`, { output: process.stderr })
    if (outputMode !== "default") printError(err)
}
const packageRoot = path.join(__dirname, "..")

let projectName = null
const program = new Commander.Command()
    .version(packageJson.version)
    .description("Scaffolding")
    .arguments("[folderName]")
    .usage(`${green("[folderName]")} [options]`)
    .action((name) => (projectName = name))
    .addOption(new Option("-y, --yes [yes]", "Use default configuration"))
    // No default here: without -s (and without -y) the prompt asks for it.
    .addOption(
        new Option(
            "-s, --state-management [stateManagement]",
            "Specify state management (rtk, redux, or none). Asked if left out"
        )
    )
    .action(async (folderName = null, cmd) => {
        try {
            let config = {
                folderName,
                language: null,
                tailWindSupport: null,
                description: null,
                stateManagement: null,
                mcpSupport: null,
            }

            if (process.argv.includes("new-route")) {
                const createRoutePath = path.join(__dirname, "../codemod/new-route/index.js")
                // Everything after new-route is its own: -p/--path and -c/--component.
                const routeArgs = process.argv.slice(process.argv.indexOf("new-route") + 1)
                execFileSync(process.execPath, [createRoutePath, ...routeArgs], { stdio: "inherit" })
                return
            }

            clack = await import("@clack/prompts")

            // Same identity as every other Catalyst command: accent-coloured
            // name, dim version.
            clack.intro(`${cyan(bold("create-catalyst-app"))} ${gray(packageJson.version)}`)

            // Use options provided through commander or prompt the user
            validateOptions(cmd)
            // -s wins, -y means "none", otherwise null and the prompt asks.
            config.stateManagement = resolveStateManagement(cmd)

            if (cmd.yes) {
                clack.log.info("Using default configuration")
                config = {
                    // A name given on the command line still wins over the default.
                    folderName: folderName || "my-app",
                    language: "js",
                    tailWindSupport: false,
                    description: "Default catalyst app",
                    // An explicit -s still wins over the default.
                    stateManagement: config.stateManagement,
                    mcpSupport: true,
                }
            }

            const projectName = config.folderName || (await promptProjectName())

            // Still needed for --yes and for a name passed as an argument:
            // those paths never reach the prompt's own validation.
            const isNameValid = validate(projectName)
            if (!isNameValid.validForNewPackages) {
                const reasons = [...(isNameValid.errors || []), ...(isNameValid.warnings || [])]
                cancelWithError(
                    createError("CCA-001", { details: reasons.length ? reasons.join("; ") : undefined }),
                    `"${projectName}" is not a valid package name: ${reasons.join(", ")}`
                )
                process.exit(1)
            }
            // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - projectName is checked by validate-npm-package-name (no separators or ..) before use.
            let projectPath = path.join(process.cwd(), projectName)
            if (fs.existsSync(projectPath)) {
                cancelWithError(
                    createError("CCA-002", {
                        message: `${projectName} already exists — choose another name or remove it.`,
                    })
                )
                process.exit(1)
            }
            const projectDescription = config.description || (await promptDescription())
            const language = config.language || (await promptTypescript())
            // These are booleans, so `!== null` collapsed a configured `false`
            // into `true` -- `--yes` installed Tailwind against its own default.
            // Only fall through to the prompt when nothing was configured.
            const tailWindSupport =
                config.tailWindSupport != null ? config.tailWindSupport : await promptTailwind()
            const stateManagement = config.stateManagement || (await promptStateManagement())
            const mcpSupport = config.mcpSupport != null ? config.mcpSupport : await promptMcp()

            // Define mapping of options to repository suffixes
            const repositorySuffixes = {
                js: "js",
                ts: "ts",
                redux: "redux",
                rtk: "rtk",
                none: "none",
            }

            const packageName = packageJson.name
            const packageVersion = packageJson.version

            const commonCodeDirectory = "package/templates/common"
            const selectedTemplateCode = `package/templates/${repositorySuffixes[stateManagement]}-${repositorySuffixes[language]}`
            const tailwindCodeDirectory = "package/templates/tailwind"
            const subDirectoriesToExtract = [commonCodeDirectory, selectedTemplateCode]
            if (tailWindSupport) subDirectoriesToExtract.push(tailwindCodeDirectory)

            const extractionDestination = projectName
            let tempDir
            ;(() => {
                try {
                    tempDir = createTempDir()

                    const packageFilePath = packNpmPackage(packageName, packageVersion, tempDir)

                    extractSubdirectory(packageFilePath)
                    createGitignore(projectName)
                    // appId and appName in config/config.json, from the project name.
                    applyAppIdentity(projectPath, projectName)

                    // npm's install output is hundreds of lines nobody reads
                    // when it works. Fold it behind a spinner, and print it in
                    // full only if the step actually fails.
                    runStep(`Installing dependencies`, () => {
                        runQuiet(
                            `cd ${projectName} && npm i && npm pkg set name=${projectName} ${projectDescription ? `description="${projectDescription}"` : ""} && git init --quiet`
                        )
                    })

                    if (tailWindSupport) {
                        runStep("Adding Tailwind CSS", () => {
                            runQuiet(
                                `cd ${projectName} && npm i tailwindcss@4.1.4 @tailwindcss/postcss@4.1.4`
                            )
                        })
                    }

                    runStep("Creating initial commit", () => {
                        runQuiet(
                            `cd ${projectName} && git add . && git commit -m "initial commit from Create Catalyst App"`
                        )
                    })

                    let mcpEntry = null
                    if (mcpSupport) {
                        const newMcpDir = path.join(
                            process.cwd(),
                            projectName, // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - projectName is checked by validate-npm-package-name (no separators or ..) before use.
                            "node_modules",
                            "catalyst-core",
                            "mcp_v2"
                        )
                        // Same treatment as the install: the setup script's
                        // own transcript (npm warnings, audit notices, DB
                        // paths) only matters when it fails.
                        const transcript = runStep(
                            "Setting up the MCP server",
                            () =>
                                runMcpSetup(newMcpDir, path.join(process.cwd(), projectName), { quiet: true }) // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - projectName is checked by validate-npm-package-name (no separators or ..) before use.
                        )
                        for (const warning of mcpWarnings(transcript)) clack.log.warn(warning)
                        // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - newMcpDir is built from the validated projectName.
                        mcpEntry = path.join(newMcpDir, "mcp.js")
                    }

                    clack.note(
                        [
                            `${cyan("npm start".padEnd(16))}${gray("Start the development server")}`,
                            `${cyan("npm run build".padEnd(16))}${gray("Bundle the app for production")}`,
                            `${cyan("npm run serve".padEnd(16))}${gray("Serve the production build")}`,
                        ].join("\n"),
                        `Created ${bold(projectName)}`
                    )

                    if (mcpEntry) {
                        // The one thing from the MCP setup a person has to act
                        // on: the entry to paste into their MCP client.
                        clack.note(
                            [
                                gray("Add to your MCP client (Claude, Cursor, Windsurf):"),
                                `"catalyst-mcp": {`,
                                `  "command": "node",`,
                                // Stringified: a Windows path's backslashes must be escaped to paste as JSON.
                                `  "args": [${JSON.stringify(mcpEntry)}]`,
                                `}`,
                            ].join("\n"),
                            "MCP server"
                        )
                    }

                    clack.outro(`Next: ${cyan(`cd ${projectName}`)} && ${cyan("npm start")}`)
                } catch (error) {
                    // The step that failed already printed its own output.
                    const catalystError = error instanceof CCAError ? error : wrapForeignError(error)
                    cancelWithError(catalystError, `Could not create ${projectName}: ${error.message}`)
                    // process.exit skips the finally below, leaving a temp-* folder behind.
                    deleteDirectory(tempDir)
                    process.exit(1)
                } finally {
                    deleteDirectory(tempDir)
                }
            })()
            function packNpmPackage(packageName, packageVersion, tempDir) {
                const tarballFileName = `${packageName}-${packageVersion}.tgz`
                const tarballFilePath = `${tempDir}${path.sep}${tarballFileName}`

                try {
                    if (process.env.CREATE_CATALYST_APP_PACK_SOURCE === "local") {
                        runNpm(["pack", `--pack-destination=${tempDir}`, "--silent"], { cwd: packageRoot })
                    } else {
                        runNpm(["pack", `${packageName}@${packageVersion}`, "--silent"], { cwd: tempDir })
                    }

                    return tarballFilePath
                } catch (error) {
                    throw createError("CCA-006", { cause: error })
                }
            }

            // Function to create a temporary directory
            function createTempDir() {
                const tempDir = fs.mkdtempSync(path.join(process.cwd(), "temp-"))

                return tempDir
            }

            // Function to extract subdirectory from npm package and delete tar file
            function extractSubdirectory(packageFilePath) {
                try {
                    extractScaffoldArchive(packageFilePath, path.join(process.cwd()), {
                        subDirectoriesToExtract,
                        commonCodeDirectory,
                        selectedTemplateCode,
                        tailwindCodeDirectory,
                        extractionDestination,
                    })
                } catch (e) {
                    throw createError("CCA-007", { cause: e })
                }
            }
        } catch (error) {
            const catalystError = error instanceof CCAError ? error : wrapForeignError(error)
            printError(catalystError)
            process.exit(1)
        }
    })
    .allowUnknownOption()

program
    .command("catalyst-mcp")
    .description("Set up MCP server in an existing catalyst project")
    .action(() => {
        try {
            // The server lives in the app's node_modules/catalyst-core, so an
            // empty folder or a folder that is not a Catalyst app has nowhere
            // to put it. Say so instead of failing on the download below.
            let appPkg = null
            try {
                appPkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8"))
            } catch {
                appPkg = null
            }
            if (!appPkg || !{ ...appPkg.dependencies, ...appPkg.devDependencies }["catalyst-core"]) {
                throw createError("CCA-008", {
                    message: "This folder is not a Catalyst app",
                    details: `${process.cwd()} has no package.json that depends on catalyst-core. The MCP server is set up inside an app, in node_modules/catalyst-core/mcp_v2.`,
                    suggestedAction:
                        "Run `npx create-catalyst-app catalyst-mcp` from your app's folder, or create an app with `npx create-catalyst-app@latest my-app` and answer yes when it asks about the MCP server.",
                })
            }
            const catalystCoreDir = path.join(process.cwd(), "node_modules", "catalyst-core")
            if (!fs.existsSync(path.join(catalystCoreDir, "package.json"))) {
                throw createError("CCA-008", {
                    message: "catalyst-core is not installed",
                    details: `package.json depends on catalyst-core, but ${catalystCoreDir} does not exist.`,
                    suggestedAction:
                        "Run `npm install`, then run `npx create-catalyst-app catalyst-mcp` again.",
                })
            }

            const mcpDir = path.join(catalystCoreDir, "mcp_v2")
            const setupPath = path.join(mcpDir, "setup.js")

            if (!fs.existsSync(setupPath)) {
                console.log(cyan("mcp_v2 not found in catalyst-core. Downloading from GitHub..."))
                const tarballUrl = "https://github.com/tata1mg/catalyst-core/archive/refs/heads/main.tar.gz"
                const tarballPath = path.join(catalystCoreDir, "_mcp_v2_tarball.tar.gz")
                const repoMcpDir = "catalyst-core-main/packages/catalyst-core/mcp_v2"
                execSync(`curl -fsSL "${tarballUrl}" -o "${tarballPath}"`, { stdio: "inherit" })
                fs.mkdirSync(mcpDir, { recursive: true })
                extractMcpArchive(tarballPath, mcpDir, repoMcpDir)
                fs.unlinkSync(tarballPath)
                console.log(cyan("mcp_v2 downloaded successfully."))
            }

            runMcpSetup(mcpDir)

            // New apps get these from the template; give existing apps the same.
            try {
                const { agents, claude } = writeAgentFiles(
                    process.cwd(),
                    path.join(__dirname, "../templates/common")
                )
                console.log(
                    cyan(
                        {
                            written: "Wrote AGENTS.md",
                            appended: "Added the Catalyst section to AGENTS.md",
                            present: "AGENTS.md already has the Catalyst section",
                        }[agents]
                    )
                )
                if (claude === "written") console.log(cyan("Wrote CLAUDE.md"))
                if (claude === "no-reference") {
                    console.log(
                        cyan(
                            "CLAUDE.md does not mention AGENTS.md. Claude Code reads CLAUDE.md, so add a line `@AGENTS.md` to it."
                        )
                    )
                }
            } catch (error) {
                console.warn(`Could not write AGENTS.md or CLAUDE.md: ${error.message}`)
            }
        } catch (error) {
            const catalystError = error instanceof CCAError ? error : createError("CCA-008", { cause: error })
            printError(catalystError)
            process.exit(1)
        }
    })

program.parse(process.argv)

/**
 * @param {string} mcpDir
 * @param {string} [cwd]
 * @param {{quiet?: boolean}} [options] - quiet captures the output and returns
 *   it (printed only on failure); otherwise it streams, for `catalyst-mcp`.
 */
function runMcpSetup(mcpDir, cwd = process.cwd(), { quiet = false } = {}) {
    // The MCP server uses Node's built-in SQLite, which has full-text search
    // from Node 22.16. Older Node needs better-sqlite3 as a fallback.
    const [major, minor] = process.versions.node.split(".").map(Number)
    const needsNativeSqlite = major < 22 || (major === 22 && minor < 16)

    const pkgPath = `${mcpDir}${path.sep}package.json`
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"))
    if (needsNativeSqlite) {
        pkg.dependencies = { ...pkg.dependencies, "better-sqlite3": "^12.8.0" }
        fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2))
    }

    const say = (message) => (quiet ? null : console.log(cyan(message)))

    // Nothing to install unless the server declares runtime dependencies.
    const mcpNodeModules = `${mcpDir}${path.sep}node_modules`
    const hasDependencies = Object.keys(pkg.dependencies || {}).length > 0
    let needsInstall = hasDependencies && !fs.existsSync(mcpNodeModules)

    if (needsNativeSqlite && !needsInstall) {
        try {
            execSync(`node -e "require('better-sqlite3')"`, { cwd: mcpDir, stdio: "pipe" })
        } catch {
            say("Detected incompatible better-sqlite3 build. Reinstalling...")
            fs.rmSync(mcpNodeModules, { recursive: true, force: true })
            needsInstall = true
        }
    }

    if (!quiet) {
        if (needsInstall) {
            say("Installing mcp_v2 dependencies...")
            execSync("npm install --omit=dev", { cwd: mcpDir, stdio: "inherit" })
        }
        execFileSync(process.execPath, [`${mcpDir}${path.sep}setup.js`], { cwd, stdio: "inherit" })
        return ""
    }

    let transcript = ""
    if (needsInstall) transcript += runQuiet(`npm install --omit=dev --no-audit --no-fund`, { cwd: mcpDir })
    transcript += runQuiet(`"${process.execPath}" "${mcpDir}${path.sep}setup.js"`, { cwd })
    return transcript
}

/**
 * Warnings worth surfacing from an otherwise-hidden MCP setup transcript, e.g.
 * a knowledge-base sync that could not reach GitHub. The setup marks them ⚠.
 */
function mcpWarnings(transcript) {
    const lines = String(transcript || "").split("\n")
    const warnings = []
    for (const [index, line] of lines.entries()) {
        const match = /^\s*⚠\s*(.+)$/.exec(line)
        if (!match) continue
        const next = lines[index + 1]?.trim()
        warnings.push(next && !/^[⚠✓]/.test(next) ? `${match[1]}. ${next}` : match[1])
    }
    return warnings
}

/**
 * Run npm directly, or through a shell on Windows: npm is a .cmd there, which Node
 * refuses to spawn (EINVAL). A Windows path cannot contain a double quote, so
 * quoting each argument is enough.
 */
function runNpm(args, options) {
    if (process.platform !== "win32") return execFileSync("npm", args, options)
    // nosemgrep: javascript.lang.security.detect-child-process.detect-child-process - arguments come from this package's own package.json and a folder this process created.
    return execSync(["npm", ...args.map((arg) => `"${arg}"`)].join(" "), options)
}

/**
 * Run a command with its output captured rather than inherited.
 *
 * On failure the captured output is printed, so a broken install still shows
 * npm's actual error instead of just a non-zero exit code.
 */
function runQuiet(command, { cwd } = {}) {
    try {
        // nosemgrep: javascript.lang.security.detect-child-process.detect-child-process - Internal scaffolding commands built from a validated project name.
        return execSync(command, { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8", cwd })
    } catch (error) {
        const details = [error.stdout, error.stderr].filter(Boolean).join("\n").trim()
        if (details) {
            process.stderr.write(`\n${details}\n`)
        }
        throw error
    }
}

/**
 * Announce a step, run it, and report the outcome.
 *
 * Deliberately not clack's spinner: the work below is synchronous (execSync),
 * so a spinner's timer never fires and the user stares at one frozen frame for
 * the whole of `npm i` -- which reads as a hang. A static line that says what
 * is happening is honest; a stopped animation is not.
 */
function runStep(message, fn) {
    // Announced before, not after: the work below is synchronous (execSync),
    // so nothing else can report progress while `npm i` runs for minutes. One
    // line per step -- the failure branch is what changes the outcome, and it
    // says so explicitly.
    clack.log.step(message)
    try {
        return fn()
    } catch (error) {
        clack.log.error(`${message} failed`)
        throw error
    }
}

/**
 * Exit cleanly when the user hits Ctrl-C.
 *
 * The previous prompt library returned undefined on cancel and the scaffolder
 * carried on with it, producing a half-configured project from an answer the
 * user never gave.
 */
function exitIfCancelled(value) {
    if (clack.isCancel(value)) {
        clack.cancel("Cancelled — nothing was created.")
        process.exit(130)
    }
    return value
}

async function promptStateManagement() {
    return exitIfCancelled(
        await clack.select({
            message: "Choose state management",
            options: [
                { value: "none", label: "None" },
                { value: "redux", label: "Redux" },
                { value: "rtk", label: "Redux Toolkit (RTK)" },
            ],
            initialValue: "none",
        })
    )
}

async function promptProjectName() {
    return exitIfCancelled(
        await clack.text({
            message: "What is your project named?",
            placeholder: "my-app",
            defaultValue: "my-app",
            validate(value) {
                const name = (value || "my-app").trim()
                const result = validate(name)
                if (!result.validForNewPackages) {
                    return (result.errors || result.warnings || ["Invalid package name"])[0]
                }
                // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - projectName is checked by validate-npm-package-name (no separators or ..) before use.
                if (fs.existsSync(path.join(process.cwd(), name))) {
                    return `${name} already exists in this directory`
                }
                return undefined
            },
        })
    ).trim()
}

async function promptDescription() {
    const value = exitIfCancelled(
        await clack.text({
            message: "What is your project description?",
            placeholder: "optional",
            defaultValue: "",
        })
    )
    return value ? value.trim() : null
}

async function promptTypescript() {
    return exitIfCancelled(
        await clack.select({
            message: "Would you like to use TypeScript?",
            options: [
                { value: "js", label: "JavaScript" },
                { value: "ts", label: "TypeScript" },
            ],
            initialValue: "js",
        })
    )
}

async function promptTailwind() {
    return exitIfCancelled(
        await clack.confirm({
            message: "Would you like to use Tailwind CSS?",
            initialValue: false,
        })
    )
}

async function promptMcp() {
    return exitIfCancelled(
        await clack.confirm({
            message: "Would you like to set up an MCP server?",
            initialValue: true,
        })
    )
}

function validateOptions(cmd) {
    // Validate language option
    if (cmd.lang && !["js", "ts"].includes(cmd.lang.toLowerCase())) {
        throw createError("CCA-003")
    }

    if (cmd.yes && typeof cmd.yes !== "boolean") {
        throw createError("CCA-005")
    }
}

function deleteDirectory(dirPath) {
    if (dirPath && fs.existsSync(dirPath)) {
        fs.readdirSync(dirPath).forEach((file) => {
            const currentPath = `${dirPath}${path.sep}${file}`
            if (fs.lstatSync(currentPath).isDirectory()) {
                deleteDirectory(currentPath)
            } else {
                fs.unlinkSync(currentPath)
            }
        })
        fs.rmdirSync(dirPath)
    }
}

// Function to create a .gitignore file with the hardcoded patterns
function createGitignore(projectName) {
    // credentials/ holds signing keys, .catalyst/ per-machine CLI state, and
    // build-output/ the signed store builds.
    const gitiIgnorePatterns = [
        "node_modules",
        "build",
        "logs",
        "credentials/",
        ".catalyst/",
        "build-output/",
    ]

    const gitignorePath = `${process.cwd()}${path.sep}${projectName}${path.sep}.gitignore`

    if (fs.existsSync(gitignorePath)) {
        printError(createError("CCA-009"))
        return
    }

    fs.writeFileSync(gitignorePath, gitiIgnorePatterns.join("\n"))
}
