// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, renderHook, act } from "@testing-library/react"

// The hooks attach the web half of the native bridge themselves, so an app
// does not have to call WebBridge.init(). Each test loads the modules fresh,
// the way a page load would, with `window` set up first.

const HOOKS = "../../src/native/bridge/hooks"
const WEB_BRIDGE = "../../src/native/bridge/WebBridge"

const alreadyInitializedWarnings = (warn: ReturnType<typeof vi.spyOn>) =>
    warn.mock.calls.filter((args) => String(args[0]).includes("already initialized"))

let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
    vi.resetModules()
    delete (window as any).WebBridge
    delete (window as any).NativeBridge
    vi.spyOn(console, "log").mockImplementation(() => {})
    warn = vi.spyOn(console, "warn").mockImplementation(() => {})
})

afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    delete (window as any).WebBridge
    delete (window as any).NativeBridge
})

describe("bridge attached by the hooks", () => {
    it("is attached to window when catalyst-core/hooks is loaded in a browser", async () => {
        expect(window.WebBridge).toBeUndefined()

        await import(HOOKS)

        expect(window.WebBridge).toBeDefined()
        expect(window.WebBridge.initialized).toBe(true)
        expect(typeof window.WebBridge.callback).toBe("function")
    })

    it("logs nothing about the WebBridge when the hooks load in a plain browser", async () => {
        const log = vi.spyOn(console, "log").mockImplementation(() => {})

        await import(HOOKS)

        expect(window.WebBridge).toBeDefined()
        const bridgeLogs = log.mock.calls.filter((args) => String(args[0]).includes("WebBridge"))
        expect(bridgeLogs).toEqual([])
        expect(warn).not.toHaveBeenCalled()
    })

    it("logs the initialization when the hooks load inside the native shell", async () => {
        const log = vi.spyOn(console, "log").mockImplementation(() => {})
        ;(window as any).NativeBridge = {}

        await import(HOOKS)

        expect(log).toHaveBeenCalledWith("🌉 WebBridge initialized")
    })

    it("logs the initialization when the app calls init() after the hooks attached the bridge", async () => {
        await import(HOOKS)
        const log = vi.spyOn(console, "log").mockImplementation(() => {})
        const { default: WebBridge } = await import(WEB_BRIDGE)

        WebBridge.init()

        expect(log).toHaveBeenCalledWith("🌉 WebBridge initialized")
    })

    it("leaves an existing bridge alone", async () => {
        const { default: WebBridge } = await import(WEB_BRIDGE)
        const { bridge } = WebBridge.init() as any

        await import(HOOKS)

        expect(window.WebBridge).toBe(bridge)
        expect(WebBridge.ensureAttached()).toBe(bridge)
    })

    it("is attached again by a hook if it was removed after the module loaded", async () => {
        const { useHapticFeedback } = await import(HOOKS)
        delete (window as any).WebBridge

        renderHook(() => useHapticFeedback())

        expect(window.WebBridge).toBeDefined()
    })
})

describe("WebBridge.init() stays compatible", () => {
    it("returns { bridge, platform, getDeviceInfo } on a first call with no bridge attached", async () => {
        const { default: WebBridge } = await import(WEB_BRIDGE)

        const result = WebBridge.init() as any

        expect(result.bridge).toBe(window.WebBridge)
        expect(result.platform).toBe("web")
        expect(result.getDeviceInfo).toBe(window.WebBridge.getDeviceInfo)
        expect(alreadyInitializedWarnings(warn)).toHaveLength(0)
    })

    it("returns the same shape, with no warning, when the hooks attached the bridge first", async () => {
        await import(HOOKS)
        const attached = window.WebBridge
        const { default: WebBridge } = await import(WEB_BRIDGE)

        const result = WebBridge.init() as any

        expect(result.bridge).toBe(attached)
        expect(window.WebBridge).toBe(attached)
        expect(result.platform).toBe("web")
        expect(result.getDeviceInfo).toBe(attached.getDeviceInfo)
        expect(alreadyInitializedWarnings(warn)).toHaveLength(0)
    })

    it("warns and returns window.WebBridge on a second explicit call", async () => {
        await import(HOOKS)
        const { default: WebBridge } = await import(WEB_BRIDGE)
        WebBridge.init()

        const second = WebBridge.init()

        expect(second).toBe(window.WebBridge)
        expect(alreadyInitializedWarnings(warn)).toHaveLength(1)
    })

    it("warns on a second explicit call when the app attached the bridge itself", async () => {
        const { default: WebBridge } = await import(WEB_BRIDGE)
        WebBridge.init()

        const second = WebBridge.init()

        expect(second).toBe(window.WebBridge)
        expect(alreadyInitializedWarnings(warn)).toHaveLength(1)
    })
})

describe("hooks with no WebBridge.init() call", () => {
    it("reach the device inside the native shell", async () => {
        // The Android shell injects window.NativeBridge before any script runs.
        const requestHapticFeedback = vi.fn()
        ;(window as any).NativeBridge = { requestHapticFeedback }

        const { useHapticFeedback } = await import(HOOKS)
        const { result } = renderHook(() => useHapticFeedback())

        expect(result.current.isNative).toBe(true)
        expect(result.current.isWeb).toBe(false)

        await act(async () => {
            const pending = result.current.light()
            await vi.waitFor(() => expect(requestHapticFeedback).toHaveBeenCalledWith("light"))
            // The native side answers through the bridge the hooks attached.
            window.WebBridge.callback("HAPTIC_FEEDBACK", "SUCCESS")
            await pending
        })

        expect(requestHapticFeedback).toHaveBeenCalledTimes(1)
    })

    it("do not throw in a plain browser", async () => {
        const hooks = await import(HOOKS)

        expect(() => renderHook(() => hooks.useNotification())).not.toThrow()
        expect(() => renderHook(() => hooks.useIntent())).not.toThrow()
        expect(() => renderHook(() => hooks.useGoogleSignIn())).not.toThrow()
        const { result } = renderHook(() => hooks.useHapticFeedback())
        expect(result.current.isNative).toBe(false)
        // Outside the shell these reject, where they used to throw synchronously.
        await expect(hooks.requestHapticFeedback()).rejects.toThrow("Native bridge not available")
        await expect(hooks.requestNotificationPermission()).rejects.toThrow("Native bridge not available")
        await expect(hooks.requestCameraPermission()).rejects.toThrow()
    })
})
