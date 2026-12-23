import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const tool = {
    name: "lookup",
    description: "Look up a fixture",
    execute: async ({ id }) => ({ id }),
}

describe("installShim", () => {
    beforeEach(() => vi.resetModules())
    afterEach(() => vi.unstubAllGlobals())

    async function installInBrowser({ search = "", localStorage, modelContext } = {}) {
        vi.stubGlobal("window", { location: { search }, localStorage })
        vi.stubGlobal("document", { modelContext })
        const { installShim } = await import("./shim.js")
        return installShim()
    }

    it("can install in a browser after an SSR call", async () => {
        const { installShim } = await import("./shim.js")
        expect(installShim()).toEqual({ api: null, isNative: false })

        const installed = await installInBrowser()
        expect(installed.api).toBe(document.modelContext)
        expect(installed.api.__isWebMcpShim).toBe(true)
        expect(installShim()).toBe(installed)
    })

    it("preserves native WebMCP when storage access throws", async () => {
        const modelContext = { registerTool: vi.fn() }
        const getItem = vi.fn(() => { throw new DOMException("Storage unavailable", "SecurityError") })
        const installed = await installInBrowser({ modelContext, localStorage: { getItem } })

        expect(getItem).toHaveBeenCalledWith("webmcp")
        expect(installed).toEqual({ api: modelContext, isNative: true })
        expect(document.modelContext).toBe(modelContext)
    })

    it.each([
        ["query", { search: "?webmcp=shim" }],
        ["storage", { localStorage: { getItem: (key) => key === "webmcp" ? "shim" : null } }],
    ])("allows an explicit %s override of native WebMCP", async (_, options) => {
        const modelContext = { registerTool: vi.fn() }
        const installed = await installInBrowser({ ...options, modelContext })

        expect(installed.isNative).toBe(false)
        expect(installed.api).toBe(document.modelContext)
        expect(installed.api.__isWebMcpShim).toBe(true)
        expect(modelContext.registerTool).not.toHaveBeenCalled()
    })

    it("reuses an existing shim without losing its tools", async () => {
        const { api } = await installInBrowser()
        api.registerTool(tool)
        vi.resetModules()
        const { installShim } = await import("./shim.js")

        expect(installShim()).toEqual({ api, isNative: false })
        await expect(api.executeTool("lookup", { id: "retained" })).resolves.toEqual({ id: "retained" })
    })

    it("validates registrations and stops dispatching a tool after its signal aborts", async () => {
        const { api } = await installInBrowser()
        const controller = new AbortController()

        expect(() => api.registerTool({ execute: tool.execute })).toThrow("spec.name is required")
        expect(() => api.registerTool({ name: tool.name })).toThrow("spec.execute must be a function")
        expect(api.getTools()).toEqual([])

        api.registerTool(tool, { signal: controller.signal })
        await expect(api.executeTool("lookup", { id: 42 })).resolves.toEqual({ id: 42 })
        controller.abort()
        expect(api.getTools()).toEqual([])
        await expect(api.executeTool("lookup")).rejects.toMatchObject({ code: "TOOL_NOT_FOUND" })
    })
})
