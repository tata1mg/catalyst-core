// @vitest-environment jsdom
import Module from "node:module"
import { createElement } from "react"
import { render } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

// Sentry is for the app to install, so here a stand-in answers for it.
const sentry = {
    init: vi.fn(),
    captureException: vi.fn(),
    captureMessage: vi.fn(),
    addBreadcrumb: vi.fn(),
}
const warn = vi.fn()
const { _load: loadModule } = Module as any
const installed = (answer: () => unknown) =>
    vi
        .spyOn(Module as any, "_load")
        .mockImplementation((name: string, ...rest: unknown[]) =>
            name.startsWith("@sentry/") ? answer() : loadModule(name, ...rest)
        )

beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    vi.spyOn(console, "warn").mockImplementation(warn)
    vi.spyOn(console, "error").mockImplementation(() => {})
    installed(() => sentry)
})

afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
})

const load = async (config?: unknown) => {
    if (config !== undefined) vi.stubEnv("SENTRY_CONFIG", JSON.stringify(config))
    return (await import("../../src/sentry")).default
}
const CONFIG = {
    dsn: "https://key@sentry.test/1",
    clientOptions: { env: "web" },
    serverOptions: { env: "node" },
}

it("starts Sentry once, with the options of the browser", async () => {
    const { init } = await load(CONFIG)
    init()
    init()
    expect(sentry.init).toHaveBeenCalledTimes(1)
    expect(sentry.init).toHaveBeenCalledWith({ dsn: CONFIG.dsn, tracesSampleRate: 1, env: "web" })
    expect(warn).toHaveBeenCalledWith("Sentry has already been initialized")
})

it("starts it with the options of the server where there is no window", async () => {
    vi.stubGlobal("window", undefined)
    const { init } = await load({ ...CONFIG, tracesSampleRate: 0.2 })
    init()
    expect(sentry.init).toHaveBeenCalledWith({ dsn: CONFIG.dsn, tracesSampleRate: 0.2, env: "node" })
})

it("reports what an app hands it, and what the boundary caught", async () => {
    const { captureException, captureMessage, addBreadcrumb } = await load()
    const { ErrorBoundary } = await import("../../src/sentry")
    const error = new Error("broken page")
    captureException(error)
    captureMessage("hello")
    addBreadcrumb({ message: "step" })
    expect(sentry.captureException).toHaveBeenCalledWith(error, {})
    expect(sentry.captureMessage).toHaveBeenCalledWith("hello", "info")
    expect(sentry.addBreadcrumb).toHaveBeenCalledWith({ message: "step" })

    const Broken = (): null => {
        throw error
    }
    const { container } = render(createElement(ErrorBoundary, null, createElement(Broken)))
    expect(container.textContent).toBe("Something went wrong.")
    expect(sentry.captureException).toHaveBeenLastCalledWith(error, {
        componentStack: expect.stringContaining("Broken"),
    })
    expect(render(createElement(ErrorBoundary, null, "fine")).container.textContent).toBe("fine")
})

it.each([
    ["no configuration", undefined, "Sentry configuration not found, skipping initialization"],
    ["an empty configuration", null, "Sentry DSN not found in configuration, skipping initialization"],
    ["no DSN", {}, "Sentry DSN not found in configuration, skipping initialization"],
])("does not start with %s", async (_, config, words) => {
    const { init } = await load(config)
    init()
    expect(sentry.init).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledWith(words)
})

it.each([
    ["the browser", {}],
    ["the server", { window: undefined }],
])("says so when Sentry is configured but cannot be loaded, in %s", async (_, globals) => {
    for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value)
    installed(() => {
        throw new Error("Cannot find module")
    })
    const { init, captureException } = await load(CONFIG)
    init()
    expect(warn).toHaveBeenCalledWith("Sentry is configured but could not be loaded, skipping initialization")
    expect(() => captureException(new Error("mine"))).not.toThrow()
})

it("survives a configuration that is not JSON, and Sentry refusing to start", async () => {
    vi.stubEnv("SENTRY_CONFIG", "{")
    ;(await load()).init()
    expect(warn).toHaveBeenCalledWith("Invalid sentry configuration", expect.any(Error))

    vi.resetModules()
    sentry.init.mockImplementationOnce(() => {
        throw new Error("bad DSN")
    })
    ;(await load(CONFIG)).init()
    expect(console.error).toHaveBeenCalledWith("Failed to initialize Sentry:", "bad DSN")
})
