// @vitest-environment jsdom
// The live-transcription session lifecycle (finish timers, close/error paths, cancel), the real microphone capture path
// (AudioWorklet and ScriptProcessor flavours) and the React wrapper. The socket, microphone and audio APIs are fakes.
import { renderHook, act } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { startLiveTranscription, useLiveTranscribe } from "../src/liveTranscribe.js"

class FakeSocket {
    static last: FakeSocket
    readyState = 0
    sent: any[] = []
    closed = false
    onopen: any
    onmessage: any
    onclose: any
    onerror: any
    constructor(public url: string) {
        FakeSocket.last = this
        queueMicrotask(() => {
            this.readyState = 1
            this.onopen?.()
        })
    }
    send(d: string) { this.sent.push(JSON.parse(d)) }
    close() { this.closed = true; this.readyState = 3 }
    serve(obj: unknown) { return this.onmessage?.({ data: JSON.stringify(obj) }) }
}
const TOKEN = { token: "t", url: "wss://live", setup: { model: "m" } }
const ready = { setupComplete: {} }
const finalText = (text: string) => ({ serverContent: { inputTranscription: { text } } })
const partialText = (text: string) => ({ serverContent: { interimInputTranscription: { text } } })

function stubNetwork() {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(TOKEN), { status: 200 })))
}

/** Starts a session with a fake mic and completes setup. Returns the session and the mic push function. */
async function open(options: any = {}) {
    stubNetwork()
    let push: (s: Float32Array, rate: number) => void = () => {}
    const closeMic = vi.fn()
    const started = startLiveTranscription({
        WebSocketImpl: FakeSocket as any,
        openMic: async (cb: any) => { push = cb; return closeMic },
        ...options,
    })
    await vi.waitFor(() => expect(FakeSocket.last?.sent.length).toBe(1))
    await FakeSocket.last.serve(ready)
    const session = await started
    return { session, push: (s: Float32Array, r = 16000) => push(s, r), closeMic }
}

beforeEach(() => {
    FakeSocket.last = undefined as any // a stale socket from the previous test must never satisfy a waitFor
})

afterEach(() => {
    restoreUrls()
    restoreUrls = () => {}
    vi.unstubAllGlobals()
    vi.useRealTimers()
})

describe("startLiveTranscription lifecycle", () => {
    it("reports status, level and final text through the callbacks", async () => {
        const onStatus = vi.fn(), onLevel = vi.fn(), onFinal = vi.fn()
        const { session, push } = await open({ onStatus, onLevel, onFinal })
        expect(onStatus.mock.calls.map((c) => c[0])).toEqual(["connecting", "listening"])
        push(new Float32Array(1600).fill(0.5))
        expect(onLevel).toHaveBeenCalledWith(1) // loud input clamps to 1
        await FakeSocket.last.serve(finalText(" Hello. "))
        expect(onFinal).toHaveBeenCalledWith("Hello.")
        session.cancel()
    })

    it("stop() settles after the server has been quiet, and a repeated stop() returns the text so far", async () => {
        const { session, closeMic } = await open()
        await FakeSocket.last.serve(finalText("One."))
        vi.useFakeTimers()
        const finished = session.stop()
        expect(closeMic).toHaveBeenCalled()
        const again = session.stop() // a repeated stop() returns the text so far
        await vi.advanceTimersByTimeAsync(2000)
        expect(await finished).toBe("One.")
        await expect(again).resolves.toBe("One.")
        expect(FakeSocket.last.closed).toBe(true)
    })

    it("restarts the quiet timer when more text arrives while finishing", async () => {
        const { session } = await open()
        vi.useFakeTimers()
        const finished = session.stop()
        await FakeSocket.last.serve(finalText("First."))
        await vi.advanceTimersByTimeAsync(1000)
        await FakeSocket.last.serve(finalText("Second."))
        await vi.advanceTimersByTimeAsync(1000) // 1 s after the second final: still waiting
        let done = false
        finished.then(() => { done = true })
        await vi.advanceTimersByTimeAsync(0)
        expect(done).toBe(false)
        await vi.advanceTimersByTimeAsync(1000)
        expect(await finished).toBe("First. Second.")
    })

    it("falls back to the last partial when no final ever arrives (hard timeout)", async () => {
        const { session } = await open()
        await FakeSocket.last.serve(partialText("half a sent"))
        vi.useFakeTimers()
        const finished = session.stop()
        await vi.advanceTimersByTimeAsync(9000)
        expect(await finished).toBe("half a sent")
    })

    it("cancel() closes the socket and the mic and reports closed", async () => {
        const onStatus = vi.fn()
        const { session, closeMic } = await open({ onStatus })
        session.cancel()
        expect(closeMic).toHaveBeenCalled()
        expect(FakeSocket.last.closed).toBe(true)
        expect(onStatus).toHaveBeenLastCalledWith("closed")
    })

    it("reports an unexpected close while listening and ignores audio after the stream ended", async () => {
        const onError = vi.fn()
        const { push } = await open({ onError })
        FakeSocket.last.onclose()
        expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(/closed unexpectedly/) }))
        const before = FakeSocket.last.sent.length
        push(new Float32Array(3200))
        expect(FakeSocket.last.sent.length).toBe(before)
    })

    it("reports a socket error after setup", async () => {
        const onError = vi.fn()
        await open({ onError })
        FakeSocket.last.onerror()
        expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(/failed/) }))
    })

    it("rejects with the close reason when the socket closes before setup completes", async () => {
        stubNetwork()
        const p = startLiveTranscription({ WebSocketImpl: FakeSocket as any, openMic: async () => () => {} })
        await vi.waitFor(() => expect(FakeSocket.last?.sent.length).toBe(1))
        FakeSocket.last.onclose({ reason: "bad token" })
        await expect(p).rejects.toThrow("Live connection closed: bad token")
    })

    it("closes the socket and rethrows when the microphone cannot be opened", async () => {
        stubNetwork()
        const p = startLiveTranscription({ WebSocketImpl: FakeSocket as any, openMic: async () => { throw new Error("no mic") } })
        await vi.waitFor(() => expect(FakeSocket.last?.sent.length).toBe(1))
        await FakeSocket.last.serve(ready)
        await expect(p).rejects.toThrow("no mic")
        expect(FakeSocket.last.closed).toBe(true)
    })

    it("decodes binary (Blob) frames", async () => {
        stubNetwork()
        const onPartial = vi.fn()
        const started = startLiveTranscription({ WebSocketImpl: FakeSocket as any, openMic: async () => () => {}, onPartial })
        await vi.waitFor(() => expect(FakeSocket.last?.sent.length).toBe(1))
        const frame = (o: any) => ({ data: { arrayBuffer: async () => new TextEncoder().encode(JSON.stringify(o)).buffer } })
        await FakeSocket.last.onmessage(frame(ready))
        await started
        await FakeSocket.last.onmessage(frame(partialText("from blob")))
        expect(onPartial).toHaveBeenCalledWith("from blob")
    })
})

/** Gives URL.createObjectURL/revokeObjectURL fakes and returns a function that puts the originals back exactly. */
function fakeObjectUrls(url: string) {
    const saved = ["createObjectURL", "revokeObjectURL"].map((name) => [name, Object.getOwnPropertyDescriptor(URL, name)] as const)
    Object.defineProperty(URL, "createObjectURL", { configurable: true, writable: true, value: () => url })
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, writable: true, value: () => {} })
    return () => {
        for (const [name, descriptor] of saved) {
            if (descriptor) Object.defineProperty(URL, name, descriptor)
            else delete (URL as any)[name]
        }
    }
}
let restoreUrls: () => void = () => {}

/** The page keeps one context for all recordings, so each test closes its own. */
const openContexts: any[] = []
afterEach(() => { for (const c of openContexts.splice(0)) c.state = "closed" })

/** Browser audio fakes for the default microphone implementation. */
function stubAudio({ worklet = true, moduleFails = false } = {}) {
    const stopTrack = vi.fn()
    const nodes: any[] = []
    const contexts: any[] = []
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop: stopTrack }] })) } })
    class FakeContext {
        sampleRate = 16000
        destination = {}
        audioWorklet = worklet ? { addModule: vi.fn(async () => { if (moduleFails) throw new Error("worklet blocked by CSP") }) } : undefined
        state = "running"
        close = vi.fn(async () => { this.state = "closed" })
        suspend = vi.fn(async () => {})
        constructor() {
            contexts.push(this)
            openContexts.push(this)
        }
        createMediaStreamSource() { return { connect: vi.fn(), disconnect: vi.fn() } }
        createScriptProcessor() {
            const n: any = { connect: vi.fn(() => queueMicrotask(() => n.onaudioprocess?.({ inputBuffer: { getChannelData: () => [] } }))), disconnect: vi.fn(), onaudioprocess: null }
            nodes.push(n)
            return n
        }
    }
    class FakeWorkletNode {
        port: any = { onmessage: null }
        // The first, empty piece says that the microphone is on.
        connect = vi.fn(() => queueMicrotask(() => this.port.onmessage?.({ data: new Float32Array(0) })))
        disconnect = vi.fn()
        constructor() { nodes.push(this) }
    }
    vi.stubGlobal("AudioContext", FakeContext)
    vi.stubGlobal("AudioWorkletNode", FakeWorkletNode)
    restoreUrls = fakeObjectUrls("blob:x")
    return { stopTrack, nodes, contexts }
}

describe("default microphone capture", () => {
    beforeEach(() => stubNetwork())

    it("streams AudioWorklet frames and releases the tracks and context on stop", async () => {
        const audio = stubAudio({ worklet: true })
        const started = startLiveTranscription({ WebSocketImpl: FakeSocket as any })
        await vi.waitFor(() => expect(FakeSocket.last?.sent.length).toBe(1))
        await FakeSocket.last.serve(ready)
        const session = await started
        audio.nodes[0].port.onmessage({ data: new Float32Array(1600).fill(0.1) })
        expect(FakeSocket.last.sent.filter((m) => m.realtimeInput?.audio).length).toBe(1)
        session.cancel()
        expect(audio.stopTrack).toHaveBeenCalled()
        expect(audio.nodes[0].disconnect).toHaveBeenCalled()
        expect(audio.contexts[0].suspend).toHaveBeenCalled() // kept for the next recording
        expect(audio.contexts[0].close).not.toHaveBeenCalled()
    })

    it("ends the session and says why when the device takes the microphone away", async () => {
        stubAudio()
        const track: any = { stop: vi.fn(), addEventListener: (_: string, f: () => void) => { track.end = f }, removeEventListener: vi.fn() }
        ;(globalThis.navigator as any).mediaDevices.getUserMedia = vi.fn(async () => ({ getTracks: () => [track] }))
        const onError = vi.fn(), onStatus = vi.fn()
        const started = startLiveTranscription({ WebSocketImpl: FakeSocket as any, onError, onStatus })
        await vi.waitFor(() => expect(FakeSocket.last?.sent.length).toBe(1))
        await FakeSocket.last.serve(ready)
        await started
        track.end()
        track.end()
        expect(onError).toHaveBeenCalledTimes(1)
        expect(onError.mock.calls[0][0].message).toMatch(/taken away/)
        expect(track.stop).toHaveBeenCalledTimes(1)
        expect(onStatus).toHaveBeenLastCalledWith("closed")
    })

    it("falls back to ScriptProcessor where there is no AudioWorklet", async () => {
        const audio = stubAudio({ worklet: false })
        const started = startLiveTranscription({ WebSocketImpl: FakeSocket as any })
        await vi.waitFor(() => expect(FakeSocket.last?.sent.length).toBe(1))
        await FakeSocket.last.serve(ready)
        const session = await started
        audio.nodes[0].onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(1600).fill(0.2) } })
        expect(FakeSocket.last.sent.filter((m) => m.realtimeInput?.audio).length).toBe(1)
        session.cancel()
    })
})

describe("useLiveTranscribe", () => {
    beforeEach(() => {
        stubNetwork()
        stubAudio()
        vi.stubGlobal("WebSocket", FakeSocket)
    })

    async function startHook(props: any = {}) {
        const hook = renderHook(() => useLiveTranscribe(props))
        let startPromise: Promise<void> = Promise.resolve()
        act(() => { startPromise = hook.result.current.start() })
        await vi.waitFor(() => expect(FakeSocket.last?.sent.length).toBe(1))
        await act(async () => { await FakeSocket.last.serve(ready); await startPromise })
        return hook
    }

    it("goes idle -> listening, shows partial and text, then stop() returns the final and calls onFinished", async () => {
        const onFinished = vi.fn()
        const { result } = await startHook({ onFinished })
        expect(result.current.state).toBe("listening")
        expect(result.current.listening).toBe(true)
        await act(async () => { await FakeSocket.last.serve(partialText("Dra")) })
        expect(result.current.partial).toBe("Dra")
        await act(async () => { await FakeSocket.last.serve(finalText("Draw a boat.")) })
        expect(result.current.text).toBe("Draw a boat.")
        vi.useFakeTimers()
        let final = ""
        await act(async () => {
            const p = result.current.stop()
            await vi.advanceTimersByTimeAsync(2000)
            final = await p
        })
        expect(final).toBe("Draw a boat.")
        expect(onFinished).toHaveBeenCalledWith("Draw a boat.")
        expect(result.current.state).toBe("idle")
    })

    it("ignores a second start() while a session is active and stop() without a session is a no-op", async () => {
        const { result } = await startHook()
        const fetchMock = globalThis.fetch as any
        const calls = fetchMock.mock.calls.length
        await act(async () => { await result.current.start() })
        expect(fetchMock.mock.calls.length).toBe(calls)
        act(() => result.current.cancel())
        expect(result.current.state).toBe("idle")
        let out: any
        await act(async () => { out = await result.current.stop() })
        expect(out).toBe("")
    })

    it("maps a denied microphone to a friendly message", async () => {
        vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: vi.fn(async () => { throw Object.assign(new Error("denied"), { name: "NotAllowedError" }) }) } })
        const hook = renderHook(() => useLiveTranscribe())
        let p: Promise<void> = Promise.resolve()
        act(() => { p = hook.result.current.start() })
        await vi.waitFor(() => expect(FakeSocket.last?.sent.length).toBe(1))
        await act(async () => { await FakeSocket.last.serve(ready); await p })
        expect(hook.result.current.error).toBe("Microphone permission was denied.")
        expect(hook.result.current.state).toBe("idle")
    })

    it("cancels the live session on unmount", async () => {
        const hook = await startHook()
        hook.unmount()
        expect(FakeSocket.last.closed).toBe(true)
    })

    it("cancel() while it is still connecting: when the setup finishes the session is shut down, not left recording", async () => {
        const audio = stubAudio({ worklet: true })
        const hook = renderHook(() => useLiveTranscribe())
        let started: Promise<void> = Promise.resolve()
        act(() => { started = hook.result.current.start() })
        await vi.waitFor(() => expect(FakeSocket.last?.sent.length).toBe(1))
        act(() => hook.result.current.cancel()) // the user switched away while it was connecting
        await act(async () => { await FakeSocket.last.serve({ setupComplete: {} }); await started })
        expect(audio.stopTrack).toHaveBeenCalled() // the microphone that was opened is released
        expect(FakeSocket.last.closed).toBe(true)
        expect(hook.result.current.state).toBe("idle")
        expect(hook.result.current.error).toBeNull()
    })

    it("unmounting while it is still connecting also shuts the late session down", async () => {
        const audio = stubAudio({ worklet: true })
        const hook = renderHook(() => useLiveTranscribe())
        let started: Promise<void> = Promise.resolve()
        act(() => { started = hook.result.current.start() })
        await vi.waitFor(() => expect(FakeSocket.last?.sent.length).toBe(1))
        hook.unmount()
        await act(async () => { await FakeSocket.last.serve({ setupComplete: {} }); await started })
        expect(audio.stopTrack).toHaveBeenCalled()
        expect(FakeSocket.last.closed).toBe(true)
    })

    it("the provider hanging up releases the microphone, stops the clock and goes idle, keeping the error", async () => {
        const audio = stubAudio({ worklet: true })
        const hook = renderHook(() => useLiveTranscribe())
        let started: Promise<void> = Promise.resolve()
        act(() => { started = hook.result.current.start() })
        await vi.waitFor(() => expect(FakeSocket.last?.sent.length).toBe(1))
        await act(async () => { await FakeSocket.last.serve({ setupComplete: {} }); await started })
        expect(hook.result.current.state).toBe("listening")
        act(() => { FakeSocket.last.onclose() }) // a close nobody asked for
        expect(audio.stopTrack).toHaveBeenCalled()
        expect(hook.result.current.state).toBe("idle")
        expect(hook.result.current.listening).toBe(false)
        expect(hook.result.current.error).toMatch(/closed unexpectedly/)
    })

    it("the connection closing while the microphone is still opening: the microphone is released and listening never starts", async () => {
        const audio = stubAudio({ worklet: true })
        const hook = renderHook(() => useLiveTranscribe())
        let started: Promise<void> = Promise.resolve()
        act(() => { started = hook.result.current.start() })
        await vi.waitFor(() => expect(FakeSocket.last?.sent.length).toBe(1))
        await act(async () => {
            await FakeSocket.last.serve({ setupComplete: {} })
            FakeSocket.last.onclose() // the provider hangs up before the microphone has finished opening
            await started
        })
        expect(audio.stopTrack).toHaveBeenCalled()
        expect(hook.result.current.state).toBe("idle")
        expect(hook.result.current.listening).toBe(false)
        expect(hook.result.current.error).toBeTruthy()
    })

    it("a cancelled startup cannot write its transcript or error into the one that replaced it", async () => {
        stubAudio({ worklet: true })
        const hook = renderHook(() => useLiveTranscribe())
        let first: Promise<void> = Promise.resolve()
        act(() => { first = hook.result.current.start() })
        await vi.waitFor(() => expect(FakeSocket.last?.sent.length).toBe(1))
        const stale = FakeSocket.last
        act(() => hook.result.current.cancel())
        let second: Promise<void> = Promise.resolve()
        act(() => { second = hook.result.current.start() })
        await vi.waitFor(() => expect(FakeSocket.last).not.toBe(stale)) // the second start has its own socket
        await act(async () => { await stale.serve({ setupComplete: {} }); await first }) // the old startup finishes late and is dropped
        expect(stale.closed).toBe(true)
        expect(hook.result.current.error).toBeNull()
        act(() => hook.result.current.cancel())
        await act(async () => { await FakeSocket.last.serve({ setupComplete: {} }); await second })
    })
})

describe("robustness from review", () => {
    beforeEach(() => stubNetwork())

    it("microphone setup that throws after the stream opened releases the stream and the context", async () => {
        const audio = stubAudio({ worklet: true, moduleFails: true })
        const started = startLiveTranscription({ WebSocketImpl: FakeSocket as any })
        await vi.waitFor(() => expect(FakeSocket.last?.sent.length).toBe(1))
        await FakeSocket.last.serve(ready)
        await expect(started).rejects.toThrow(/worklet blocked by CSP/)
        expect(audio.stopTrack).toHaveBeenCalled() // the microphone is not left open
        expect(audio.contexts[0].close).toHaveBeenCalled()
        expect(FakeSocket.last.closed).toBe(true)
    })

    it("a socket that opens and then stays silent fails after the deadline and is closed", async () => {
        vi.useFakeTimers()
        const started = startLiveTranscription({ WebSocketImpl: FakeSocket as any, openMic: async () => () => {} })
        const outcome = started.then(() => "resolved", (e: Error) => e.message)
        await vi.advanceTimersByTimeAsync(15_001)
        expect(await outcome).toMatch(/did not answer the live connection in time/)
        expect(FakeSocket.last.closed).toBe(true)
    })

    it("audio is dropped, not queued, while the socket is backed up, and sent again once it drains", async () => {
        const { push } = await open()
        const socket: any = FakeSocket.last
        const audioSent = () => socket.sent.filter((m: any) => m.realtimeInput?.audio).length
        socket.bufferedAmount = 10 * 1024 * 1024
        push(new Float32Array(3200).fill(0.1))
        expect(audioSent()).toBe(0)
        socket.bufferedAmount = 0
        push(new Float32Array(3200).fill(0.1))
        expect(audioSent()).toBeGreaterThan(0)
    })

    it("a socket that throws while sending ends nothing by itself: its close handler does", async () => {
        const { push, session } = await open()
        const socket: any = FakeSocket.last
        socket.send = () => { throw new Error("socket closing") }
        expect(() => push(new Float32Array(3200).fill(0.1))).not.toThrow()
        session.cancel()
    })

    it("the level meter is updated at display rate, not once per audio callback", async () => {
        vi.stubGlobal("WebSocket", FakeSocket) // the hook opens its own socket
        const audio = stubAudio({ worklet: true })
        const hook = renderHook(() => useLiveTranscribe())
        let started: Promise<void> = Promise.resolve()
        act(() => { started = hook.result.current.start() })
        await vi.waitFor(() => expect(FakeSocket.last?.sent.length).toBe(1))
        await FakeSocket.last.serve(ready)
        await act(async () => { await started })
        const node = audio.nodes.find((n: any) => n.port)
        const feed = (amplitude: number) => act(() => { node.port.onmessage({ data: new Float32Array(1600).fill(amplitude) }) })
        feed(0.01) // level 0.06: the first update goes through
        const first = hook.result.current.level
        expect(first).toBeGreaterThan(0)
        feed(0.1) // level 0.6, a few microseconds later: skipped, the meter does not re-render for it
        expect(hook.result.current.level).toBe(first)
        await new Promise((r) => setTimeout(r, 120))
        feed(0.1) // enough time has passed: this one is shown
        expect(hook.result.current.level).toBeGreaterThan(first)
    })
})
