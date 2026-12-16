// Gives an existing app the agent instructions that new apps get from the
// template (templates/common/AGENTS.md and CLAUDE.md), used by `catalyst-mcp`.
const fs = require("fs")
const path = require("path")

const START_MARKER = "<!-- catalyst:agents:start -->"

/**
 * Creates the file with `content` unless it already exists. One step, so
 * nothing can change between looking for the file and writing it.
 * @param {string} file
 * @param {string} content
 * @returns {boolean} true when the file was created
 */
function createIfAbsent(file, content) {
    let fd
    try {
        fd = fs.openSync(file, "wx")
    } catch (error) {
        if (error.code === "EEXIST") return false
        throw error
    }
    try {
        fs.writeSync(fd, content)
    } finally {
        fs.closeSync(fd)
    }
    return true
}

/**
 * AGENTS.md: written when absent, left alone when it already has the Catalyst
 * section (the start marker), otherwise the section is appended at the end.
 * CLAUDE.md: written as `@AGENTS.md` when absent, never modified when present.
 *
 * @param {string} appDir
 * @param {string} templateDir - the folder holding the template's AGENTS.md
 * @returns {{ agents: "written" | "appended" | "present", claude: "written" | "present" | "no-reference" }}
 */
function writeAgentFiles(appDir, templateDir) {
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - templateDir is this package's own templates folder and the file name is fixed.
    const section = fs.readFileSync(path.join(templateDir, "AGENTS.md"), "utf8")

    /** @type {"written" | "appended" | "present"} */
    let agents
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - appDir is the folder the command runs in and the file name is fixed.
    const agentsPath = path.join(appDir, "AGENTS.md")
    if (createIfAbsent(agentsPath, section)) {
        agents = "written"
    } else {
        // Read and append through one handle to the same file.
        const fd = fs.openSync(agentsPath, "a+")
        try {
            const current = fs.readFileSync(fd, "utf8")
            if (current.includes(START_MARKER)) {
                agents = "present"
            } else {
                const separator = current === "" ? "" : current.endsWith("\n") ? "\n" : "\n\n"
                fs.writeSync(fd, separator + section)
                agents = "appended"
            }
        } finally {
            fs.closeSync(fd)
        }
    }

    /** @type {"written" | "present" | "no-reference"} */
    let claude
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - appDir is the folder the command runs in and the file name is fixed.
    const claudePath = path.join(appDir, "CLAUDE.md")
    if (createIfAbsent(claudePath, "@AGENTS.md\n")) {
        claude = "written"
    } else {
        claude = fs.readFileSync(claudePath, "utf8").includes("AGENTS.md") ? "present" : "no-reference"
    }

    return { agents, claude }
}

module.exports = { writeAgentFiles, START_MARKER }
