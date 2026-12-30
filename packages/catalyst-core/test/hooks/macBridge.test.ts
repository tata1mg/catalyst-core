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

it("haptic feedback that worked says so, in the words of each shell, and a Mac without it is not supported", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    let answer: unknown
    const postMessage = vi.fn(() => setTimeout(() => window.WebBridge.callback("HAPTIC_FEEDBACK", answer)))
    ;(window as any).webkit = { messageHandlers: { NativeBridge: { postMessage } } }
    ;(window as any).CatalystShell = { platform: "mac", commands: ["requestHapticFeedback"] }
    const { useHapticFeedback } = await import("../../src/native/bridge/hooks")
    const { result, unmount } = renderHook(() => useHapticFeedback())
    const play = async (value: unknown) => {
        answer = value
        let played: unknown
        await act(async () => {
            played = await result.current.heavy()
        })
        return played
    }
    expect(await play("SUCCESS")).toBe("SUCCESS")
    expect(await play({ status: "success", type: "HEAVY" })).toBe("SUCCESS")
    expect(await play({ error: "No trackpad", code: "HAPTIC_NOT_SUPPORTED" })).toBe(false)
    unmount()
    ;(window as any).CatalystShell = { platform: "mac", commands: [] }
    expect(renderHook(() => useHapticFeedback()).result.current.isSupported).toBe(false)
})

it("the camera answers with a photo, a cancel or the reason it has none", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    ;(window as any).webkit = { messageHandlers: { NativeBridge: { postMessage: vi.fn() } } }
    ;(window as any).CatalystShell = { platform: "mac", commands: ["openCamera"] }
    const { useCamera } = await import("../../src/native/bridge/hooks")
    const { result } = renderHook(() => useCamera())
    expect(result.current.isNative).toBe(true)
    const answer = (event: string, data: unknown) => act(() => window.WebBridge.callback(event, data))

    answer("ON_CAMERA_CAPTURE", { fileSrc: "data:image/jpeg;base64,AA==", fileName: "p.jpg", size: 1 })
    expect(result.current.data).toMatchObject({ fileName: "p.jpg", size: 1 })
    answer("ON_CAMERA_CAPTURE", { message: "Cancelled" })
    expect(result.current.error).toMatchObject({ code: "RUNTIME-NATIVE-009" })
    expect(result.current.data).toMatchObject({ fileName: "p.jpg" })
    answer("ON_CAMERA_ERROR", { error: "Camera permission denied", code: "CAMERA_ERROR" })
    expect(result.current.error).toMatchObject({ message: "Camera permission denied" })
    answer("ON_CAMERA_ERROR", { error: "The camera did not take a photo", code: "CAMERA_ERROR" })
    expect(result.current.error).toMatchObject({ message: "The camera did not take a photo" })
})

it("push reports its token, or in words why there is none", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    const postMessage = vi.fn()
    ;(window as any).webkit = { messageHandlers: { NativeBridge: { postMessage } } }
    ;(window as any).CatalystShell = {
        platform: "mac",
        commands: ["registerForPushNotifications", "subscribeToTopic", "checkNotificationPermissionStatus"],
    }
    const { useNotification } = await import("../../src/native/bridge/hooks")
    const { result } = renderHook(() => useNotification())
    const answer = (event: string, data: unknown) => act(() => window.WebBridge.callback(event, data))

    act(() => result.current.registerForPush())
    expect(postMessage).toHaveBeenCalledWith(
        expect.objectContaining({ command: "registerForPushNotifications" })
    )
    answer("PUSH_NOTIFICATION_TOKEN", { success: false, error: "Push is not set up in this app" })
    expect(result.current.error).toMatchObject({ message: "Push is not set up in this app" })
    expect(result.current.pushToken).toBeNull()

    const token = { token: "ab12", success: true, provider: "apns", environment: "production" }
    answer("PUSH_NOTIFICATION_TOKEN", token)
    expect(result.current.pushToken).toBe("ab12")
    expect(result.current.data).toEqual(token)

    answer("TOPIC_SUBSCRIPTION_RESULT", { success: false, topic: "news", error: "Topics need Firebase" })
    expect(result.current.error).toMatchObject({ message: "Topics need Firebase" })
})
