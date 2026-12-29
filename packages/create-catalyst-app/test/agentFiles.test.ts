// How `catalyst-mcp` gives an existing app AGENTS.md and CLAUDE.md
// (scripts/agentFiles.cjs, used by scripts/cli.cjs).
const agentFiles: typeof import("../scripts/agentFiles.cjs") = require("../scripts/agentFiles.cjs")
const fs: typeof import("fs") = require("fs")
const os: typeof import("os") = require("os")
const path: typeof import("path") = require("path")

const templateDir = path.join(__dirname, "..", "templates", "common")
const template = fs.readFileSync(path.join(templateDir, "AGENTS.md"), "utf8")

let appDir: string
beforeEach(() => {
    appDir = fs.mkdtempSync(path.join(os.tmpdir(), "cca-agent-files-"))
})
afterEach(() => {
    fs.rmSync(appDir, { recursive: true, force: true })
})

const read = (name: string) => fs.readFileSync(path.join(appDir, name), "utf8")
const write = (name: string, content: string) => fs.writeFileSync(path.join(appDir, name), content)
const run = () => agentFiles.writeAgentFiles(appDir, templateDir)

describe("the template", () => {
    it("wraps AGENTS.md in the Catalyst markers", () => {
        const lines = template.trimEnd().split("\n")
        expect(lines[0]).toBe("<!-- catalyst:agents:start -->")
        expect(lines[lines.length - 1]).toBe("<!-- catalyst:agents:end -->")
        expect(agentFiles.START_MARKER).toBe(lines[0])
    })

    it("tells the agent which Catalyst MCP tool to ask about a slow page or a runtime problem", () => {
        expect(template).toContain("`performance_check`")
        expect(template).toContain("`plan_browser_debug`")
    })

    it("has CLAUDE.md as exactly @AGENTS.md", () => {
        expect(fs.readFileSync(path.join(templateDir, "CLAUDE.md"), "utf8")).toBe("@AGENTS.md\n")
    })
})

describe("writeAgentFiles", () => {
    it("writes both files when neither exists", () => {
        expect(run()).toEqual({ agents: "written", claude: "written" })
        expect(read("AGENTS.md")).toBe(template)
        expect(read("CLAUDE.md")).toBe("@AGENTS.md\n")
    })

    it("appends the section once to an AGENTS.md without it, keeping its content", () => {
        const own = "# My app\n\nUse pnpm.\n"
        write("AGENTS.md", own)
        expect(run().agents).toBe("appended")
        expect(read("AGENTS.md")).toBe(`${own}\n${template}`)
        expect(run().agents).toBe("present")
        expect(read("AGENTS.md")).toBe(`${own}\n${template}`)
    })

    it("adds the blank line when the existing AGENTS.md has no trailing newline", () => {
        write("AGENTS.md", "Use pnpm.")
        run()
        expect(read("AGENTS.md")).toBe(`Use pnpm.\n\n${template}`)
    })

    it("leaves an AGENTS.md that already has the section byte for byte", () => {
        const own = `# Notes\n\n${template}\nMore notes after it.\n`
        write("AGENTS.md", own)
        expect(run().agents).toBe("present")
        expect(read("AGENTS.md")).toBe(own)
    })

    it("is a no-op the second time", () => {
        run()
        const before = [read("AGENTS.md"), read("CLAUDE.md")]
        expect(run()).toEqual({ agents: "present", claude: "present" })
        expect([read("AGENTS.md"), read("CLAUDE.md")]).toEqual(before)
    })

    it("keeps a CLAUDE.md that references AGENTS.md", () => {
        write("CLAUDE.md", "# Rules\n\nSee @AGENTS.md\n")
        expect(run().claude).toBe("present")
        expect(read("CLAUDE.md")).toBe("# Rules\n\nSee @AGENTS.md\n")
    })

    it("never modifies a CLAUDE.md that does not reference AGENTS.md", () => {
        write("CLAUDE.md", "# Rules\n\nBe brief.")
        expect(run().claude).toBe("no-reference")
        expect(read("CLAUDE.md")).toBe("# Rules\n\nBe brief.")
    })
})
