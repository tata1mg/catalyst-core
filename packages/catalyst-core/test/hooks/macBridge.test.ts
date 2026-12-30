// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const MAC = { model: "Mac", platform: "mac", screenWidth: 3024 }

beforeEach(() => {
    vi.resetModules()
    vi.spyOn(console, "log").mockImplementation(() => {})
    vi.spyOn(console, "warn").mockImplementation(() => {})
})

afterEach(() => {
    vi.restoreAllMocks()
    for (const name of ["WebBridge", "webkit", "CatalystShell"]) delete (window as any)[name]
})

it("two components that ask for the device at once both get it, from a shell without plugins", async () => {
    const postMessage = vi.fn(({ command }) => {
        if (command === "getDeviceInfo")
            setTimeout(() => window.WebBridge.callback("ON_DEVICE_INFO_SUCCESS", JSON.stringify(MAC)))
    })
    ;(window as any).webkit = { messageHandlers: { NativeBridge: { postMessage } } }
    ;(window as any).CatalystShell = { platform: "mac", commands: ["getDeviceInfo"] }
    await import("../../src/native/bridge/hooks")

    const answers = await Promise.all([window.WebBridge.getDeviceInfo(), window.WebBridge.getDeviceInfo()])
    expect(answers).toEqual([MAC, MAC])
    expect(await window.WebBridge.getDeviceInfo()).toEqual(MAC)
    expect(postMessage).toHaveBeenCalledTimes(2)
})

it("a hook reports what the Mac app does not have as unsupported, by name", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    ;(window as any).webkit = { messageHandlers: { NativeBridge: { postMessage: vi.fn() } } }
    ;(window as any).CatalystShell = { platform: "mac", commands: ["openInBrowser"] }
    const { useIntent } = await import("../../src/native/bridge/hooks")
    const { result } = renderHook(() => useIntent())
    act(() => result.current.openFile("https://acme.test/a.pdf"))
    expect(result.current.error).toMatchObject({
        code: "RUNTIME-NATIVE-014",
        message: "openFileWithIntent is not available in the mac app",
    })
    expect(result.current.loading).toBe(false)
})
