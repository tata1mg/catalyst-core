// @vitest-environment jsdom
// Live speech-to-text with an engine of the app. The microphone and the engine are fakes.
import { renderHook, act } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { deviceSpeechSupport, prepareDeviceSpeech, registerDeviceSpeechEngine, resample, startDeviceTranscription } from "../src/deviceSpeech.js"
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
        t.say(speech(800))
        await vi.waitFor(() => expect(t.heard.map((c) => c.length)).toEqual([1600, 1600]))
        t.on().onPartial("All of")
        expect(await s.stop()).toBe("All of it.")
        expect(t.heard.map((c) => c.length)).toEqual([1600, 1600, 800])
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

    it("cancel() drops everything, also a session that opens later", async () => {
        const t = setup()
        let loaded: (e: any) => void = () => {}
        const onError = vi.fn()
        const s = await startDeviceTranscription({ openMic: t.openMic, load: () => new Promise((r) => { loaded = r }) as any, onError })
        s.cancel()
        loaded(t.engine)
        await vi.waitFor(() => expect(t.session.cancel).toHaveBeenCalled())
        t.say(speech(1600))
        expect(t.heard).toHaveLength(0)
        expect(t.closeMic).toHaveBeenCalledTimes(1)
        expect(onError).not.toHaveBeenCalled()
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

it("resamples 48 kHz to a third of the samples", () => {
    expect(resample(speech(4800), 48000).length).toBe(1600)
    const same = speech(10)
    expect(resample(same, 16000)).toBe(same)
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
        createScriptProcessor() { return (node = { connect() { queueMicrotask(() => node.onaudioprocess({ inputBuffer: { getChannelData: () => [] } })) }, disconnect() {} }) }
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
