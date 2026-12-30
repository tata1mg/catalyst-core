import { ERROR_CODES as SHARED_ERROR_CODES, createError } from "../../../errors/index.js"
// image.generate / speech.synthesize for apps, which reach catalyst-ai only through catalyst-core/hooks.
// Same guarded, client-only load of catalyst-ai as useAI (see the note there on SSR and __CATALYST_PACKAGES__).
// The wrappers add nothing to the contract: they forward to catalyst-ai's requestImage/useImageGen/requestSpeech/
// useSpeech and fail with a clear message when the installed catalyst-ai is too old or AI support is compiled out.

declare const __CATALYST_PACKAGES__: { ai?: boolean } | undefined

const loadPackage = (): any =>
    typeof window !== "undefined" && (typeof __CATALYST_PACKAGES__ === "undefined" || __CATALYST_PACKAGES__?.ai)
        ? (() => {
              try {
                  return require(/* webpackIgnore: true */ "catalyst-ai")
              } catch (_) {
                  return null
              }
          })()
        : null

const _pkg = loadPackage()

// Two different problems, two different instructions: the package is not there at all (install it), or it is there but too old / compiled out.
const missing = (name: string, getPkg: () => any = () => _pkg) =>
    getPkg()
        ? new Error(`${name} needs a catalyst-ai version that provides it (and AI support enabled in this build). Update catalyst-ai.`)
        : createError(SHARED_ERROR_CODES.AI_PACKAGE_NOT_INSTALLED, { message: `${name} requires catalyst-ai, which is not installed. Run: npm install catalyst-ai` })

/** Builds the wrappers over a package getter. Exported for tests; apps use the bound exports below. */
export function createGenerationApi(getPkg: () => any) {
    const idle = (name: string, extra: Record<string, unknown>) => {
        const fail = async () => ({ ...extra, error: missing(name, getPkg).message })
        return { loading: false, error: null, usage: null, generate: fail, speak: fail, cancel() {}, reset() {} }
    }
    return {
        /** POST {basePath}/{provider}/image. Resolves { images: [{ mimeType, data, url }], usage, model, cost, costPartial }. */
        async requestImage(args: Record<string, unknown>) {
            const pkg = getPkg()
            if (!pkg?.requestImage) throw missing("requestImage", getPkg)
            return pkg.requestImage(args)
        },
        /** POST {basePath}/{provider}/speech. Resolves { audio: { mimeType, data, url }, usage, model }. */
        async requestSpeech(args: Record<string, unknown>) {
            const pkg = getPkg()
            if (!pkg?.requestSpeech) throw missing("requestSpeech", getPkg)
            return pkg.requestSpeech(args)
        },
        /** { generate(prompt, overrides), images, loading, error, usage, cancel, reset }. */
        useImageGen(options: Record<string, unknown> = {}): any {
            const pkg = getPkg()
            // Stable for the life of the page (the package either loaded or did not), so hook order never changes.
            return pkg?.useImageGen ? pkg.useImageGen(options) : { ...idle("useImageGen", { images: [] }), images: [] }
        },
        /** Registers the on-device image engine once at startup: registerDeviceImageEngine(() => import("web-txt2img")). Then requestImage/useImageGen accept provider "device". */
        registerDeviceImageEngine(loader: (() => Promise<unknown>) | null, options: { wasmPaths?: string } = {}) {
            getPkg()?.registerDeviceImageEngine?.(loader, options)
        },
        /** { available, reason? }: whether on-device image generation can run here (WebGPU + a registered engine). */
        async deviceImageSupport(): Promise<{ available: boolean; reason?: string }> {
            const pkg = getPkg()
            return pkg?.deviceImageSupport ? pkg.deviceImageSupport() : { available: false, reason: missing("deviceImageSupport", getPkg).message }
        },
        /** Frees the on-device image model from GPU/RAM (cached files stay). generate() already does this after each picture unless keepLoaded is set. */
        async unloadDeviceImage(): Promise<void> {
            await getPkg()?.unloadDeviceImage?.()
        },
        /** Registers the app's on-device speech engine once at startup: registerDeviceSpeechEngine(() => import("./speech-engine.js")). Then useLiveTranscribe accepts provider "device". */
        registerDeviceSpeechEngine(loader: (() => Promise<unknown>) | null) {
            getPkg()?.registerDeviceSpeechEngine?.(loader)
        },
        /** { available, reason? }: whether live speech-to-text on the device can run here (a registered engine and a microphone). */
        async deviceSpeechSupport(): Promise<{ available: boolean; reason?: string }> {
            const pkg = getPkg()
            return pkg?.deviceSpeechSupport ? pkg.deviceSpeechSupport() : { available: false, reason: missing("deviceSpeechSupport", getPkg).message }
        },
        /** Loads the speech engine before anyone speaks. Resolves false when it could not; never rejects. */
        async prepareDeviceSpeech(options: Record<string, unknown> = {}): Promise<boolean> {
            return (await getPkg()?.prepareDeviceSpeech?.(options)) ?? false
        },
        /** Decodes one recorded clip and returns it as 16 kHz mono WAV chunks that each fit an on-device encoder: { chunks: [{ data, startSec, endSec, silent }], durationSec, truncated }. */
        async prepareAudioChunks(dataUrl: string, options: { chunkSeconds?: number; maxSeconds?: number } = {}): Promise<{ chunks: { data: string; startSec: number; endSec: number; silent: boolean }[]; durationSec: number; truncated: boolean }> {
            const pkg = getPkg()
            if (!pkg?.prepareAudioChunks) throw missing("prepareAudioChunks", getPkg)
            return pkg.prepareAudioChunks(dataUrl, options)
        },
        /** Live speech-to-text over the Gemini Live API, or with provider "device" in the app's own engine: { start, stop, cancel, state, listening, partial, text, level, seconds, progress, error }. */
        useLiveTranscribe(options: Record<string, unknown> = {}): any {
            const pkg = getPkg()
            // A catalyst-ai from before the engines ignores `provider`, and would stream the microphone to Gemini instead.
            const isTooOld = options.provider === "device" && !pkg?.registerDeviceSpeechEngine
            return pkg?.useLiveTranscribe && !isTooOld
                ? pkg.useLiveTranscribe(options)
                : { ...idle("useLiveTranscribe", {}), state: "idle", listening: false, partial: "", text: "", level: 0, seconds: 0, progress: null, error: missing(isTooOld ? 'useLiveTranscribe({ provider: "device" })' : "useLiveTranscribe", getPkg).message, start: async () => {}, stop: async () => "" }
        },
        /** { speak(text, overrides), audio, url, loading, error, usage, cancel, reset }. */
        useSpeech(options: Record<string, unknown> = {}): any {
            const pkg = getPkg()
            return pkg?.useSpeech ? pkg.useSpeech(options) : { ...idle("useSpeech", { audio: null }), audio: null, url: null }
        },
    }
}

const api = createGenerationApi(() => _pkg)
export const requestImage = api.requestImage
export const requestSpeech = api.requestSpeech
export const useImageGen = api.useImageGen
export const useSpeech = api.useSpeech
export const useLiveTranscribe = api.useLiveTranscribe
export const registerDeviceImageEngine = api.registerDeviceImageEngine
export const registerDeviceSpeechEngine = api.registerDeviceSpeechEngine
export const deviceSpeechSupport = api.deviceSpeechSupport
export const prepareDeviceSpeech = api.prepareDeviceSpeech
export const deviceImageSupport = api.deviceImageSupport
export const unloadDeviceImage = api.unloadDeviceImage
export const prepareAudioChunks = api.prepareAudioChunks
