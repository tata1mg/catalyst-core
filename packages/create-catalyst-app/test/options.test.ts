// How -s/--state-management and -y decide whether the state management
// prompt is shown (scripts/options.cjs, used by scripts/cli.cjs).
const options: typeof import("../scripts/options.cjs") = require("../scripts/options.cjs")
const { spawnSync }: typeof import("child_process") = require("child_process")
const os: typeof import("os") = require("os")
const path: typeof import("path") = require("path")

const cli = path.join(__dirname, "..", "scripts", "cli.cjs")

describe("resolveStateManagement", () => {
    it("asks when neither -s nor -y is given", () => {
        expect(options.resolveStateManagement({})).toBeNull()
        expect(options.resolveStateManagement()).toBeNull()
    })

    it('uses "none" for -y without -s', () => {
        expect(options.resolveStateManagement({ yes: true })).toBe("none")
    })

    it.each([
        [{ stateManagement: "redux" }, "redux"],
        [{ stateManagement: "rtk" }, "rtk"],
        [{ stateManagement: "none" }, "none"],
        [{ stateManagement: "RTK" }, "rtk"],
        [{ stateManagement: "redux", yes: true }, "redux"],
        [{ stateManagement: "rtk", yes: true }, "rtk"],
    ])("an explicit -s skips the prompt: %o -> %s", (cmd, value) => {
        expect(options.resolveStateManagement(cmd)).toBe(value)
    })

    it.each([
        [{ stateManagement: "mobx" }],
        [{ stateManagement: true }],
        [{ stateManagement: "mobx", yes: true }],
    ])("rejects %o with CCA-004", (cmd) => {
        expect(() => options.resolveStateManagement(cmd)).toThrow(
            expect.objectContaining({ code: "CCA-004" })
        )
    })
})

describe("cli.cjs -s", () => {
    function run(args: string[]) {
        const result = spawnSync(process.execPath, [cli, "zz-options-test", ...args], {
            cwd: os.tmpdir(),
            encoding: "utf8",
            env: { ...process.env, NO_COLOR: "1" },
        })
        return { status: result.status, output: result.stdout + result.stderr }
    }

    it.each([[["-s", "mobx"]], [["-s"]], [["-y", "-s", "mobx"]]])(
        "%o fails with CCA-004 before creating anything",
        (args) => {
            const { status, output } = run(args)
            expect(status).toBe(1)
            expect(output).toContain("CCA-004")
            expect(output).toContain('It must be "rtk", "redux", or "none"')
        }
    )
})
