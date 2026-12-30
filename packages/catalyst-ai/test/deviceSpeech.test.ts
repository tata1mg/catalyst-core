// @vitest-environment jsdom
// Live speech-to-text with an engine of the app. The microphone and the engine are fakes.
import { renderHook, act } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { deviceSpeechSupport, prepareDeviceSpeech, registerDeviceSpeechEngine, startDeviceTranscription } from "../src/deviceSpeech.js"
import { useLiveTranscribe } from "../src/liveTranscribe.js"

const speech = (n: number, value = 0.5) => new Float32Array(n).fill(value)

/** A microphone the test speaks into, and an engine that notes what it hears. */
function setup(over: Record<string, any> = {}) {
    let say: (s: Float32Array, rate: number) => void = () => {}
    const closeMic = vi.fn()
    const heard: Float32Array[] = []
    let on: any
    const session = { push: vi.fn((c: Float32Array) => { heard.push(c) }), finish: vi.fn(async () => "All of it."), cancel: vi.fn() }
    const engine = { createSession: vi.fn(async (o: any) => { on = o; return session }), ...over }
    const openMic = vi.fn(async (cb: any) => { say = cb; return closeMic })
    return { openMic, closeMic, heard, session, engine, say: (s: Float32Array, rate = 16000) => say(s, rate), on: () => on }
}

afterEach(() => {
    registerDeviceSpeechEngine(null as any)
    vi.unstubAllGlobals()
})

describe("startDeviceTranscription", () => {
    it("hands the engine 100 ms pieces at 16 kHz, reports its text and flushes the rest on stop", async () => {
        const t = setup()
        const seen: string[] = [], status: string[] = []
        const s = await startDeviceTranscription({ language: "hi", openMic: t.openMic, load: async () => t.engine as any, onPartial: (x: string) => seen.push(x), onStatus: (x: string) => status.push(x) })
        expect(t.engine.createSession).toHaveBeenCalledWith(expect.objectContaining({ language: "hi" }))
        await vi.waitFor(() => expect(t.on()).toBeTruthy())
        t.say(speech(4800 * 2), 48000) // 200 ms
        t.say(speech(2400), 48000)
        await vi.waitFor(() => expect(t.heard.map((c) => c.length)).toEqual([1600, 1600]))
        t.on().onPartial("All of")
        expect(await s.stop()).toBe("All of it.")
        expect(t.heard.map((c) => c.length)).toEqual([1600, 1600, expect.any(Number)])
        // Nothing is lost on the way from 48 kHz, but for the filter's few samples at the end.
        expect(4000 - t.heard.reduce((n, c) => n + c.length, 0)).toBeLessThan(20)
        expect(seen).toEqual(["All of"])
        expect(status).toEqual(["connecting", "listening", "finishing", "closed"])
        expect(t.closeMic).toHaveBeenCalledTimes(1)
    })

    it("opens the microphone at once and keeps what is said while the engine loads", async () => {
        const t = setup()
        let loaded: (e: any) => void = () => {}
        const s = await startDeviceTranscription({ openMic: t.openMic, load: () => new Promise((r) => { loaded = r }) as any })
        t.say(speech(3200))
        const finished = s.stop() // stopped before there is an engine
        expect(t.heard).toHaveLength(0)
        loaded(t.engine)
        expect(await finished).toBe("All of it.")
        expect(t.heard).toHaveLength(2)
    })

    it("reports an engine that cannot load once, and releases the microphone", async () => {
        const t = setup()
        const onError = vi.fn()
        const s = await startDeviceTranscription({ openMic: t.openMic, load: () => new Promise((_, no) => setTimeout(() => no(new Error("offline")), 5)) as any, onError })
        await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(1))
        expect(t.closeMic).toHaveBeenCalledTimes(1)
        expect(await s.stop()).toBe("")
        expect(onError).toHaveBeenCalledTimes(1)
    })

    it("gives the text so far when the engine fails at the end", async () => {
        const t = setup()
        t.session.finish = vi.fn(async () => { throw new Error("out of memory") })
        const onError = vi.fn()
        const s = await startDeviceTranscription({ openMic: t.openMic, load: async () => t.engine as any, onError })
        await vi.waitFor(() => expect(t.on()).toBeTruthy())
        t.on().onFinal("Half of it.")
        expect(await s.stop()).toBe("Half of it.")
        expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: "out of memory" }))
    })

    it("cancel() drops everything, also an engine that loads later", async () => {
        const t = setup()
        let loaded: (e: any) => void = () => {}
        const onError = vi.fn()
        const s = await startDeviceTranscription({ openMic: t.openMic, load: () => new Promise((r) => { loaded = r }) as any, onError })
        s.cancel()
        loaded(t.engine)
        await new Promise((r) => setTimeout(r, 5))
        expect(t.engine.createSession).not.toHaveBeenCalled()
        t.say(speech(1600))
        expect(t.heard).toHaveLength(0)
        expect(t.closeMic).toHaveBeenCalledTimes(1)
        expect(onError).not.toHaveBeenCalled()
    })

    it("cancels a session that opens after everything was cancelled", async () => {
        const t = setup()
        let opened: (s: any) => void = () => {}
        t.engine.createSession = vi.fn(() => new Promise((r) => { opened = r })) as any
        const s = await startDeviceTranscription({ openMic: t.openMic, load: async () => t.engine as any })
        await vi.waitFor(() => expect(t.engine.createSession).toHaveBeenCalled())
        s.cancel()
        opened(t.session)
        await vi.waitFor(() => expect(t.session.cancel).toHaveBeenCalledTimes(1))
    })

    it("turns the microphone off, whatever the engine's cancel() does", async () => {
        const t = setup()
        t.session.cancel = vi.fn(() => { throw new Error("broken") })
        const s = await startDeviceTranscription({ openMic: t.openMic, load: async () => t.engine as any })
        await vi.waitFor(() => expect(t.on()).toBeTruthy())
        await new Promise((r) => setTimeout(r))
        expect(() => s.cancel()).not.toThrow()
        expect(t.closeMic).toHaveBeenCalledTimes(1)
    })

    it("says why the engine failed when that was before the microphone opened", async () => {
        const t = setup()
        const openMic = async () => { await new Promise((r) => setTimeout(r, 5)); return t.closeMic }
        await expect(startDeviceTranscription({ openMic, load: async () => { throw new Error("No on-device speech engine registered") } })).rejects.toThrow("No on-device speech engine registered")
        expect(t.closeMic).toHaveBeenCalledTimes(1)
    })

    it("closes a microphone that opens after it was cancelled", async () => {
        const t = setup()
        const abort = new AbortController()
        const starting = startDeviceTranscription({ openMic: async () => { await new Promise((r) => setTimeout(r, 5)); return t.closeMic }, load: async () => t.engine as any, signal: abort.signal })
        abort.abort()
        await expect(starting).rejects.toMatchObject({ name: "AbortError" })
        expect(t.closeMic).toHaveBeenCalledTimes(1)
        const openMic = vi.fn()
        await expect(startDeviceTranscription({ openMic, load: async () => t.engine as any, signal: abort.signal })).rejects.toMatchObject({ name: "AbortError" })
        expect(openMic).not.toHaveBeenCalled()
    })

    it("gives the engine nothing more once it finishes", async () => {
        const t = setup()
        const s = await startDeviceTranscription({ openMic: t.openMic, load: async () => t.engine as any })
        await vi.waitFor(() => expect(t.on()).toBeTruthy())
        const stopped = s.stop()
        t.say(speech(3200))
        await stopped
        t.say(speech(3200))
        expect(t.heard).toHaveLength(0)
    })

    it("keeps the last phrase when the engine fails at the end", async () => {
        const t = setup()
        t.session.finish = vi.fn(async () => { throw new Error("out of memory") })
        const s = await startDeviceTranscription({ openMic: t.openMic, load: async () => t.engine as any })
        await vi.waitFor(() => expect(t.on()).toBeTruthy())
        t.on().onFinal("Send two boxes")
        t.on().onPartial("to the Delhi office")
        expect(await s.stop()).toBe("Send two boxes to the Delhi office")
    })

    it("gives up on an engine that says nothing for 20 seconds, but not on a slow one", async () => {
        const t = setup()
        t.session.finish = vi.fn(() => new Promise<string>(() => {}))
        const onError = vi.fn()
        const s = await startDeviceTranscription({ openMic: t.openMic, load: async () => t.engine as any, onError })
        await vi.waitFor(() => expect(t.on()).toBeTruthy())
        await new Promise((r) => setTimeout(r))
        vi.useFakeTimers()
        try {
            const stopped = s.stop()
            for (const words of ["One", "One two", "One two three"]) {
                await vi.advanceTimersByTimeAsync(15_000)
                t.on().onPartial(words)
            }
            expect(onError).not.toHaveBeenCalled()
            await vi.advanceTimersByTimeAsync(20_100)
            expect(await stopped).toBe("One two three")
            expect(onError.mock.calls[0][0].message).toMatch(/did not finish/)
            expect(t.session.cancel).toHaveBeenCalled()
        } finally { vi.useRealTimers() }
    })

    it("catches up in order and with pauses, also with what is said meanwhile", async () => {
        const t = setup()
        let loaded: (e: any) => void = () => {}
        const s = await startDeviceTranscription({ openMic: t.openMic, load: () => new Promise((r) => { loaded = r }) as any })
        for (let i = 0; i < 25; i++) t.say(speech(1600, i / 100))
        let atFirstPause = 0
        t.session.push = vi.fn((c: Float32Array) => {
            t.heard.push(c)
            if (t.heard.length === 1) setTimeout(() => { atFirstPause = t.heard.length })
            if (t.heard.length === 5) t.say(speech(1600, 0.25)) // they go on talking
        })
        loaded(t.engine)
        await vi.waitFor(() => expect(t.heard).toHaveLength(26))
        await s.stop()
        expect(atFirstPause).toBeLessThan(25)
        expect(t.heard.map((c) => Math.round(c[0] * 100))).toEqual(Array.from({ length: 26 }, (_, i) => i))
    })

    it("rejects when the microphone is refused, and frees the engine", async () => {
        const t = setup()
        const refused = Object.assign(new Error("no"), { name: "NotAllowedError" })
        await expect(startDeviceTranscription({ openMic: async () => { await new Promise((r) => setTimeout(r, 5)); throw refused }, load: async () => t.engine as any })).rejects.toBe(refused)
        expect(t.session.cancel).toHaveBeenCalled()
    })
})

describe("the registered engine", () => {
    it("says what is missing, and takes a default export", async () => {
        expect((await deviceSpeechSupport()).available).toBe(false)
        vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: vi.fn() } })
        registerDeviceSpeechEngine(async () => ({}))
        expect((await deviceSpeechSupport()).reason).toMatch(/Web Audio/)
        vi.stubGlobal("AudioContext", class {})
        const prepare = vi.fn()
        registerDeviceSpeechEngine(async () => ({ default: { createSession: vi.fn(), prepare } }))
        expect(await deviceSpeechSupport()).toEqual({ available: true })
        expect(await prepareDeviceSpeech({ language: "ta" })).toBe(true)
        expect(prepare).toHaveBeenCalledWith({ language: "ta" })
    })

    it("tries again after a load that failed", async () => {
        const loader = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ createSession: vi.fn() })
        registerDeviceSpeechEngine(loader)
        expect(await prepareDeviceSpeech()).toBe(false)
        expect(await prepareDeviceSpeech()).toBe(true)
        expect(loader).toHaveBeenCalledTimes(2)
    })
})

it("useLiveTranscribe({ provider: 'device' }) runs the registered engine and never calls the server", async () => {
    const t = setup()
    const fetch = vi.fn()
    vi.stubGlobal("fetch", fetch)
    const track = { stop: vi.fn() }
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: vi.fn(async () => ({ getTracks: () => [track] })) } })
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} }))
    let node: any
    vi.stubGlobal("AudioContext", class {
        sampleRate = 16000
        destination = {}
        createMediaStreamSource() { return { connect() {}, disconnect() {} } }
        createScriptProcessor() { return (node = { connect() { queueMicrotask(() => node.onaudioprocess({ inputBuffer: { getChannelData: () => [0.01] } })) }, disconnect() {} }) }
        async close() {}
    })
    registerDeviceSpeechEngine(async () => t.engine)
    const onFinished = vi.fn()
    const { result } = renderHook(() => useLiveTranscribe({ provider: "device", language: "en", onFinished }))
    await act(() => result.current.start())
    await vi.waitFor(() => expect(t.on()).toBeTruthy())
    expect(result.current.listening).toBe(true)
    act(() => {
        node.onaudioprocess({ inputBuffer: { getChannelData: () => speech(1600) } })
        t.on().onProgress({ percent: 40 })
        t.on().onPartial("All")
    })
    expect(t.heard).toHaveLength(1)
    expect(result.current.partial).toBe("All")
    expect(result.current.progress).toEqual({ percent: 40 })
    await act(async () => { await result.current.stop() })
    expect(result.current.text).toBe("All of it.")
    expect(result.current.progress).toBeNull()
    expect(onFinished).toHaveBeenCalledWith("All of it.")
    expect(track.stop).toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
})

describe("useLiveTranscribe with a fake microphone", () => {
    /** Each start opens a microphone of its own; `live()` counts those still on. */
    function stub() {
        const tracks: any[] = []
        vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: vi.fn(async () => { const track = { on: true, stop() { track.on = false } }; tracks.push(track); return { getTracks: () => [track] } }) } })
        Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} })
        const context: any = { state: "running", sampleRate: 16000, destination: {}, async close() { context.state = "closed" }, async suspend() {}, createMediaStreamSource: () => ({ connect() {}, disconnect() {} }), createScriptProcessor() { const node: any = { connect: () => queueMicrotask(() => node.onaudioprocess({ inputBuffer: { getChannelData: () => [0.01] } })), disconnect() {} }; return node } }
        vi.stubGlobal("AudioContext", class { constructor() { return context } })
        return { live: () => tracks.filter((t) => t.on).length, done: () => { context.state = "closed" } }
    }

    it("stopped while loading, cancelled and started again: the new one stays in reach, and nothing of the old one arrives", async () => {
        const mic = stub(), t = setup()
        let loaded: (e: any) => void = () => {}
        registerDeviceSpeechEngine(() => new Promise((r) => { loaded = r }))
        const onFinished = vi.fn()
        const { result } = renderHook(() => useLiveTranscribe({ provider: "device", onFinished }))
        await act(() => result.current.start())
        let stopped: Promise<string> = Promise.resolve("")
        act(() => { stopped = result.current.stop() })
        act(() => result.current.cancel())
        await act(() => result.current.start())
        await act(async () => { loaded(t.engine); expect(await stopped).toBe("") })
        expect(onFinished).not.toHaveBeenCalled()
        expect(result.current.state).toBe("listening")
        expect(mic.live()).toBe(1)
        act(() => result.current.cancel())
        expect(mic.live()).toBe(0)
        mic.done()
    })

    it("stopped while the microphone still opens: it never comes on", async () => {
        const mic = stub(), t = setup()
        registerDeviceSpeechEngine(async () => t.engine)
        const { getUserMedia } = (globalThis.navigator as any).mediaDevices
        const give = getUserMedia.getMockImplementation()
        let allow = () => {}
        getUserMedia.mockImplementation(() => new Promise((r) => { allow = () => r(give()) }))
        const onFinished = vi.fn()
        const { result } = renderHook(() => useLiveTranscribe({ provider: "device", onFinished }))
        let started: Promise<void> = Promise.resolve()
        act(() => { started = result.current.start() })
        expect(result.current.state).toBe("connecting")
        await act(async () => { expect(await result.current.stop()).toBe("") })
        expect(result.current.state).toBe("idle")
        await act(async () => { allow(); await started })
        expect([result.current.state, result.current.error, mic.live()]).toEqual(["idle", null, 0])
        expect(onFinished).not.toHaveBeenCalled()
        mic.done()
    })

    it("refuses a provider it doesn't know, without opening the microphone", async () => {
        const mic = stub()
        const { result } = renderHook(() => useLiveTranscribe({ provider: "on-device" }))
        await act(() => result.current.start())
        expect(result.current.error).toMatch(/Unknown provider "on-device"/)
        expect((globalThis.navigator as any).mediaDevices.getUserMedia).not.toHaveBeenCalled()
        mic.done()
    })
})
