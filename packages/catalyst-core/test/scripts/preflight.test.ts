import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { mkdtempSync, rmSync, mkdirSync, symlinkSync, writeFileSync } from "fs"
import { tmpdir } from "os"
import path from "path"
import {
    renderRegistryError,
    runStaticPreflight,
    runStaticPreflightOrExit,
    runSetupChecks,
    reportSetupChecks,
    writeBuildInfo,
    checkBuildMatchesConfig,
} from "../../src/scripts/preflight.js"
import { createError } from "../../src/errors/index.js"
import { ERROR_CODES } from "../../src/errors/registry.js"

// runStaticPreflight(appDir) reads config/config.json + package.json from a
// real directory and returns an array of CatalystError for every failure it
// finds (empty = the app would pass). These tests build throwaway app dirs
// and assert the codes.

const VALID_CONFIG = {
    NODE_SERVER_HOSTNAME: "localhost",
    NODE_SERVER_PORT: 3000,
    BUILD_OUTPUT_PATH: "build",
    PUBLIC_STATIC_ASSET_PATH: "/assets/",
    PUBLIC_STATIC_ASSET_URL: "http://localhost:3000",
    CLIENT_ENV_VARIABLES: [],
}
const VALID_PKG = {
    name: "fixture-app",
    _moduleAliases: {
        "@api": "api.js",
        "@containers": "src/js/containers",
        "@server": "server",
        "@config": "config",
        "@css": "src/static/css",
        "@routes": "src/js/routes/",
    },
}

let appDir: string

function writeApp({ config, pkg }: { config?: unknown; pkg?: unknown }) {
    if (config !== undefined) {
        mkdirSync(path.join(appDir, "config"), { recursive: true })
        writeFileSync(
            path.join(appDir, "config", "config.json"),
            typeof config === "string" ? config : JSON.stringify(config)
        )
    }
    if (pkg !== undefined) {
        writeFileSync(path.join(appDir, "package.json"), typeof pkg === "string" ? pkg : JSON.stringify(pkg))
    }
}

const codes = (dir: string) => runStaticPreflight(dir).map((e) => e.code)

beforeEach(() => {
    appDir = mkdtempSync(path.join(tmpdir(), "preflight-test-"))
})
afterEach(() => {
    rmSync(appDir, { recursive: true, force: true })
})

describe("runStaticPreflight", () => {
    it("returns [] for a fully valid app", () => {
        writeApp({ config: VALID_CONFIG, pkg: VALID_PKG })
        expect(runStaticPreflight(appDir)).toEqual([])
    })

    it("PREFLIGHT-001 when config/config.json is absent", () => {
        writeApp({ pkg: VALID_PKG })
        expect(codes(appDir)).toContain(ERROR_CODES.PREFLIGHT_CONFIG_MISSING)
    })

    it("PREFLIGHT-001 when config/config.json is malformed JSON", () => {
        writeApp({ config: "{ not json", pkg: VALID_PKG })
        expect(codes(appDir)).toContain(ERROR_CODES.PREFLIGHT_CONFIG_MISSING)
    })

    it("PREFLIGHT-003 when a required config key is missing", () => {
        const { NODE_SERVER_PORT: _omit, ...partial } = VALID_CONFIG
        writeApp({ config: partial, pkg: VALID_PKG })
        expect(codes(appDir)).toContain(ERROR_CODES.PREFLIGHT_CONFIG_KEY_MISSING)
    })

    it("PREFLIGHT-004 when package.json is absent", () => {
        writeApp({ config: VALID_CONFIG })
        expect(codes(appDir)).toContain(ERROR_CODES.PREFLIGHT_PACKAGE_JSON_MISSING)
    })

    it("PREFLIGHT-005 when package.json is malformed JSON", () => {
        writeApp({ config: VALID_CONFIG, pkg: "{ nope" })
        expect(codes(appDir)).toContain(ERROR_CODES.PREFLIGHT_PACKAGE_JSON_INVALID)
    })

    it("PREFLIGHT-006 when _moduleAliases is absent", () => {
        writeApp({ config: VALID_CONFIG, pkg: { name: "x" } })
        expect(codes(appDir)).toContain(ERROR_CODES.PREFLIGHT_MODULE_ALIAS_MISSING)
    })

    it("PREFLIGHT-009 when a required alias is missing", () => {
        const { "@containers": _drop, ...aliases } = VALID_PKG._moduleAliases
        writeApp({ config: VALID_CONFIG, pkg: { name: "x", _moduleAliases: aliases } })
        expect(codes(appDir)).toContain(ERROR_CODES.PREFLIGHT_MODULE_ALIAS_KEY_MISSING)
    })

    it("collects MULTIPLE failures in one pass (config + package.json both broken)", () => {
        writeApp({}) // neither file written
        const found = codes(appDir)
        expect(found).toContain(ERROR_CODES.PREFLIGHT_CONFIG_MISSING)
        expect(found).toContain(ERROR_CODES.PREFLIGHT_PACKAGE_JSON_MISSING)
        expect(found.length).toBeGreaterThanOrEqual(2)
    })

    it("every returned item is a CatalystError with a docUrl", () => {
        writeApp({})
        for (const err of runStaticPreflight(appDir)) {
            expect(err.name).toBe("CatalystError")
            expect(err.docUrl).toMatch(/\/errors\/PREFLIGHT\/PREFLIGHT-\d{3}\.md$/)
        }
    })

    it("PREFLIGHT-005 when package.json parses to a non-object value", () => {
        writeApp({ config: VALID_CONFIG, pkg: '"not-an-object"' })
        expect(codes(appDir)).toContain(ERROR_CODES.PREFLIGHT_PACKAGE_JSON_INVALID)
    })
})

describe("renderRegistryError & runStaticPreflightOrExit", () => {
    class Exit extends Error {}

    afterEach(() => {
        vi.restoreAllMocks()
    })

    it("formats errors differently across default, verbose, and debug modes", () => {
        const err = createError(ERROR_CODES.PREFLIGHT_CONFIG_MISSING, { details: "missing config" })

        const defaultOut = renderRegistryError(err, "default", { scope: "preflight" })
        const verboseOut = renderRegistryError(err, "verbose", { scope: "preflight" })
        const debugOut = renderRegistryError(err, "debug", { scope: "preflight" })

        expect(defaultOut).toContain("preflight")
        expect(defaultOut).toContain("PREFLIGHT-001")
        expect(verboseOut).toContain("PREFLIGHT-001")
        expect(debugOut).toContain(process.version)
    })

    it("returns cleanly when preflight passes", () => {
        mkdirSync(path.join(appDir, "config"), { recursive: true })
        writeFileSync(path.join(appDir, "config", "config.json"), JSON.stringify(VALID_CONFIG))
        writeFileSync(path.join(appDir, "package.json"), JSON.stringify(VALID_PKG))

        const exitSpy = vi.spyOn(process, "exit").mockImplementation((() => {
            throw new Exit()
        }) as never)
        const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})

        expect(() => runStaticPreflightOrExit(appDir)).not.toThrow()
        expect(exitSpy).not.toHaveBeenCalled()
        expect(errorSpy).not.toHaveBeenCalled()
    })

    it("prints one error without a summary count and exits 1 for a single failure", () => {
        writeApp({ pkg: VALID_PKG })
        const exitSpy = vi.spyOn(process, "exit").mockImplementation((() => {
            throw new Exit()
        }) as never)
        const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})

        expect(() => runStaticPreflightOrExit(appDir)).toThrow(Exit)
        expect(exitSpy).toHaveBeenCalledWith(1)
        const printed = errorSpy.mock.calls.map((c) => String(c[0])).join("\n")
        expect(printed).toContain("PREFLIGHT-001")
        expect(printed).not.toContain("problems found")
    })

    it("prints every error and a summary count when multiple checks fail", () => {
        writeApp({})
        const exitSpy = vi.spyOn(process, "exit").mockImplementation((() => {
            throw new Exit()
        }) as never)
        const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})

        expect(() => runStaticPreflightOrExit(appDir)).toThrow(Exit)
        expect(exitSpy).toHaveBeenCalledWith(1)
        const printed = errorSpy.mock.calls.map((c) => String(c[0])).join("\n")
        expect(printed).toContain("PREFLIGHT-001")
        expect(printed).toContain("PREFLIGHT-004")
        expect(printed).toContain("2 problems found. Fix them and re-run.")
    })
})

describe("checkBuildMatchesConfig", () => {
    const CONFIG = {
        ...VALID_CONFIG,
        API_URL: "https://api.example.com",
        CLIENT_ENV_VARIABLES: ["API_URL"],
    }
    const SKIPPED = expect.stringContaining("Skipping the build/config check")

    function buildWith(config: Record<string, unknown>, args = {}) {
        mkdirSync(path.join(appDir, "build"), { recursive: true })
        writeBuildInfo(appDir, config, args)
    }

    beforeEach(() => {
        vi.spyOn(console, "warn").mockImplementation(() => {})
    })
    afterEach(() => {
        vi.restoreAllMocks()
    })

    it("returns null when config.json is unchanged since the build", () => {
        writeApp({ config: CONFIG })
        buildWith(CONFIG)
        expect(checkBuildMatchesConfig(appDir)).toBeNull()
        expect(console.warn).not.toHaveBeenCalledWith(SKIPPED)
    })

    it("ignores config keys that are not inlined into the build", () => {
        writeApp({ config: { ...CONFIG, NODE_SERVER_PORT: 4000 } })
        buildWith(CONFIG)
        expect(checkBuildMatchesConfig(appDir)).toBeNull()
    })

    it("PREFLIGHT-022 when PUBLIC_STATIC_ASSET_URL changed", () => {
        writeApp({ config: { ...CONFIG, PUBLIC_STATIC_ASSET_URL: "http://192.168.1.5:3000" } })
        buildWith(CONFIG)
        const err = checkBuildMatchesConfig(appDir)
        expect(err?.code).toBe(ERROR_CODES.PREFLIGHT_BUILD_STALE)
        expect(err?.details).toContain(
            'PUBLIC_STATIC_ASSET_URL: built with "http://localhost:3000", now "http://192.168.1.5:3000"'
        )
    })

    it("PREFLIGHT-022 when a CLIENT_ENV_VARIABLES value changed", () => {
        writeApp({ config: { ...CONFIG, API_URL: "https://staging.example.com" } })
        buildWith(CONFIG)
        expect(checkBuildMatchesConfig(appDir)?.details).toContain(
            'API_URL: built with "https://api.example.com", now "https://staging.example.com"'
        )
    })

    it("PREFLIGHT-022 when a variable is added to CLIENT_ENV_VARIABLES", () => {
        writeApp({ config: { ...CONFIG, CUSTOM_VAR: "x", CLIENT_ENV_VARIABLES: ["API_URL", "CUSTOM_VAR"] } })
        buildWith(CONFIG)
        expect(checkBuildMatchesConfig(appDir)?.details).toContain('CUSTOM_VAR: built with unset, now "x"')
    })

    it("compares against KEY=value CLI arguments, which win over config.json", () => {
        const args = { PUBLIC_STATIC_ASSET_URL: "http://cdn.example.com" }
        writeApp({ config: CONFIG })
        buildWith(CONFIG, args)
        expect(checkBuildMatchesConfig(appDir, args)).toBeNull()
        expect(checkBuildMatchesConfig(appDir)?.code).toBe(ERROR_CODES.PREFLIGHT_BUILD_STALE)
    })

    it("treats a CLI argument equal to the config.json object as unchanged", () => {
        const config = { ...CONFIG, OPTIONS: { enabled: true }, CLIENT_ENV_VARIABLES: ["OPTIONS"] }
        writeApp({ config })
        buildWith(config)
        expect(checkBuildMatchesConfig(appDir, { OPTIONS: '{"enabled":true}' })).toBeNull()
        expect(checkBuildMatchesConfig(appDir, { CLIENT_ENV_VARIABLES: '["OPTIONS"]' })).toBeNull()
    })

    it("warns and passes when the build has no build info file", () => {
        writeApp({ config: CONFIG })
        expect(checkBuildMatchesConfig(appDir)).toBeNull()
        expect(console.warn).toHaveBeenCalledWith(SKIPPED)
    })

    it.each([["{ not json"], ["null"], ["[]"]])(
        "warns and passes when the build info file is %s",
        (contents) => {
            writeApp({ config: CONFIG })
            mkdirSync(path.join(appDir, "build"), { recursive: true })
            writeFileSync(path.join(appDir, "build", ".catalyst-build.json"), contents)
            expect(checkBuildMatchesConfig(appDir)).toBeNull()
            expect(console.warn).toHaveBeenCalledWith(SKIPPED)
        }
    )

    it("warns and passes when CLIENT_ENV_VARIABLES cannot be parsed", () => {
        writeApp({ config: CONFIG })
        buildWith(CONFIG)
        expect(checkBuildMatchesConfig(appDir, { CLIENT_ENV_VARIABLES: "not-json" })).toBeNull()
        expect(console.warn).toHaveBeenCalledWith(SKIPPED)
    })
})

describe("runStaticPreflightOrExit", () => {
    const run = (dir?: string) => {
        const errors: string[] = []
        vi.spyOn(console, "error").mockImplementation((line) => void errors.push(String(line)))
        const exit = vi.spyOn(process, "exit").mockImplementation((() => {
            throw new Error("exited")
        }) as any)
        let exited = false
        try {
            runStaticPreflightOrExit(dir)
        } catch (error: any) {
            if (error.message !== "exited") throw error
            exited = true
        }
        const code = exit.mock.calls[0]?.[0]
        vi.restoreAllMocks()
        return { exited, code, output: errors.join("\n") }
    }

    it("returns quietly for a valid app", () => {
        writeApp({ config: VALID_CONFIG, pkg: VALID_PKG })
        expect(run(appDir)).toMatchObject({ exited: false, output: "" })
    })

    it("prints every problem with a count, then exits 1", () => {
        const result = run(appDir)
        expect(result).toMatchObject({ exited: true, code: 1 })
        expect(result.output).toContain("PREFLIGHT-001")
        expect(result.output).toMatch(/\d+ problems found/)
    })

    // Without an argument it checks appRoot(): cwd on Windows, where PWD is unset or stale.
    it("defaults to the app the command runs in", () => {
        writeApp({ config: VALID_CONFIG, pkg: VALID_PKG })
        vi.spyOn(process, "cwd").mockReturnValue(appDir)
        vi.stubEnv("PWD", appDir)
        try {
            expect(run()).toMatchObject({ exited: false })
        } finally {
            vi.unstubAllEnvs()
        }
    })
})

describe("renderRegistryError", () => {
    it("shows the registry's box under --verbose", () => {
        const [error] = runStaticPreflight(appDir)
        expect(renderRegistryError(error, "verbose")).toContain(error.code)
    })
})

// runSetupChecks(appDir) reads the app's source for setup that leaves a
// feature silently doing nothing. It returns warnings and never fails a build.
describe("runSetupChecks: WebMCP tools without WebMcpProvider (PREFLIGHT-023)", () => {
    function writeSource(file: string, code: string) {
        const full = path.join(appDir, file)
        mkdirSync(path.dirname(full), { recursive: true })
        writeFileSync(full, code)
    }
    const codes = () => runSetupChecks(appDir).map((w) => w.code)

    const TOOL_PAGE = `import { useTool } from "catalyst-core/webmcp"\nexport default function Page() { useTool({ name: "x" }); return null }\n`
    const SHELL = `import { WebMcpProvider } from "catalyst-core/webmcp"\nimport { installShim } from "catalyst-core/webmcp/shim"\nif (typeof document !== "undefined") installShim()\nexport default () => <WebMcpProvider routes={[]} />\n`
    const SHELL_WITHOUT_SHIM = `import { WebMcpProvider } from "catalyst-core/webmcp"\nexport default () => <WebMcpProvider routes={[]} />\n`

    it("is quiet for an app that does not use WebMCP", () => {
        writeSource("src/js/containers/Home/Home.js", `export default function Home() { return null }\n`)
        expect(codes()).toEqual([])
    })

    it("warns when useTool is used and nothing mounts the provider, naming the file", () => {
        writeSource("src/js/containers/Cart/Cart.js", TOOL_PAGE)
        const warnings = runSetupChecks(appDir)
        expect(warnings.map((w) => w.code)).toEqual([ERROR_CODES.PREFLIGHT_WEBMCP_PROVIDER_MISSING])
        expect(warnings[0].details).toContain(path.join("src", "js", "containers", "Cart", "Cart.js"))
        expect(warnings[0].suggestedAction).toContain("WebMcpProvider")
    })

    it("is quiet once any source file imports the provider, wherever it lives", () => {
        writeSource("src/js/containers/Cart/Cart.js", TOOL_PAGE)
        writeSource("src/js/layout/Shell.jsx", SHELL)
        expect(codes()).toEqual([])
    })

    it("PREFLIGHT-024 when the provider is mounted and nothing installs the shim", () => {
        writeSource("src/js/containers/Cart/Cart.js", TOOL_PAGE)
        writeSource("src/js/containers/App/index.js", SHELL_WITHOUT_SHIM)
        const warnings = runSetupChecks(appDir)
        expect(warnings.map((w) => w.code)).toEqual([ERROR_CODES.PREFLIGHT_WEBMCP_SHIM_MISSING])
        expect(warnings[0].suggestedAction).toContain("installShim")
    })

    it("accepts the shim installed in another file, such as client/index.js", () => {
        writeSource("src/js/containers/Cart/Cart.js", TOOL_PAGE)
        writeSource("src/js/containers/App/index.js", SHELL_WITHOUT_SHIM)
        writeSource(
            "client/index.js",
            `import { installShim } from "catalyst-core/webmcp/shim"\ninstallShim()\n`
        )
        expect(codes()).toEqual([])
    })

    it("says nothing about the shim for an app that mounts the provider and registers no tool", () => {
        writeSource("src/js/containers/App/index.js", SHELL_WITHOUT_SHIM)
        expect(codes()).toEqual([])
    })

    it("sees useTool behind an alias, a namespace import, a multi-line import and a .tsx file", () => {
        writeSource(
            "src/a.js",
            `import { useTool as useAgentTool } from "catalyst-core/webmcp"\nuseAgentTool({})\n`
        )
        expect(codes()).toEqual([ERROR_CODES.PREFLIGHT_WEBMCP_PROVIDER_MISSING])
        rmSync(path.join(appDir, "src"), { recursive: true })

        writeSource("src/b.js", `import * as webmcp from 'catalyst-core/webmcp'\nwebmcp.useTool({})\n`)
        expect(codes()).toEqual([ERROR_CODES.PREFLIGHT_WEBMCP_PROVIDER_MISSING])
        rmSync(path.join(appDir, "src"), { recursive: true })

        writeSource(
            "src/c.tsx",
            `import {\n    flattenRoutes,\n    useTool,\n} from "catalyst-core/webmcp"\nuseTool({})\n`
        )
        expect(codes()).toEqual([ERROR_CODES.PREFLIGHT_WEBMCP_PROVIDER_MISSING])
    })

    it("ignores a useTool that is not Catalyst's, and code that is commented out", () => {
        writeSource("src/own.js", `import { useTool } from "./hooks/useTool"\nuseTool()\n`)
        writeSource(
            "src/old.js",
            `// import { useTool } from "catalyst-core/webmcp"\n/* import { useTool } from "catalyst-core/webmcp" */\n`
        )
        expect(codes()).toEqual([])
    })

    it("does not count a provider that is only mentioned in a comment", () => {
        writeSource("src/js/containers/Cart/Cart.js", TOOL_PAGE)
        writeSource(
            "src/js/containers/App/index.js",
            `// TODO: import { WebMcpProvider } from "catalyst-core/webmcp"\nexport default () => null\n`
        )
        expect(codes()).toEqual([ERROR_CODES.PREFLIGHT_WEBMCP_PROVIDER_MISSING])
    })

    it("does not read node_modules or build output", () => {
        writeSource("src/node_modules/pkg/index.js", TOOL_PAGE)
        writeSource("src/build/chunk.js", TOOL_PAGE)
        expect(codes()).toEqual([])
    })

    it("ignores dotfiles and skips unreadable source files without throwing", () => {
        writeSource("src/.hidden.js", TOOL_PAGE)
        mkdirSync(path.join(appDir, "src"), { recursive: true })
        symlinkSync(path.join(appDir, "nonexistent.js"), path.join(appDir, "src", "broken.js"))
        expect(codes()).toEqual([])
    })

    it("reportSetupChecks prints a warning, not an error, and returns the count", () => {
        writeSource("src/js/containers/Cart/Cart.js", TOOL_PAGE)
        const write = vi.spyOn(process.stderr, "write").mockImplementation(() => true)
        try {
            expect(reportSetupChecks(appDir)).toBe(1)
            const printed = write.mock.calls.map((c) => String(c[0])).join("")
            expect(printed).toContain("warning")
            expect(printed).toContain("PREFLIGHT-023")
            expect(printed).not.toMatch(/\berror\b/)
        } finally {
            write.mockRestore()
        }
    })

    it("reportSetupChecks returns 0 instead of throwing if scanning fails", () => {
        expect(reportSetupChecks(null as unknown as string)).toBe(0)
    })
})
