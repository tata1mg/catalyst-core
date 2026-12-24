import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { PluginBridgeApi } from "../../src/PluginBridge.js"

let bridge: PluginBridgeApi
let win: any

beforeEach(async () => {
    vi.resetModules()
    win = {}
    vi.stubGlobal("window", win)
    bridge = (await import("../../src/PluginBridge.js")).default
})

afterEach(() => {
    vi.unstubAllGlobals()
})

const target = { pluginId: "io.test", command: "go" }

describe("hasCommand", () => {
    it("is false in a browser and during a server render", () => {
        expect(bridge.hasCommand(target)).toBe(false)
        vi.stubGlobal("window", undefined)
        expect(bridge.hasCommand(target)).toBe(false)
    })

    it("reads the manifest the iOS shell injects", () => {
        win.webkit = { messageHandlers: { PluginBridge: { postMessage: vi.fn() } } }
        expect(bridge.hasCommand(target)).toBe(false)
        win.CatalystPlugins = { "io.test": ["go"] }
        expect(bridge.hasCommand(target)).toBe(true)
        expect(bridge.hasCommand({ ...target, command: "stop" })).toBe(false)
        expect(bridge.hasCommand({ ...target, pluginId: "io.other" })).toBe(false)
    })

    it("asks the Android shell, and is false for one too old to answer", () => {
        win.PluginBridge = { emit: vi.fn() }
        expect(bridge.hasCommand(target)).toBe(false)
        win.PluginBridge.getPlugins = () => '{"io.test":["go"]}'
        expect(bridge.hasCommand(target)).toBe(true)
    })
})

it("hands the request id from emit back to the handlers", () => {
    const emit = vi.fn()
    win.PluginBridge = { emit }
    bridge.init()
    const handler = vi.fn()
    const remove = bridge.register({ pluginId: "io.test", eventName: "onDone", handler })

    const requestId = bridge.emit(target)
    expect(JSON.parse(emit.mock.calls[0][0]).requestId).toBe(requestId)

    win.PluginBridgeWeb.callback("io.test", "onDone", { ok: true }, requestId, "go")
    expect(handler).toHaveBeenCalledExactlyOnceWith(
        { ok: true },
        { pluginId: "io.test", eventName: "onDone", command: "go", requestId }
    )

    remove()
    win.PluginBridgeWeb.callback("io.test", "onDone", { ok: true }, requestId, "go")
    expect(handler).toHaveBeenCalledOnce()
})
