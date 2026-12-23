/**
 * Registry-level unit tests — no browser, no React.
 *
 * These pin the two behaviours the headless E2E can only observe indirectly:
 *   - reapUnmatched() actually removes route-scoped tools whose route is gone
 *     (in the browser, React unmount cleanup usually gets there first, so the
 *     E2E can't tell which mechanism fired).
 *   - a same-name collision across two owners is rejected, not silently
 *     clobbered.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import {
    registerTool,
    unregisterTool,
    updateToolSpec,
    reapUnmatched,
    invokeTool,
    inspect,
    newOwnerKey,
    __resetForTests,
    __getBackendTools,
} from "./registry.js"
import { installShim } from "./shim.js"

const spec = (name, execute = async () => `ran ${name}`) => ({
    name,
    description: `test ${name}`,
    inputSchema: { type: "object", properties: {} },
    execute,
})

describe("registry", () => {
    beforeEach(() => {
        __resetForTests()
    })

    it("reapUnmatched removes tools whose route is not in the keep-set", () => {
        const k = newOwnerKey()
        const res = registerTool(k, "/ghost/:id", spec("ghost_tool"))
        expect(res.ok).toBe(true)
        expect(inspect().tools.map((t) => t.name)).toContain("ghost_tool")

        const reaped = reapUnmatched(new Set(["/cart", "/products"]))
        expect(reaped).toEqual(["ghost_tool"])
        expect(inspect().tools.map((t) => t.name)).not.toContain("ghost_tool")
    })

    it("reapUnmatched keeps tools whose route IS still matched", () => {
        const k = newOwnerKey()
        registerTool(k, "/cart", spec("checkout"))
        const reaped = reapUnmatched(new Set(["/cart"]))
        expect(reaped).toEqual([])
        expect(inspect().tools.map((t) => t.name)).toContain("checkout")
        unregisterTool(k)
    })

    it("reapUnmatched never touches app-scoped tools (routePath '')", () => {
        const k = newOwnerKey()
        registerTool(k, "", spec("global_help"))
        reapUnmatched(new Set(["/literally-nothing"]))
        expect(inspect().tools.map((t) => t.name)).toContain("global_help")
        unregisterTool(k)
    })

    it("rejects a same-name tool from a different owner", () => {
        const a = newOwnerKey()
        const b = newOwnerKey()
        const first = registerTool(a, "/product/:id", spec("add_to_cart"))
        expect(first.ok).toBe(true)

        const second = registerTool(b, "/other/:id", spec("add_to_cart"))
        expect(second.ok).toBe(false)
        expect(second.error.code).toBe("WEBMCP_DUPLICATE_TOOL")

        // the original still works
        expect(inspect().tools.filter((t) => t.name === "add_to_cart")).toHaveLength(1)
        unregisterTool(a)
    })

    it("invokeTool runs the registered execute and surfaces arg-validation errors", async () => {
        const k = newOwnerKey()
        registerTool(k, "/product/:id", {
            name: "buy",
            description: "buy N",
            inputSchema: { type: "object", properties: { qty: { type: "number", minimum: 1 } } },
            execute: async ({ qty }) => `bought ${qty}`,
        })

        await expect(invokeTool("buy", { qty: 3 })).resolves.toBe("bought 3")
        await expect(invokeTool("buy", { qty: "lots" })).rejects.toMatchObject({
            code: "WEBMCP_INVALID_ARGS",
        })
        await expect(invokeTool("no_such_tool", {})).rejects.toMatchObject({
            code: "WEBMCP_TOOL_NOT_FOUND",
        })
        unregisterTool(k)
    })

    it("a reaped tool cannot be invoked afterwards", async () => {
        const k = newOwnerKey()
        registerTool(k, "/gone", spec("stale_tool"))
        reapUnmatched(new Set(["/elsewhere"]))
        await expect(invokeTool("stale_tool", {})).rejects.toMatchObject({
            code: "WEBMCP_TOOL_NOT_FOUND",
        })
    })

    it("updateToolSpec refreshes the AGENT-VISIBLE schema, and an in-flight call still survives", async () => {
        const k = newOwnerKey()
        let releaseCall
        const callStarted = new Promise((resolve) => {
            registerTool(k, "/product/:id", {
                name: "add_to_cart",
                description: "v1",
                inputSchema: { type: "object", properties: { qty: { type: "number", minimum: 1 } } },
                execute: async ({ qty }) => {
                    resolve()
                    await new Promise((r) => {
                        releaseCall = r
                    })
                    return `added ${qty}`
                },
            })
        })

        // Before the swap, the backend (what an agent actually sees) has the
        // v1 schema — no `size` property.
        const before = __getBackendTools().find((t) => t.name === "add_to_cart")
        expect(before.description).toBe("v1")
        expect(before.inputSchema.properties.size).toBeUndefined()

        const inFlight = invokeTool("add_to_cart", { qty: 2 })
        await callStarted

        // Simulate a deps-array change mid-call (e.g. product changed size options).
        updateToolSpec(k, {
            description: "v2",
            inputSchema: {
                type: "object",
                properties: { qty: { type: "number", minimum: 1 }, size: { type: "string" } },
            },
        })

        // Same registration (same owner, same entry) — NOT torn down. The
        // in-flight call, dispatched before the swap, still completes.
        releaseCall()
        await expect(inFlight).resolves.toBe("added 2")

        // The backend now serves the NEW schema — this is the part that
        // matters for an agent actually seeing the update.
        const after = __getBackendTools().find((t) => t.name === "add_to_cart")
        expect(after.description).toBe("v2")
        expect(after.inputSchema.properties.size).toBeDefined()

        // A call made AFTER the swap validates against the NEW schema.
        await expect(invokeTool("add_to_cart", { qty: "nope" })).rejects.toMatchObject({
            code: "WEBMCP_INVALID_ARGS",
        })

        // Still exactly one registration for this tool — the swap replaced,
        // it didn't duplicate.
        expect(inspect().tools.filter((t) => t.name === "add_to_cart")).toHaveLength(1)
        unregisterTool(k)
    })

    it("updateToolSpec is a no-op when nothing actually changed", () => {
        const k = newOwnerKey()
        const schema = { type: "object", properties: {} }
        registerTool(k, "/cart", {
            name: "checkout",
            description: "d",
            inputSchema: schema,
            execute: async () => "ok",
        })
        const idBefore = inspect().tools.find((t) => t.name === "checkout").receiptId

        updateToolSpec(k, { description: "d", inputSchema: schema })

        // Re-register never ran (nothing changed), so the receipt is untouched.
        const idAfter = inspect().tools.find((t) => t.name === "checkout").receiptId
        expect(idAfter).toBe(idBefore)
        unregisterTool(k)
    })
})

describe("registry in-memory fallback backend (no document.modelContext)", () => {
    beforeEach(() => {
        __resetForTests()
    })

    it("registers, lists and executes through the fallback, and reports not-native", async () => {
        const k = newOwnerKey()
        expect(registerTool(k, "", spec("fb_tool")).ok).toBe(true)
        expect(__getBackendTools()).toEqual([
            { name: "fb_tool", description: "test fb_tool", inputSchema: { type: "object", properties: {} } },
        ])
        expect(inspect().isNative).toBe(false)
        expect(await invokeTool("fb_tool")).toBe("ran fb_tool")
    })

    it("updateToolSpec treats a structurally equal schema as unchanged and a different one as a change", () => {
        const k = newOwnerKey()
        const schema = { type: "object", properties: { a: { type: "string" } } }
        registerTool(k, "", { ...spec("u"), inputSchema: schema })
        const before = inspect().tools[0].receiptId
        updateToolSpec(k, { inputSchema: JSON.parse(JSON.stringify(schema)) })
        expect(inspect().tools[0].receiptId).toBe(before)
        updateToolSpec(k, {
            inputSchema: { type: "object", properties: { a: { type: "string" }, b: { type: "number" } } },
        })
        expect(inspect().tools[0].receiptId).not.toBe(before)
    })

    it("rejects a second owner registering the same tool name", () => {
        registerTool(newOwnerKey(), "/a", spec("dup"))
        const res = registerTool(newOwnerKey(), "/b", spec("dup"))
        expect(res.ok).toBe(false)
        expect(res.error.code).toBe("WEBMCP_DUPLICATE_TOOL")
    })
})

describe("registry with native-style asynchronous registration", () => {
    let tools
    let rejects
    let api
    let warn
    const flush = () => new Promise((resolve) => setImmediate(resolve))

    beforeEach(() => {
        __resetForTests()
        tools = new Map()
        rejects = []
        api = {
            async registerTool(tool, { signal } = {}) {
                if (tools.has(tool.name)) {
                    const error = new DOMException("Duplicate tool name", "InvalidStateError")
                    rejects.push(error)
                    throw error
                }
                tools.set(tool.name, tool)
                signal?.addEventListener("abort", () => tools.delete(tool.name), { once: true })
            },
        }
        vi.stubGlobal("document", Object.assign(new EventTarget(), { modelContext: api }))
        warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    })

    afterEach(() => {
        __resetForTests()
        vi.unstubAllGlobals()
        vi.restoreAllMocks()
    })

    it("releases the browser name when the owner unregisters", async () => {
        const first = newOwnerKey()
        expect(registerTool(first, "", spec("native_tool")).ok).toBe(true)
        await flush()
        unregisterTool(first)
        expect(tools.size).toBe(0)

        expect(registerTool(newOwnerKey(), "", spec("native_tool")).ok).toBe(true)
        await flush()
        expect(tools.size).toBe(1)
        expect(rejects).toEqual([])
        expect(warn).not.toHaveBeenCalled()
    })

    it("handles immediate mount, cleanup, and remount cycles without a native rejection", async () => {
        for (let i = 0; i < 2; i++) {
            const owner = newOwnerKey()
            registerTool(owner, "", spec("native_tool"))
            unregisterTool(owner)
        }
        registerTool(newOwnerKey(), "", spec("native_tool"))
        await flush()
        expect(tools.size).toBe(1)
        expect(inspect().tools).toHaveLength(1)
        expect(rejects).toEqual([])
        expect(warn).not.toHaveBeenCalled()
    })

    it("logs a native duplicate once and removes only the refused entry", async () => {
        const original = spec("native_tool")
        await api.registerTool(original)
        const onUnregister = vi.fn()
        document.addEventListener("webmcp:unregister", onUnregister)

        const result = registerTool(newOwnerKey(), "", spec("native_tool"))
        expect(result.ok).toBe(true)
        await flush()

        expect(warn).toHaveBeenCalledExactlyOnceWith('[webmcp] tool "%s" was rejected by the browser:', "native_tool", rejects[0])
        expect(rejects[0]).toMatchObject({ name: "InvalidStateError", message: "Duplicate tool name" })
        expect(inspect().tools).toEqual([])
        expect(tools.get("native_tool")).toBe(original)
        expect(onUnregister).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
            detail: { name: "native_tool", id: result.receipt.id },
        }))
    })

    it("refreshes one native registration without aborting in-flight execution", async () => {
        const owner = newOwnerKey()
        let executionSignal
        let finish
        const gate = new Promise((resolve) => { finish = resolve })
        registerTool(owner, "", spec("native_tool", async (_, { signal }) => {
            executionSignal = signal
            await gate
            return !signal.aborted
        }))
        const inFlight = invokeTool("native_tool")

        updateToolSpec(owner, { description: "refreshed" })
        await flush()
        expect(rejects).toEqual([])
        expect(tools.size).toBe(1)
        expect(tools.get("native_tool").description).toBe("refreshed")
        expect(inspect().tools).toHaveLength(1)
        finish()
        await expect(inFlight).resolves.toBe(true)
        unregisterTool(owner)
        expect(executionSignal.aborted).toBe(true)
        expect(tools.size).toBe(0)
    })

    it("keeps a newer schema refresh when the older attempt rejects late", async () => {
        const owner = newOwnerKey()
        let rejectOld
        vi.spyOn(api, "registerTool").mockImplementationOnce(() => new Promise((_, reject) => { rejectOld = reject }))
        registerTool(owner, "", spec("native_tool"))
        updateToolSpec(owner, { description: "refreshed" })
        rejectOld(new DOMException("Duplicate tool name", "InvalidStateError"))
        await flush()

        expect(warn).toHaveBeenCalledTimes(1)
        expect(inspect().tools).toHaveLength(1)
        expect(tools.get("native_tool").description).toBe("refreshed")
    })

    it("keeps a remounted owner when its old registration rejects after cleanup", async () => {
        const owner = newOwnerKey()
        const nativeRegister = vi.spyOn(api, "registerTool").mockImplementationOnce((_tool, { signal }) =>
            new Promise((_, reject) => {
                signal.addEventListener("abort", () => reject(signal.reason), { once: true })
            })
        )
        registerTool(owner, "", spec("native_tool"))
        const oldSignal = nativeRegister.mock.calls[0][1].signal
        const replacement = registerTool(owner, "", spec("native_tool"))
        await flush()

        expect(oldSignal.aborted).toBe(true)
        expect(warn).toHaveBeenCalledExactlyOnceWith('[webmcp] tool "%s" was rejected by the browser:', "native_tool", oldSignal.reason)
        expect(inspect().tools.map(({ receiptId }) => receiptId)).toEqual([replacement.receipt.id])
        expect(tools.size).toBe(1)
        await expect(invokeTool("native_tool")).resolves.toBe("ran native_tool")
    })

    it("forgets a refused schema refresh", async () => {
        const owner = newOwnerKey()
        registerTool(owner, "", spec("native_tool"))
        vi.spyOn(api, "registerTool").mockRejectedValueOnce(new DOMException("Duplicate tool name", "InvalidStateError"))
        updateToolSpec(owner, { description: "refreshed" })
        await flush()
        expect(warn).toHaveBeenCalledTimes(1)
        expect(inspect().tools).toEqual([])
        expect(tools.size).toBe(0)
    })

    it("aborts both registration attempts and forgets the tool when a schema refresh throws synchronously", async () => {
        const owner = newOwnerKey()
        const nativeRegister = vi.spyOn(api, "registerTool")
        registerTool(owner, "", spec("native_tool"))
        const oldSignal = nativeRegister.mock.calls[0][1].signal
        const failure = new TypeError("Invalid schema")
        nativeRegister.mockImplementationOnce(() => { throw failure })

        updateToolSpec(owner, { description: "refreshed" })

        expect(oldSignal.aborted).toBe(true)
        expect(nativeRegister.mock.calls[1][1].signal.aborted).toBe(true)
        expect(warn).toHaveBeenCalledExactlyOnceWith('[webmcp] tool "%s" was rejected by the browser:', "native_tool", failure)
        expect(inspect().tools).toEqual([])
        expect(tools.size).toBe(0)
        await expect(invokeTool("native_tool")).rejects.toMatchObject({ code: "WEBMCP_TOOL_NOT_FOUND" })
    })

    it("rejects execution through a browser handle retained after its owner unmounts", async () => {
        const owner = newOwnerKey()
        const execute = vi.fn()
        registerTool(owner, "", spec("native_tool", execute))
        const staleTool = tools.get("native_tool")
        unregisterTool(owner)

        await expect(staleTool.execute()).rejects.toMatchObject({ code: "WEBMCP_ABORTED" })
        expect(execute).not.toHaveBeenCalled()
        expect(tools.has("native_tool")).toBe(false)
    })
})

it("aborts a shim registration without removing a replacement", () => {
    vi.stubGlobal("document", {})
    try {
        const { api } = installShim()
        const first = new AbortController()
        const second = new AbortController()
        api.registerTool(spec("shim_tool"), { signal: first.signal })
        const replacement = api.registerTool(spec("shim_tool"), { signal: second.signal })
        first.abort()
        expect(api.getTools().map(({ id }) => id)).toEqual([replacement.id])
        second.abort()
        expect(api.getTools()).toEqual([])
        expect(replacement.unregister()).toBe(false)
        expect(() => api.registerTool(spec("shim_tool"), { signal: second.signal })).toThrow()
    } finally {
        vi.unstubAllGlobals()
    }
})

describe("required-argument validation", () => {
    beforeEach(() => {
        __resetForTests()
    })

    it("rejects a call missing a required arg with INVALID_ARGS", async () => {
        registerTool(newOwnerKey(), "", {
            ...spec("needs_id"),
            inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
        })
        await expect(invokeTool("needs_id", {})).rejects.toMatchObject({ code: "WEBMCP_INVALID_ARGS" })
        await expect(invokeTool("needs_id", { id: null })).rejects.toThrow(/Missing required argument: id/)
        expect(await invokeTool("needs_id", { id: "x" })).toBe("ran needs_id")
    })
})
