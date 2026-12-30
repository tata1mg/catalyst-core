// Live speech-to-text on the device, with an engine that the app brings (a WebAssembly recogniser, for example). Same
// session shape and callbacks as the Gemini Live route, so useLiveTranscribe({ provider: "device" }) swaps the backend only.
// The audio never leaves the page: this file opens the microphone and hands 16 kHz samples to the engine.

import { LIVE_RATE, openMicrophone } from "./microphone.js"

const CHUNK_SAMPLES = 1600 // 100 ms at 16 kHz
const MAX_WAITING_SECONDS = 120 // audio kept while the engine is still loading

// The app owns the engine, so catalyst-ai never imports one. The app registers it once, as for pictures:
//   registerDeviceSpeechEngine(() => import("./speech-engine.js"))
let registered = null
let enginePromise = null
export function registerDeviceSpeechEngine(loader) {
    registered = typeof loader === "function" ? loader : null
    enginePromise = null
}

const loadEngine = () => {
    if (!registered) return Promise.reject(new Error("No on-device speech engine registered. Call registerDeviceSpeechEngine(() => import(\"./speech-engine.js\")) once at startup."))
    // A load that fails (offline, a lost chunk) is not remembered, so the next start() tries again.
    return (enginePromise ??= Promise.resolve().then(registered).then((module) => {
        const engine = typeof module?.createSession === "function" ? module : module?.default
        if (typeof engine?.createSession !== "function") throw new Error("The speech engine must export createSession()")
        return engine
    }).catch((error) => {
        enginePromise = null
        throw error
    }))
}

/** Whether useLiveTranscribe({ provider: "device" }) can run here: { available, reason? }. Loads nothing. */
export async function deviceSpeechSupport() {
    if (!registered) return { available: false, reason: "No on-device speech engine registered (registerDeviceSpeechEngine)." }
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) return { available: false, reason: "This page cannot use the microphone (it needs https or localhost)." }
    if (typeof WebAssembly === "undefined") return { available: false, reason: "This browser has no WebAssembly." }
    return { available: true }
}

/** Loads the engine's code, and what it wants to have ready, before anyone speaks. Never throws. */
export async function prepareDeviceSpeech(options = {}) {
    try {
        const engine = await loadEngine()
        await engine.prepare?.(options)
        return true
    } catch {
        return false
    }
}

/** Mono samples at any rate -> 16 kHz (linear). */
export function resample(samples, rate) {
    if (rate === LIVE_RATE) return samples
    const ratio = rate / LIVE_RATE
    const out = new Float32Array(Math.floor(samples.length / ratio))
    for (let i = 0; i < out.length; i++) {
        const at = i * ratio
        const index = Math.floor(at)
        const next = Math.min(index + 1, samples.length - 1)
        out[i] = samples[index] * (1 - (at - index)) + samples[next] * (at - index)
    }
    return out
}

/**
 * Starts listening. The microphone opens at once, inside the tap that asked for it, and what is said while the engine still
 * loads is kept and transcribed as soon as it is there. Resolves, and says "listening", once sound arrives.
 * -> { stop(): Promise<string> final text, cancel() }. Callbacks: onPartial(text), onFinal(textSoFar), onLevel(0..1),
 * onProgress({ percent?, status? } | null once loaded), onStatus("connecting"|"listening"|"finishing"|"closed"), onError(Error).
 * @param {any} [options] Destructured here; typed loosely so TypeScript 7 does not narrow callers to the listed defaults.
 */
export async function startDeviceTranscription({ language, onPartial, onFinal, onLevel, onProgress, onStatus, onError, signal, openMic = openMicrophone, load = loadEngine } = {}) {
    onStatus?.("connecting")
    const abort = new AbortController()
    const waiting = []
    let waitingSamples = 0
    let buffer = new Float32Array(CHUNK_SAMPLES)
    let filled = 0
    let session = null
    let text = ""
    let partial = ""
    let over = false
    let closeMic = null

    const release = () => {
        const close = closeMic
        closeMic = null
        try { close?.() } catch { /* already closed */ }
    }
    const end = () => {
        over = true
        release()
        waiting.length = 0
        onStatus?.("closed")
    }
    const fail = (error) => {
        if (over) return
        session?.cancel?.()
        end()
        onError?.(error instanceof Error ? error : new Error(String(error)))
    }
    const push = (chunk) => {
        if (session) {
            try { session.push(chunk) } catch (error) { fail(error) }
            return
        }
        // The oldest words matter most here: someone who talks through a long download keeps the start.
        if (waitingSamples >= MAX_WAITING_SECONDS * LIVE_RATE) return
        waiting.push(chunk)
        waitingSamples += chunk.length
    }

    const opening = load().then((engine) => engine.createSession({
        language,
        signal: abort.signal,
        onPartial: (t) => { if (!over) { partial = t; onPartial?.(t) } },
        onFinal: (t) => { if (!over) { text = t; partial = ""; onFinal?.(t) } },
        onProgress: (p) => { if (!over) onProgress?.(p) },
        onError: fail,
    })).then((opened) => {
        if (over) return void opened.cancel?.()
        session = opened
        onProgress?.(null)
        for (const chunk of waiting.splice(0)) if (!over) push(chunk)
    })
    // Also reported when stop() waits for it, or when nobody does.
    opening.catch(fail)

    try {
        closeMic = await openMic((samples, rate) => {
            if (over) return
            let sum = 0
            for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i]
            onLevel?.(Math.min(1, Math.sqrt(sum / (samples.length || 1)) * 6))
            const heard = resample(samples, rate)
            for (let at = 0; at < heard.length;) {
                const n = Math.min(heard.length - at, CHUNK_SAMPLES - filled)
                buffer.set(heard.subarray(at, at + n), filled)
                filled += n
                at += n
                if (filled === CHUNK_SAMPLES) {
                    const chunk = buffer
                    buffer = new Float32Array(CHUNK_SAMPLES)
                    filled = 0
                    push(chunk)
                }
            }
        }, { onLost: fail })
    } catch (error) {
        over = true
        abort.abort()
        session?.cancel?.()
        throw error
    }
    if (over) {
        // The engine failed while the microphone was opening: it has been reported, and the microphone is released here.
        release()
        throw new Error("The speech engine could not start")
    }

    const cancel = () => {
        if (over) return
        abort.abort()
        session?.cancel?.()
        end()
    }
    signal?.addEventListener?.("abort", cancel, { once: true })
    onStatus?.("listening")

    let finishing = null
    return {
        stop() {
            if (finishing) return finishing
            if (over) return Promise.resolve((text || partial).trim())
            release()
            onStatus?.("finishing")
            if (filled) push(buffer.slice(0, filled))
            filled = 0
            finishing = opening
                .then(() => (over ? undefined : session.finish()))
                .then((last) => {
                    const said = String(last ?? (text || partial)).trim()
                    if (!over) end()
                    return said
                }, (error) => {
                    fail(error)
                    return (text || partial).trim()
                })
            return finishing
        },
        cancel,
    }
}
