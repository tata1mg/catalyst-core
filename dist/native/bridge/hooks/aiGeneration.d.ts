/** Builds the wrappers over a package getter. Exported for tests; apps use the bound exports below. */
export declare function createGenerationApi(getPkg: () => any): {
    /** POST {basePath}/{provider}/image. Resolves { images: [{ mimeType, data, url }], usage, model, cost, costPartial }. */
    requestImage(args: Record<string, unknown>): Promise<any>;
    /** POST {basePath}/{provider}/speech. Resolves { audio: { mimeType, data, url }, usage, model }. */
    requestSpeech(args: Record<string, unknown>): Promise<any>;
    /** { generate(prompt, overrides), images, loading, error, usage, cancel, reset }. */
    useImageGen(options?: Record<string, unknown>): any;
    /** Registers the on-device image engine once at startup: registerDeviceImageEngine(() => import("web-txt2img")). Then requestImage/useImageGen accept provider "device". */
    registerDeviceImageEngine(loader: (() => Promise<unknown>) | null, options?: {
        wasmPaths?: string;
    }): void;
    /** { available, reason? }: whether on-device image generation can run here (WebGPU + a registered engine). */
    deviceImageSupport(): Promise<{
        available: boolean;
        reason?: string;
    }>;
    /** Frees the on-device image model from GPU/RAM (cached files stay). generate() already does this after each picture unless keepLoaded is set. */
    unloadDeviceImage(): Promise<void>;
    /** Decodes one recorded clip and returns it as 16 kHz mono WAV chunks that each fit an on-device encoder: { chunks: [{ data, startSec, endSec, silent }], durationSec, truncated }. */
    prepareAudioChunks(dataUrl: string, options?: {
        chunkSeconds?: number;
        maxSeconds?: number;
    }): Promise<{
        chunks: {
            data: string;
            startSec: number;
            endSec: number;
            silent: boolean;
        }[];
        durationSec: number;
        truncated: boolean;
    }>;
    /** Live speech-to-text over the Gemini Live API: { start, stop, cancel, state, listening, partial, text, level, seconds, error }. */
    useLiveTranscribe(options?: Record<string, unknown>): any;
    /** { speak(text, overrides), audio, url, loading, error, usage, cancel, reset }. */
    useSpeech(options?: Record<string, unknown>): any;
};
export declare const requestImage: (args: Record<string, unknown>) => Promise<any>;
export declare const requestSpeech: (args: Record<string, unknown>) => Promise<any>;
export declare const useImageGen: (options?: Record<string, unknown>) => any;
export declare const useSpeech: (options?: Record<string, unknown>) => any;
export declare const useLiveTranscribe: (options?: Record<string, unknown>) => any;
export declare const registerDeviceImageEngine: (loader: (() => Promise<unknown>) | null, options?: {
    wasmPaths?: string;
}) => void;
export declare const deviceImageSupport: () => Promise<{
    available: boolean;
    reason?: string;
}>;
export declare const unloadDeviceImage: () => Promise<void>;
export declare const prepareAudioChunks: (dataUrl: string, options?: {
    chunkSeconds?: number;
    maxSeconds?: number;
}) => Promise<{
    chunks: {
        data: string;
        startSec: number;
        endSec: number;
        silent: boolean;
    }[];
    durationSec: number;
    truncated: boolean;
}>;
