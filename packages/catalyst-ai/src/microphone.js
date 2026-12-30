/* global globalThis */
// The microphone as 16 kHz mono samples, for speech recognition.
//
// One AudioContext serves every recording of a page. Opening a new one each time can take seconds in WebKit, and what is said
// until then is lost. It runs at the device's own rate: WebKit can lose samples when a context asks for 16 kHz
// (https://bugs.webkit.org/show_bug.cgi?id=251350), so the conversion happens here.

export const LIVE_RATE = 16000
const FIRST_SOUND_MS = 1500 // a microphone that is on gives samples within a few hundred milliseconds, also in a silent room

const WORKLET = `class P extends AudioWorkletProcessor{constructor(){super();this.b=new Float32Array(1024);this.n=0}
process(i){const c=i[0]&&i[0][0];if(c)for(let k=0;k<c.length;k++){this.b[this.n++]=c[k];if(this.n===1024){this.port.postMessage(this.b);this.b=new Float32Array(1024);this.n=0}}return true}}
registerProcessor("pcm-capture",P)`

/** With the browser's cleanup, which also evens out how loud people are. In Safari on a Mac, plain sound came in about fifty times quieter and with parts missing. */
export const CLEANED = { echoCancellation: true, noiseSuppression: true, channelCount: 1 }

const gcd = (a, b) => (b ? gcd(b, a % b) : a)

/** -> a function that turns consecutive pieces at `rate` into 16 kHz, without what 16 kHz can't hold (which would sound as hiss over the speech). */
export function createResampler(rate, to = LIVE_RATE) {
    if (rate === to) return (samples) => samples
    const g = gcd(rate, to)
    const [up, down] = [to / g, rate / g]
    const cutoff = (0.46 * Math.min(rate, to)) / rate // in cycles per input sample
    const half = Math.ceil(6 / cutoff / 2)
    const width = 2 * half
    // One filter for each position between two input samples that an output sample can fall on.
    const filters = Array.from({ length: up }, (_, phase) => {
        const filter = new Float32Array(width)
        let sum = 0
        for (let i = 0; i < width; i++) {
            const x = i - half + 1 - phase / up
            const sinc = x === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * x) / (Math.PI * x)
            filter[i] = sinc * (0.5 + 0.5 * Math.cos((Math.PI * x) / half))
            sum += filter[i]
        }
        return filter.map((v) => v / sum)
    })
    let kept = new Float32Array(half - 1) // the end of the last piece, which the next output samples still need
    let at = 0 // of the next output sample, in 1/up input samples from the start of `kept` + half - 1
    return (samples) => {
        const all = new Float32Array(kept.length + samples.length)
        all.set(kept)
        all.set(samples, kept.length)
        const out = []
        for (;;) {
            const start = Math.floor(at / up)
            if (start + width > all.length) break
            const filter = filters[at % up]
            let v = 0
            for (let i = 0; i < width; i++) v += all[start + i] * filter[i]
            out.push(v)
            at += down
        }
        const used = Math.min(all.length, Math.floor(at / up))
        kept = all.slice(used)
        at -= used * up
        return Float32Array.from(out)
    }
}

let shared = null // { context, ready } of this page

function audioContext() {
    if (shared && shared.context.state !== "closed") return shared
    const Context = globalThis.AudioContext || globalThis.webkitAudioContext
    const context = new Context()
    const url = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }))
    const ready = context.audioWorklet ? context.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url)) : Promise.resolve()
    ready.catch(() => {})
    return (shared = { context, ready })
}

function discard() {
    const old = shared
    shared = null
    try { old?.context.close?.()?.catch?.(() => {}) } catch { /* closed already */ }
}

const wake = (context) => { if (context.state !== "running") { try { context.resume?.()?.catch?.(() => {}) } catch { /* it says so by giving no sound */ } } }

/**
 * Opens the microphone. Call it inside the tap. Resolves once sound arrives, so that nobody is told to speak too early.
 * -> a function that releases it. `onSamples(samples, 16000)`; `onLost(error)` when the device takes the microphone away.
 */
export async function openMicrophone(onSamples, { audio = CLEANED, onLost } = {}) {
    // Before the first await: a browser starts sound only within the tap.
    wake(audioContext().context)
    const media = await navigator.mediaDevices.getUserMedia({ audio })
    const [track] = media.getTracks()
    let disconnect = () => {}
    try {
        for (let tries = 1; ; tries++) {
            disconnect = await listen(media, onSamples).catch((error) => {
                // A context can stay silent for good, after a call for example. A new one may not.
                discard()
                if (tries === 2) throw error
                return null
            })
            if (disconnect) break
        }
    } catch (error) {
        media.getTracks().forEach((t) => t.stop())
        throw error
    }
    let isOpen = true
    const { context } = shared
    const keepAwake = () => isOpen && wake(context)
    context.addEventListener?.("statechange", keepAwake)
    const lost = () => isOpen && onLost?.(new Error("The microphone was taken away"))
    track?.addEventListener?.("ended", lost)
    return () => {
        if (!isOpen) return
        isOpen = false
        context.removeEventListener?.("statechange", keepAwake)
        track?.removeEventListener?.("ended", lost)
        disconnect()
        media.getTracks().forEach((t) => t.stop())
        // Kept for the next time, and asleep until then.
        try { context.suspend?.()?.catch?.(() => {}) } catch { /* closed already */ }
    }
}

/** Resolves when the first samples are there. -> a function that disconnects. */
async function listen(media, onSamples) {
    const { context, ready } = audioContext()
    await ready
    wake(context)
    const source = context.createMediaStreamSource(media)
    const convert = createResampler(context.sampleRate)
    let node, heard
    const first = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("The microphone gives no sound")), FIRST_SOUND_MS)
        heard = (samples) => {
            clearTimeout(timer)
            resolve()
            const out = convert(samples)
            if (out.length) onSamples(out, LIVE_RATE)
        }
    })
    if (context.audioWorklet) {
        node = new AudioWorkletNode(context, "pcm-capture")
        node.port.onmessage = (e) => heard(e.data)
    } else {
        node = context.createScriptProcessor(4096, 1, 1)
        node.onaudioprocess = (e) => heard(new Float32Array(e.inputBuffer.getChannelData(0)))
    }
    source.connect(node)
    node.connect(context.destination) // some browsers only run the node when connected; it outputs silence
    const disconnect = () => {
        heard = () => {}
        if (node.port) node.port.onmessage = null
        node.disconnect()
        source.disconnect()
    }
    try {
        await first
    } catch (error) {
        disconnect()
        throw error
    }
    return disconnect
}
