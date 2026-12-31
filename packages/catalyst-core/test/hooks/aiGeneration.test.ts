import { describe, expect, it, vi } from "vitest"
import { createGenerationApi } from "../../src/native/bridge/hooks/aiGeneration"

describe("aiGeneration wrappers", () => {
    it("forwards requestImage and requestSpeech to catalyst-ai", async () => {
        const pkg = { requestImage: vi.fn().mockResolvedValue({ images: [1] }), requestSpeech: vi.fn().mockResolvedValue({ audio: 2 }) }
        const api = createGenerationApi(() => pkg)
        expect(await api.requestImage({ prompt: "a" })).toEqual({ images: [1] })
        expect(await api.requestSpeech({ text: "b" })).toEqual({ audio: 2 })
        expect(pkg.requestImage).toHaveBeenCalledWith({ prompt: "a" })
        expect(pkg.requestSpeech).toHaveBeenCalledWith({ text: "b" })
    })

    it("forwards the hooks with their options", () => {
        const pkg = { useImageGen: vi.fn().mockReturnValue("img"), useSpeech: vi.fn().mockReturnValue("sp") }
        const api = createGenerationApi(() => pkg)
        expect(api.useImageGen({ provider: "gemini" })).toBe("img")
        expect(api.useSpeech({ voice: "x" })).toBe("sp")
        expect(pkg.useImageGen).toHaveBeenCalledWith({ provider: "gemini" })
    })

    it("forwards useLiveTranscribe, and reports a clear error when catalyst-ai lacks it", () => {
        const pkg = { useLiveTranscribe: vi.fn().mockReturnValue("live") }
        expect(createGenerationApi(() => pkg).useLiveTranscribe({ model: "m" })).toBe("live")
        expect(pkg.useLiveTranscribe).toHaveBeenCalledWith({ model: "m" })
        const idle = createGenerationApi(() => null).useLiveTranscribe()
        expect(idle.listening).toBe(false)
        expect(idle.error).toMatch(/useLiveTranscribe requires catalyst-ai.*npm install catalyst-ai/)
    })

    it("never lets a catalyst-ai without device engines send the microphone to the cloud", async () => {
        const pkg = { useLiveTranscribe: vi.fn().mockReturnValue("live") }
        const api = createGenerationApi(() => pkg)
        const live = api.useLiveTranscribe({ provider: "device" })
        expect(pkg.useLiveTranscribe).not.toHaveBeenCalled()
        expect(live.error).toMatch(/provider: "device".*Update catalyst-ai/)
        await live.start()
        expect(live.listening).toBe(false)
        expect(api.useLiveTranscribe({ provider: "gemini" })).toBe("live")
    })

    it("forwards the device speech engine, and says so when catalyst-ai is missing", async () => {
        const pkg = { registerDeviceSpeechEngine: vi.fn(), deviceSpeechSupport: vi.fn().mockResolvedValue({ available: true }), prepareDeviceSpeech: vi.fn().mockResolvedValue(true) }
        const api = createGenerationApi(() => pkg)
        const loader = async () => ({})
        api.registerDeviceSpeechEngine(loader)
        expect(pkg.registerDeviceSpeechEngine).toHaveBeenCalledWith(loader)
        expect(await api.deviceSpeechSupport()).toEqual({ available: true })
        expect(await api.prepareDeviceSpeech({ language: "en" })).toBe(true)
        expect(pkg.prepareDeviceSpeech).toHaveBeenCalledWith({ language: "en" })
        const none = createGenerationApi(() => null)
        expect(() => none.registerDeviceSpeechEngine(loader)).not.toThrow()
        expect((await none.deviceSpeechSupport()).available).toBe(false)
        expect(await none.prepareDeviceSpeech()).toBe(false)
    })

    it("forwards the device image engine registration and support check", async () => {
        const pkg = { registerDeviceImageEngine: vi.fn(), deviceImageSupport: vi.fn().mockResolvedValue({ available: true }) }
        const api = createGenerationApi(() => pkg)
        const loader = async () => ({})
        api.registerDeviceImageEngine(loader)
        expect(pkg.registerDeviceImageEngine).toHaveBeenCalledWith(loader, {})
        expect(await api.deviceImageSupport()).toEqual({ available: true })
        const none = createGenerationApi(() => null)
        expect(() => none.registerDeviceImageEngine(loader)).not.toThrow()
        expect((await none.deviceImageSupport()).available).toBe(false)
        const unload = vi.fn().mockResolvedValue(undefined)
        await createGenerationApi(() => ({ unloadDeviceImage: unload })).unloadDeviceImage()
        expect(unload).toHaveBeenCalled()
        await expect(none.unloadDeviceImage()).resolves.toBeUndefined()
    })

    it("fails clearly when catalyst-ai is missing or too old", async () => {
        const api = createGenerationApi(() => null)
        await expect(api.requestImage({ prompt: "a" })).rejects.toThrow(/not installed.*npm install catalyst-ai/)
        await expect(createGenerationApi(() => ({})).requestSpeech({ text: "b" })).rejects.toThrow(/requestSpeech needs/)
        const hook = api.useImageGen()
        expect(hook.images).toEqual([])
        expect((await hook.generate("a")).error).toMatch(/useImageGen requires catalyst-ai/)
        const speech = api.useSpeech()
        expect(speech.audio).toBeNull()
        expect((await speech.speak("a")).error).toMatch(/useSpeech requires catalyst-ai/)
    })
})
