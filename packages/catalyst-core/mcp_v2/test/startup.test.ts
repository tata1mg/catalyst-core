const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { spawnSync } = require("node:child_process")

describe("first-run MCP setup", () => {
    let root: string
    let mcp: string

    beforeEach(() => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-mcp-startup-"))
        mcp = path.join(root, "mcp_v2")
        const source = path.resolve(__dirname, "..")
        fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "catalyst-core", version: "1.4.1" }))
        fs.cpSync(source, mcp, {
            recursive: true,
            filter: (file: string) => !/^(?:node_modules|test|context\.db(?:$|-)|coverage|confirmed-sites\.json)/.test(path.relative(source, file)),
        })
    })

    afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

    function start(preload?: string) {
        const args = preload ? ["--require", preload] : []
        return spawnSync(process.execPath, [...args, path.join(mcp, "mcp.js")], {
            cwd: root,
            encoding: "utf8",
            timeout: 10000,
            input: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05" } }) + "\n",
        })
    }

    it("keeps stdout JSON-RPC-only and preserves console.log after setup", () => {
        const preload = path.join(mcp, "check-console.cjs")
        fs.writeFileSync(preload, `
            const original = console.log
            process.on("exit", () => process.stderr.write(console.log === original ? "console-preserved\\n" : "console-replaced\\n"))
        `)
        const run = start(preload)
        expect(run.status, run.stderr).toBe(0)
        expect(run.stdout.trim().split("\n").map((line: string) => JSON.parse(line))).toEqual([
            expect.objectContaining({ jsonrpc: "2.0", id: 1, result: expect.any(Object) }),
        ])
        expect(run.stderr).toContain("Setup complete")
        expect(run.stderr).toContain("console-preserved")
        expect(fs.statSync(path.join(mcp, "context.db")).size).toBeGreaterThan(0)
    })

    it("retains the startup JSON error when setup fails", () => {
        fs.writeFileSync(path.join(mcp, "setup.js"), 'throw new Error("fixture setup failure")')
        const run = start()
        expect(run.status).toBe(1)
        expect(run.stdout).toBe("")
        const error = JSON.parse(run.stderr.trim().split("\n").at(-1))
        expect(error).toMatchObject({
            jsonrpc: "2.0",
            id: null,
            error: { code: -32000, message: expect.stringMatching(/Auto-setup failed:.*Run manually:/) },
        })
    })
})
