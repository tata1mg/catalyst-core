/* global globalThis */
// Live speech-to-text on the device, with an engine that the app brings (a WebAssembly recogniser, for example). Same
// session shape and callbacks as the Gemini Live route, so useLiveTranscribe({ provider: "device" }) swaps the backend only.
// This file sends the audio nowhere: it opens the microphone and hands 16 kHz samples to the engine, which decides about them.

import { LIVE_RATE, createResampler, openMicrophone } from "./microphone.js"

const CHUNK_SAMPLES = 1600 // 100 ms at 16 kHz
const MAX_WAITING_SECONDS = 120 // audio kept while the engine is still loading
const CATCH_UP_CHUNKS = 10 // one second of it at a time
// A long recording on a slow phone may take the engine a while, so only its silence counts, from when it has loaded.
const FINISH_QUIET_MS = 20_000

// The app owns the engine, so catalyst-ai never imports one. The app registers it once, as for pictures:
//   registerDeviceSpeechEngine(() => import("./speech-engine.js"))
let registered = null
let enginePromise = null
/**
 * Registers the engine that `provider: "device"` uses.
 * @param {(() => Promise<any>) | null} loader Resolves an engine, or a module with one as its default export. `null` clears it.
 */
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
    if (!(globalThis.AudioContext || globalThis.webkitAudioContext)) return { available: false, reason: "This browser has no Web Audio." }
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

/**
 * Starts listening. The microphone opens at once, inside the tap that asked for it, and what is said while the engine still
 * loads is kept and transcribed as soon as it is there. Resolves, and says "listening", once sound arrives.
 * -> { stop(): Promise<string> final text, cancel() }. Callbacks: onPartial(text), onFinal(textSoFar), onLevel(0..1),
 * onProgress({ percent?, status? } | null once loaded), onStatus("connecting"|"listening"|"finishing"|"closed"), onError(Error).
 * @param {any} [options] Destructured here; typed loosely so TypeScript 7 does not narrow callers to the listed defaults.
 */
export async function startDeviceTranscription({ language, onPartial, onFinal, onLevel, onProgress, onStatus, onError, signal, openMic = openMicrophone, load = loadEngine } = {}) {
    if (signal?.aborted) throw aborted()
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
    let stopping = false
    let failure = null
    let closeMic = null
    let convert = null // to 16 kHz, made for the microphone's rate and kept, so that no sample is lost between two pieces
    let news = () => {} // whatever the engine reports while it finishes

    const said = () => [text, partial].filter(Boolean).join(" ").trim()
    const release = () => {
        const close = closeMic
        closeMic = null
        try { close?.() } catch { /* already closed */ }
    }
    // The engine is the app's code. Whatever it does, the microphone has to go off.
    const drop = (opened) => { try { Promise.resolve(opened?.cancel?.()).catch(() => {}) } catch { /* it is gone either way */ } }
    const end = () => {
        over = true
        release()
        waiting.length = 0
        signal?.removeEventListener?.("abort", cancel)
        news()
        onStatus?.("closed")
    }
    const fail = (error) => {
        if (over) return
        failure = error instanceof Error ? error : new Error(String(error))
        abort.abort()
        drop(session)
        end()
        onError?.(failure)
    }
    const cancel = () => {
        if (over) return
        abort.abort()
        drop(session)
        end()
    }
    signal?.addEventListener?.("abort", cancel, { once: true })

    let isCaughtUp = false // the engine has everything said while it loaded, and gets the rest directly
    const push = (chunk) => {
        if (isCaughtUp) {
            try { session.push(chunk) } catch (error) { fail(error) }
            return
        }
        // The oldest words matter most here: someone who talks through a long download keeps the start.
        if (!session && waitingSamples >= MAX_WAITING_SECONDS * LIVE_RATE) return
        waiting.push(chunk)
        waitingSamples += chunk.length
    }
    /** In order, and with pauses: an engine may do its work inside push(), and two minutes in one go would freeze the page. */
    const catchUp = async () => {
        while (waiting.length && !over) {
            for (const chunk of waiting.splice(0, CATCH_UP_CHUNKS)) {
                if (over) return
                session.push(chunk)
            }
            if (waiting.length) await new Promise((next) => setTimeout(next))
        }
        isCaughtUp = true
    }

    const opening = load().then((engine) => over ? null : engine.createSession({
        language,
        signal: abort.signal,
        onPartial: (t) => { if (!over) { partial = t; news(); onPartial?.(t) } },
        onFinal: (t) => { if (!over) { text = t; partial = ""; news(); onFinal?.(t) } },
        onProgress: (p) => { if (!over) { news(); onProgress?.(p) } },
        onError: fail,
    })).then((opened) => {
        if (over) return drop(opened)
        session = opened
        onProgress?.(null)
        return catchUp()
    })
    // Also reported when stop() waits for it, or when nobody does.
    opening.catch(fail)

    try {
        const close = await openMic((samples, rate) => {
            if (over || stopping) return
            let sum = 0
            for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i]
            onLevel?.(Math.min(1, Math.sqrt(sum / (samples.length || 1)) * 6))
            convert ??= createResampler(rate)
            const heard = convert(samples)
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
        }, { onLost: fail, signal: abort.signal })
        closeMic = close
    } catch (error) {
        if (!over) {
            abort.abort()
            drop(session)
            over = true
            signal?.removeEventListener?.("abort", cancel)
        }
        throw failure ?? error
    }
    if (over) {
        // It was cancelled, or the engine failed, while the microphone was opening. Nobody can close it later, so it closes here.
        release()
        throw failure ?? aborted()
    }
    onStatus?.("listening")

    /** The engine's last word. Rejects when it reports nothing at all for FINISH_QUIET_MS. */
    const finish = () => new Promise((resolve, reject) => {
        let timer
        const settle = (then) => (value) => {
            clearTimeout(timer)
            news = () => {}
            then(value)
        }
        news = () => {
            clearTimeout(timer)
            if (over) return settle(resolve)()
            timer = setTimeout(() => settle(reject)(new Error("The speech engine did not finish")), FINISH_QUIET_MS)
        }
        news()
        Promise.resolve().then(() => session.finish()).then(settle(resolve), settle(reject))
    })

    let finishing = null
    return {
        stop() {
            if (finishing) return finishing
            if (over) return Promise.resolve(said())
            stopping = true
            release()
            onStatus?.("finishing")
            if (filled) push(buffer.slice(0, filled))
            filled = 0
            finishing = opening
                .then(() => (over ? undefined : finish()))
                .then((last) => {
                    const all = last == null ? said() : String(last).trim()
                    if (!over) end()
                    return all
                }, (error) => {
                    fail(error)
                    return said()
                })
            return finishing
        },
        cancel,
    }
}

const aborted = () => Object.assign(new Error("Listening was cancelled"), { name: "AbortError" })
