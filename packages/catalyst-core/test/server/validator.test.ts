import { Component } from "react"
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest"
import {
    validateConfigFile,
    validatePackageJson,
    validateModuleAlias,
    validatePreInitServer,
    validateMiddleware,
    validateConfigureStore,
    validateGetRoutes,
    validateCustomDocument,
    handleError,
    safeCall,
    safeCallNamed,
    ignoredDefaultHooks,
} from "../../src/server/utils/validator.js"
import { ERROR_CODES } from "../../src/errors/registry.js"
import { createError } from "../../src/errors/index.js"

// Contract for the pure validate* functions: return `null` when valid, a
// CatalystError (never thrown, never logged) when not. scripts/preflight.js
// and the in-server call sites both depend on this exact shape.

const VALID_CONFIG = {
    NODE_SERVER_HOSTNAME: "localhost",
    NODE_SERVER_PORT: 3000,
    BUILD_OUTPUT_PATH: "build",
    PUBLIC_STATIC_ASSET_PATH: "/assets/",
    PUBLIC_STATIC_ASSET_URL: "http://localhost:3000",
    CLIENT_ENV_VARIABLES: [],
}

const VALID_ALIASES = {
    "@api": "api.js",
    "@containers": "src/js/containers",
    "@server": "server",
    "@config": "config",
    "@css": "src/static/css",
    "@routes": "src/js/routes/",
}

describe("validateConfigFile", () => {
    it("returns null for a complete config", () => {
        expect(validateConfigFile(VALID_CONFIG)).toBeNull()
    })
    it("PREFLIGHT-001 when falsy", () => {
        expect(validateConfigFile(null)?.code).toBe(ERROR_CODES.PREFLIGHT_CONFIG_MISSING)
    })
    it("PREFLIGHT-002 when not an object", () => {
        expect(validateConfigFile("nope" as unknown as object)?.code).toBe(
            ERROR_CODES.PREFLIGHT_CONFIG_NOT_OBJECT
        )
    })
    it("PREFLIGHT-003 when a required key is missing, naming the key", () => {
        const { NODE_SERVER_PORT: _omit, ...rest } = VALID_CONFIG
        const err = validateConfigFile(rest)
        expect(err?.code).toBe(ERROR_CODES.PREFLIGHT_CONFIG_KEY_MISSING)
        expect(err?.details).toContain("NODE_SERVER_PORT")
    })
})

describe("validatePackageJson", () => {
    it("returns null for an object", () => {
        expect(validatePackageJson({ name: "x" })).toBeNull()
    })
    it("PREFLIGHT-004 when falsy", () => {
        expect(validatePackageJson(null)?.code).toBe(ERROR_CODES.PREFLIGHT_PACKAGE_JSON_MISSING)
    })
    it("PREFLIGHT-005 when not an object", () => {
        expect(validatePackageJson("x" as unknown as object)?.code).toBe(
            ERROR_CODES.PREFLIGHT_PACKAGE_JSON_INVALID
        )
    })
})

describe("validateModuleAlias", () => {
    it("returns null for the full required set", () => {
        expect(validateModuleAlias(VALID_ALIASES)).toBeNull()
    })
    it("PREFLIGHT-006 when falsy", () => {
        expect(validateModuleAlias(null)?.code).toBe(ERROR_CODES.PREFLIGHT_MODULE_ALIAS_MISSING)
    })
    it("PREFLIGHT-007 when not an object", () => {
        expect(validateModuleAlias("x" as unknown as object)?.code).toBe(
            ERROR_CODES.PREFLIGHT_MODULE_ALIAS_NOT_OBJECT
        )
    })
    it("PREFLIGHT-008 when a key shadows a catalyst alias (checks the INPUT keys)", () => {
        const err = validateModuleAlias({ ...VALID_ALIASES, "@catalyst/thing": "x" })
        expect(err?.code).toBe(ERROR_CODES.PREFLIGHT_MODULE_ALIAS_RESTRICTED)
    })
    it("PREFLIGHT-008 matches the @catalyst namespace case-insensitively", () => {
        const err = validateModuleAlias({ ...VALID_ALIASES, "@Catalyst/core": "x" })
        expect(err?.code).toBe(ERROR_CODES.PREFLIGHT_MODULE_ALIAS_RESTRICTED)
    })
    it("PREFLIGHT-008 also rejects a bare '@catalyst' key (no separator)", () => {
        const err = validateModuleAlias({ ...VALID_ALIASES, "@catalyst": "x" })
        expect(err?.code).toBe(ERROR_CODES.PREFLIGHT_MODULE_ALIAS_RESTRICTED)
    })
    it("PREFLIGHT-008 rejects the '@catalyst-' hyphen form too (e.g. @catalyst-custom)", () => {
        const err = validateModuleAlias({ ...VALID_ALIASES, "@catalyst-custom": "x" })
        expect(err?.code).toBe(ERROR_CODES.PREFLIGHT_MODULE_ALIAS_RESTRICTED)
    })
    it("does NOT reject an unrelated alias that merely contains 'catalyst'", () => {
        expect(validateModuleAlias({ ...VALID_ALIASES, "@my-catalyst-helpers": "x" })).toBeNull()
        expect(validateModuleAlias({ ...VALID_ALIASES, "@catalystic": "x" })).toBeNull()
    })
    it("PREFLIGHT-009 when a required alias is missing, naming it", () => {
        const { "@containers": _omit, ...rest } = VALID_ALIASES
        const err = validateModuleAlias(rest)
        expect(err?.code).toBe(ERROR_CODES.PREFLIGHT_MODULE_ALIAS_KEY_MISSING)
        expect(err?.details).toContain("@containers")
    })
})

describe.each([
    ["validatePreInitServer", validatePreInitServer, ERROR_CODES.PREFLIGHT_PRE_SERVER_INIT_MISSING, ERROR_CODES.PREFLIGHT_PRE_SERVER_INIT_NOT_FUNCTION],
    ["validateMiddleware", validateMiddleware, ERROR_CODES.PREFLIGHT_MIDDLEWARE_MISSING, ERROR_CODES.PREFLIGHT_MIDDLEWARE_NOT_FUNCTION],
    ["validateConfigureStore", validateConfigureStore, ERROR_CODES.PREFLIGHT_CONFIGURE_STORE_MISSING, ERROR_CODES.PREFLIGHT_CONFIGURE_STORE_NOT_FUNCTION],
    ["validateGetRoutes", validateGetRoutes, ERROR_CODES.PREFLIGHT_GET_ROUTES_MISSING, ERROR_CODES.PREFLIGHT_GET_ROUTES_NOT_FUNCTION],
    ["validateCustomDocument", validateCustomDocument, ERROR_CODES.PREFLIGHT_CUSTOM_DOCUMENT_MISSING, ERROR_CODES.PREFLIGHT_CUSTOM_DOCUMENT_NOT_FUNCTION],
] as const)("%s (function validator)", (_name, fn, missingCode, notFnCode) => {
    it("returns null for a function", () => {
        expect(fn(() => {})).toBeNull()
    })
    it(`${missingCode} when missing`, () => {
        expect(fn(undefined)?.code).toBe(missingCode)
    })
    it(`${notFnCode} when not a function`, () => {
        expect(fn(123 as unknown as () => void)?.code).toBe(notFnCode)
    })
})

describe("validateCustomDocument with a class", () => {
    it("PREFLIGHT-021 for a React class component", () => {
        class Document extends Component {
            render() {
                return null
            }
        }
        expect(validateCustomDocument(Document)?.code).toBe(
            ERROR_CODES.PREFLIGHT_CUSTOM_DOCUMENT_NOT_FUNCTION
        )
    })
    it("PREFLIGHT-021 for a plain class", () => {
        class Document {}
        expect(validateCustomDocument(Document)?.code).toBe(
            ERROR_CODES.PREFLIGHT_CUSTOM_DOCUMENT_NOT_FUNCTION
        )
    })
    it("returns null for a function component", () => {
        function Document() {
            return null
        }
        expect(validateCustomDocument(Document)).toBeNull()
    })
})

// safeCall / safeCallNamed: the async hook-runners exported alongside the
// validators. They DO catch + log (via console.error) rather than return
// the error -- a different contract from the pure validate* functions
// above. Ported from #454's SSR-handler coverage.
describe("safeCall", () => {
    beforeEach(() => {
        vi.spyOn(console, "error").mockImplementation(() => {})
    })
    afterEach(() => {
        vi.restoreAllMocks()
    })

    it("returns the resolved value of a well-behaved fn", async () => {
        await expect(safeCall(async () => "ok", 1, 2)).resolves.toBe("ok")
    })
    it("swallows a throwing fn and logs a structured error", async () => {
        await expect(
            safeCall(() => {
                throw new Error("hook boom")
            })
        ).resolves.toBeUndefined()
        expect(console.error).toHaveBeenCalled()
    })
    it("swallows a rejected promise", async () => {
        await expect(safeCall(async () => Promise.reject(new Error("async boom")))).resolves.toBeUndefined()
        expect(console.error).toHaveBeenCalled()
    })
    it("is a no-op for a non-function", async () => {
        await expect(safeCall(undefined as never)).resolves.toBeUndefined()
        expect(console.error).not.toHaveBeenCalled()
    })
})

describe("safeCallNamed", () => {
    beforeEach(() => {
        vi.spyOn(console, "error").mockImplementation(() => {})
    })
    afterEach(() => {
        vi.restoreAllMocks()
    })

    it("returns the resolved value", async () => {
        await expect(safeCallNamed("onRouteMatch", async () => 7)).resolves.toBe(7)
    })
    it("names the hook in the logged error when it throws", async () => {
        await safeCallNamed("preServerInit", () => {
            throw new Error("x")
        })
        const logged = (console.error as unknown as { mock: { calls: unknown[][] } }).mock.calls.flat().join("\n")
        expect(logged).toContain("preServerInit")
    })
    it("is a no-op for a non-function", async () => {
        await expect(safeCallNamed("x", null as never)).resolves.toBeUndefined()
    })
})

// handleError is the shared "log it in whatever output mode" helper the
// in-server call sites use with a validate* result. The validators
// themselves no longer call it (they return the error) -- exercise it
// directly. Ported + adapted from #454.
describe("handleError output mode", () => {
    afterEach(() => {
        vi.restoreAllMocks()
        vi.resetModules()
    })

    it("uses the registry box under CATALYST_OUTPUT_MODE=verbose, even with the CLI renderer installed", async () => {
        const saved = process.env.CATALYST_OUTPUT_MODE
        process.env.CATALYST_OUTPUT_MODE = "verbose"
        vi.resetModules()
        vi.spyOn(console, "log").mockImplementation(() => {})
        ;(globalThis as any).__catalystRenderRegistryError = () => "cli renderer"
        try {
            // outputMode is resolved at module load -> "verbose".
            const mod = await import("../../src/server/utils/validator.js")
            mod.handleError(createError(ERROR_CODES.PREFLIGHT_GET_ROUTES_MISSING))
            const logged = (console.log as unknown as { mock: { calls: unknown[][] } }).mock.calls.flat().join("\n")
            expect(logged).toContain(`Code: ${ERROR_CODES.PREFLIGHT_GET_ROUTES_MISSING}`)
            expect(logged).not.toContain("cli renderer")
        } finally {
            delete (globalThis as any).__catalystRenderRegistryError
            if (saved === undefined) delete process.env.CATALYST_OUTPUT_MODE
            else process.env.CATALYST_OUTPUT_MODE = saved
        }
    })

    it("uses the CLI's renderer by default when the server installed one", () => {
        const logSpy = vi.spyOn(console, "log").mockImplementation(() => {})
        ;(globalThis as any).__catalystRenderRegistryError = (e: any, scope: string) => `cli ${e.code} ${scope}`
        try {
            handleError(createError(ERROR_CODES.PREFLIGHT_GET_ROUTES_MISSING))
            expect(logSpy.mock.calls.flat().join("\n")).toBe(`cli ${ERROR_CODES.PREFLIGHT_GET_ROUTES_MISSING} server`)
        } finally {
            delete (globalThis as any).__catalystRenderRegistryError
        }
    })

    it("falls back to the registry format by default without a renderer (SSR bundle, tests)", () => {
        const logSpy = vi.spyOn(console, "log").mockImplementation(() => {})
        handleError(createError(ERROR_CODES.PREFLIGHT_GET_ROUTES_MISSING))
        expect(logSpy.mock.calls.flat().join("\n")).toContain(`[${ERROR_CODES.PREFLIGHT_GET_ROUTES_MISSING}]`)
    })
})

describe("ignoredDefaultHooks", () => {
    const hook = () => {}

    it("names the hooks on a plain-object default export that have no named export", () => {
        const mod = { default: { onRouteMatch: hook, onFetcherError: hook, preServerInit: hook } }
        expect(ignoredDefaultHooks(mod)).toEqual(["preServerInit", "onRouteMatch", "onFetcherError"])
    })

    it("skips hooks that are also exported by name", () => {
        const mod = { default: { onRouteMatch: hook, onServerError: hook }, onRouteMatch: hook }
        expect(ignoredDefaultHooks(mod)).toEqual(["onServerError"])
    })

    it("ignores keys that are not Catalyst hooks", () => {
        expect(ignoredDefaultHooks({ default: { helper: hook, config: {} } })).toEqual([])
    })

    it("returns [] for a function default export", () => {
        const fn = Object.assign(() => {}, { onRouteMatch: hook })
        expect(ignoredDefaultHooks({ default: fn })).toEqual([])
    })

    it("returns [] when there is no default export or no module", () => {
        expect(ignoredDefaultHooks({ onRouteMatch: hook })).toEqual([])
        expect(ignoredDefaultHooks(undefined)).toEqual([])
    })

    it("returns [] for a default export that is not a plain object", () => {
        class Hooks {
            onRouteMatch() {}
        }
        expect(ignoredDefaultHooks({ default: new Hooks() })).toEqual([])
        expect(ignoredDefaultHooks({ default: ["onRouteMatch"] })).toEqual([])
    })
})
