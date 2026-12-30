import type { RouteDecision } from "./aiRouter.js";
/**
 * idle -> running -> done | error; "listening" while listen() is taking the microphone; "needs-consent" / "denied" when
 * the router would not run the call as configured.
 */
export type TranscribeStatus = "idle" | "listening" | "running" | "needs-consent" | "denied" | "error" | "done";
/** What heard the voice in listen(): the phone's own recogniser, or a recording sent to the routed model. */
export type TranscribeEngine = "platform-speech" | "recorder";
export interface TranscribeConsent {
    /** Allow this one call to leave the device. */
    cloud?: boolean;
    /** Allow the in-browser model to start its large download. */
    download?: boolean;
}
/** A recording as a data URL, or a File/Blob (a voice note picked from disk, a MediaRecorder result). */
export type AudioSource = string | Blob;
export interface UseTranscribeOptions {
    /** What to ask the model. Speech-to-text models ignore it; Gemma-class models follow it. */
    instructions?: string;
    /**
     * Longest piece sent to the model in one call, in seconds. A longer recording is cut into pieces at quiet moments
     * and the transcripts are joined. Default 28 (the on-device encoders take 30). `null` sends the recording whole,
     * which is right for a cloud model that takes long audio. Whole-recording mode does NOT decode the clip, so it is not
     * limited by `maxSeconds`, and `durationSec` stays 0 and `truncated` false in its result (the length is not measured).
     */
    chunkSeconds?: number | null;
    /** Longest recording accepted, in seconds. Longer audio is cut there and `truncated` is true. Default 120. Not applied when `chunkSeconds` is `null` (the clip is sent whole, undecoded). */
    maxSeconds?: number;
    /** Skip pieces with no speech in them (a speech model tends to invent text on silence). Default true. */
    skipSilence?: boolean;
    /** Free the on-device model from GPU/RAM when a transcription ends (the download stays cached). Default true. */
    unloadWhenDone?: boolean;
    /** BCP 47 tag for the phone's recogniser in listen(). Default "en-US". */
    language?: string;
    /** Passed to useAI. `provider` defaults to "auto" (see AI_CONFIG.routing); `routing` overrides the policy. */
    [aiOption: string]: unknown;
}
export interface TranscribeProgress {
    /** The piece being transcribed, counting from 1. */
    chunk: number;
    of: number;
}
export interface TranscribeResult {
    text: string;
    /** Length of the recording that was transcribed, in seconds. */
    durationSec: number;
    /** True when the recording was longer than `maxSeconds` and the rest was not transcribed. */
    truncated: boolean;
    /** Pieces transcribed / pieces skipped as silent. */
    chunks: number;
    skipped: number;
    /** Set by listen(): which engine heard the voice. */
    engine?: TranscribeEngine;
}
export interface UseTranscribeResult {
    /** Transcribe a recording; resolves with the result, or null when it did not complete (see `status`). */
    transcribe: (source: AudioSource) => Promise<TranscribeResult | null>;
    /**
     * Listen to the microphone and resolve with the transcript when the speaker pauses (or stopListening() is called).
     * With provider "auto" the router picks the engine: on iOS and Android the phone's own recogniser (on-device, streams
     * partial text, no model to load) when the shell supports it, otherwise a recording sent to the routed model. If the
     * recogniser fails to start because it is not available, the call is decided again without it, so voice only goes where
     * the routing policy allows. Stops at "needs-consent" / "denied" like transcribe(). Resolves null when it did not finish.
     */
    listen: (consent?: TranscribeConsent) => Promise<TranscribeResult | null>;
    /** Ends the listening session; the final text still arrives. */
    stopListening: () => void;
    /** True while listen() has the microphone. */
    listening: boolean;
    /** Text heard so far in the current listen() (the phone's recogniser streams it; a recording has none until it ends). */
    partial: string;
    /** 0..1 loudness while a recording is being made; 0 for the phone's recogniser, which does not report it. */
    level: number;
    /** Which engine the current or last listen() uses. */
    engine: TranscribeEngine | null;
    /** Whether the phone's recogniser can be used here: null until the shell answers, false in a browser. */
    platformSpeech: boolean | null;
    /** After status "needs-consent": allow what the router asked for and run the same recording (or listen) again. */
    approve: (consent: TranscribeConsent) => Promise<TranscribeResult | null>;
    /** The transcript so far, growing piece by piece while a long recording runs. */
    text: string;
    result: TranscribeResult | null;
    status: TranscribeStatus;
    loading: boolean;
    error: Error | null;
    progress: TranscribeProgress | null;
    /** Why the router picked its model, or why it would not run (auto routing only). */
    route: RouteDecision | null;
    truncated: boolean;
    /** State of the on-device model behind the call (downloading, loading, ready). */
    model: {
        ready: boolean;
        downloadProgress: {
            file?: string;
            percent?: number;
            status?: string;
        } | null;
        downloadPaused: boolean;
        downloadPauseReason: string | null;
    };
    /** The error of the latest transcription, read right away (state is not updated until the next render). */
    lastError: () => Error | null;
    /** Stop a running transcription and forget the result. */
    cancel: () => void;
    clear: () => void;
}
export declare class TranscribeError extends Error {
    readonly code: "TRANSCRIBE_SOURCE" | "TRANSCRIBE_DECODE" | "TRANSCRIBE_UNAVAILABLE" | "TRANSCRIBE_SPEECH" | "TRANSCRIBE_NO_SPEECH";
    constructor(message: string, code: "TRANSCRIBE_SOURCE" | "TRANSCRIBE_DECODE" | "TRANSCRIBE_UNAVAILABLE" | "TRANSCRIBE_SPEECH" | "TRANSCRIBE_NO_SPEECH");
}
/**
 * Speech to text, on the device when it can.
 *
 *   const { transcribe, text, status, progress } = useTranscribe()
 *   const mic = useMicrophone({ onRecorded: (clip) => transcribe(clip) })
 *
 * A recording longer than the on-device encoders take (30 s) is decoded once, cut into pieces at quiet moments,
 * transcribed one after another on the same engine, and joined. With provider "auto" nothing leaves the device unless
 * the routing policy says so: by default audio is never sent to a cloud model, and a call that needs consent stops at
 * status "needs-consent" until `approve()` is called, which applies to every piece of the recording.
 */
export declare function useTranscribe(options?: UseTranscribeOptions): UseTranscribeResult;
