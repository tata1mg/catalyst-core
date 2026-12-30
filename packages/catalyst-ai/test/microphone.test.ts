// @vitest-environment jsdom
// The microphone, with a fake of what the browser gives.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const tone = (n: number, rate: number, hz: number) => Float32Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * hz * i) / rate))
const loudness = (x: Float32Array | number[]) => Math.sqrt([...x].reduce((a, v) => a + v * v, 0) / x.length) * Math.SQRT2

let contexts: any[], nodes: any[], tracks: any[], rate: number, isSilent: (n: number) => boolean
const sound = () => new Float32Array(1024).fill(0.01)
class FakeContext {
    state = "suspended"
    sampleRate = rate
    destination = {}
    audioWorklet = { addModule: vi.fn(async () => {}) }
    listeners: Record<string, () => void> = {}
    constructor() { contexts.push(this) }
    resume = vi.fn(async () => { this.state = "running" })
    suspend = vi.fn(async () => { this.state = "suspended" })
    close = vi.fn(async () => { this.state = "closed" })
    addEventListener = (name: string, f: () => void) => { this.listeners[name] = f }
    removeEventListener = (name: string) => { delete this.listeners[name] }
    createMediaStreamSource = () => ({ connect: vi.fn(), disconnect: vi.fn() })
}
class FakeNode {
    port: any = { onmessage: null }
    disconnect = vi.fn()
    constructor() { nodes.push(this) }
    connect() { const n = nodes.length; if (!isSilent(n)) queueMicrotask(() => this.say(sound())) }
    say(samples: Float32Array) { this.port.onmessage?.({ data: samples }) }
}
const open = async (...args: any[]) => (await import("../src/microphone.js")).openMicrophone(...(args as [any, any]))

beforeEach(() => {
    vi.resetModules()
    ;[contexts, nodes, tracks, rate, isSilent] = [[], [], [], 48000, () => false]
    vi.stubGlobal("AudioContext", FakeContext)
    vi.stubGlobal("AudioWorkletNode", FakeNode)
    // Only these two: the test runner needs the rest of URL.
    Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} })
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: vi.fn(async () => {
        const track: any = { stop: vi.fn(), on: {}, addEventListener: (n: string, f: () => void) => { track.on[n] = f }, removeEventListener: (n: string) => { delete track.on[n] } }
        tracks.push(track)
        return { getTracks: () => [track] }
    }) } })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe("openMicrophone", () => {
    it("keeps one context for all recordings, at the device's own rate, asleep in between", async () => {
        for (let i = 0; i < 3; i++) {
            const heard: number[] = []
            const close = await open((s: Float32Array, r: number) => { heard.push(s.length); expect(r).toBe(16000) })
            expect(contexts[0].state).toBe("running")
            close()
            close()
            expect(contexts[0].state).toBe("suspended")
            expect(tracks[i].stop).toHaveBeenCalledTimes(1)
            nodes[i].say(sound())
            expect(heard).toHaveLength(1)
        }
        expect(contexts).toHaveLength(1)
        expect(contexts[0].audioWorklet.addModule).toHaveBeenCalledTimes(1)
    })

    it("wakes the context before it waits for anything, because sound may only start within a tap", async () => {
        const opening = open(() => {})
        await vi.waitFor(() => expect(contexts).toHaveLength(1))
        expect(contexts[0].resume.mock.invocationCallOrder[0]).toBeLessThan((globalThis.navigator as any).mediaDevices.getUserMedia.mock.invocationCallOrder[0])
        ;(await opening)()
    })

    it("is open only once sound arrives", async () => {
        isSilent = () => true
        let isOpen = false
        const opening = open(() => {}).then((close) => { isOpen = true; return close })
        await vi.waitFor(() => expect(nodes).toHaveLength(1))
        await new Promise((r) => setTimeout(r, 20))
        expect(isOpen).toBe(false)
        // What WebKit gives until the microphone is on.
        nodes[0].say(new Float32Array(1024))
        await new Promise((r) => setTimeout(r, 20))
        expect(isOpen).toBe(false)
        nodes[0].say(sound())
        ;(await opening)()
    })

    it.each([["nothing", false], ["only zeros", true]])("opens it all afresh when it gives %s, and says so when that is silent too", async (_, isZeros) => {
        vi.useFakeTimers()
        const { getUserMedia } = (globalThis.navigator as any).mediaDevices
        isSilent = (n) => n === 1
        const heard = vi.fn()
        const opening = open(heard)
        await vi.advanceTimersByTimeAsync(100)
        if (isZeros) nodes[0].say(new Float32Array(1024))
        expect(heard).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(2600)
        const close = await opening
        expect([contexts.length, contexts[0].state, contexts[1].state]).toEqual([2, "closed", "running"])
        expect(tracks[0].stop).toHaveBeenCalled()
        expect(getUserMedia.mock.calls.map(([o]: any) => o.audio.echoCancellation)).toEqual([true, false])
        expect(heard).toHaveBeenCalled()
        close()
        isSilent = () => true
        const failing = expect(open(() => {})).rejects.toThrow("gives no sound")
        await vi.advanceTimersByTimeAsync(5200)
        await failing
        expect(tracks.every((t) => t.stop.mock.calls.length)).toBe(true)
        // The next one starts with nothing of that.
        isSilent = () => false
        ;(await open(() => {}))()
    })

    it("stays awake when the next recording begins while it falls asleep", async () => {
        const close = await open(() => {})
        let asleep = () => {}
        contexts[0].suspend = vi.fn(() => new Promise<void>((done) => { asleep = () => { contexts[0].state = "suspended"; contexts[0].listeners.statechange(); done() } }))
        close()
        const again = await open(() => {})
        asleep()
        expect(contexts[0].state).toBe("running")
        again()
        asleep()
        expect(contexts[0].state).toBe("suspended")
    })

    it("lets go at once when it is given up while it opens, and leaves the next recording alone", async () => {
        isSilent = (n) => n === 1
        const giveUp = new AbortController()
        const first = expect(open(() => {}, { signal: giveUp.signal })).rejects.toThrow("cancelled")
        await vi.waitFor(() => expect(nodes).toHaveLength(1))
        const next = open(() => {})
        giveUp.abort()
        await first
        expect(tracks[0].stop).toHaveBeenCalled()
        const close = await next
        expect(contexts[0].state).toBe("running")
        close()
        expect(contexts[0].state).toBe("suspended")
    })

    it("goes on after an interruption, and tells when the microphone is taken away", async () => {
        const onLost = vi.fn()
        const close = await open(() => {}, { onLost })
        contexts[0].state = "interrupted"
        contexts[0].listeners.statechange()
        expect(contexts[0].state).toBe("running")
        const { ended } = tracks[0].on
        ended()
        expect(onLost).toHaveBeenCalledTimes(1)
        close()
        ended()
        expect(onLost).toHaveBeenCalledTimes(1)
    })
})

describe("createResampler", () => {
    it.each([48000, 44100, 24000, 8000])("from %i keeps speech, drops what 16 kHz can't hold, and loses nothing between pieces", async (from) => {
        const { createResampler } = await import("../src/microphone.js")
        const run = (hz: number, piece: number) => {
            const convert = createResampler(from), all = tone(from, from, hz), out: number[] = []
            for (let i = 0; i < all.length; i += piece) out.push(...convert(all.subarray(i, i + piece)))
            return out
        }
        const whole = run(1000, from)
        expect(Math.abs(whole.length - 16000)).toBeLessThan(20)
        expect(loudness(whole.slice(100, -100))).toBeCloseTo(1, 1)
        // In pieces it gives the same samples as in one go.
        const pieces = run(1000, 1024)
        expect(pieces).toHaveLength(whole.length)
        expect(Math.max(...pieces.map((v, i) => Math.abs(v - whole[i])))).toBeLessThan(1e-5)
        if (from > 20000) expect(loudness(run(10000, 1024).slice(100, -100))).toBeLessThan(0.02)
    })
})
