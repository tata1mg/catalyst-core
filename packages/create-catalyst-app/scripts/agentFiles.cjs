// Gives an existing app the agent instructions that new apps get from the
// template (templates/common/AGENTS.md and CLAUDE.md), used by `catalyst-mcp`.
const fs = require("fs")
const path = require("path")

const START_MARKER = "<!-- catalyst:agents:start -->"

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
    const section = fs.readFileSync(path.join(templateDir, "AGENTS.md"), "utf8")

    /** @type {"written" | "appended" | "present"} */
    let agents
    const agentsPath = path.join(appDir, "AGENTS.md")
    if (!fs.existsSync(agentsPath)) {
        fs.writeFileSync(agentsPath, section)
        agents = "written"
    } else {
        const current = fs.readFileSync(agentsPath, "utf8")
        if (current.includes(START_MARKER)) {
            agents = "present"
        } else {
            const separator = current === "" ? "" : current.endsWith("\n") ? "\n" : "\n\n"
            fs.appendFileSync(agentsPath, separator + section)
            agents = "appended"
        }
    }

    /** @type {"written" | "present" | "no-reference"} */
    let claude
    const claudePath = path.join(appDir, "CLAUDE.md")
    if (!fs.existsSync(claudePath)) {
        fs.writeFileSync(claudePath, "@AGENTS.md\n")
        claude = "written"
    } else {
        claude = fs.readFileSync(claudePath, "utf8").includes("AGENTS.md") ? "present" : "no-reference"
    }

    return { agents, claude }
}

module.exports = { writeAgentFiles, START_MARKER }
