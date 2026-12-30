import type { SpeechSupportReply } from "./speechBus.js";
export type SpeechState = "idle" | "starting" | "listening";
/** What the shell reports for a language: can it recognise it without leaving the device. */
export type SpeechSupport = SpeechSupportReply;
export interface UseSpeechRecognitionOptions {
    /** BCP 47 tag, default "en-US". */
    language?: string;
    /** Called with the final text when a session ends. */
    onFinal?: (text: string) => void;
    /** Called with the shell's error code (NO_SPEECH, ON_DEVICE_UNAVAILABLE, PERMISSION_DENIED, ...) when a session fails. */
    onError?: (code: string) => void;
    /** Called with each partial text while listening (before onFinal). */
    onPartial?: (text: string) => void;
    /** Called when a session ends with its final text, which is empty when nothing was recognised (onFinal skips that). */
    onEnd?: (text: string) => void;
}
/** What start() reports: the request went to the shell, or why it could not (the same codes as `errorCode`). */
export interface SpeechStartResult {
    started: boolean;
    code?: string;
}
export interface UseSpeechRecognitionResult {
    /** Starts listening. Asks for the microphone first; the recognizer ends by itself after a pause. */
    start: () => Promise<SpeechStartResult>;
    /** Ends the session; the final text for what was heard then arrives. */
    stop: () => void;
    /** Ends the session and drops what was heard. */
    cancel: () => void;
    state: SpeechState;
    listening: boolean;
    /** Text heard so far in the current session. */
    partial: string;
    /** The final text of the last session. */
    text: string;
    /** Not reported by the platform recognizers yet; always 0. Kept so the shape matches useLiveTranscribe. */
    level: number;
    seconds: number;
    error: string | null;
    /** The shell's code for `error` (e.g. NO_SPEECH), or null. */
    errorCode: string | null;
    /** null until the shell has answered; false in a browser, in an app without the command, or when the language cannot be recognised on the device. */
    supported: boolean | null;
    support: SpeechSupport | null;
}
export declare const SPEECH_ERROR_TEXT: Record<string, (language: string) => string>;
/**
 * Speech to text by the phone's own recogniser (Android `SpeechRecognizer`, iOS `SFSpeechRecognizer`). Inside the app
 * only: in a browser `supported` is false and `start()` refuses with `UNSUPPORTED`.
 *
 * - `supported` is `null` until the shell has answered whether the language can be recognised on the device.
 * - `start()` asks for the microphone first, then starts. It resolves `{ started: true }`, or `{ started: false, code }`
 *   (`BUSY`, `PERMISSION_DENIED`, `ON_DEVICE_UNAVAILABLE`, ...). If you `cancel()`, `stop()` or unmount while the
 *   permission prompt is open, the late answer starts nothing and the code is `CANCELLED`.
 * - Recognition never leaves the device; with no on-device model for the language the shell answers `ON_DEVICE_UNAVAILABLE`.
 * - `stop()` ends the session and the final text still arrives; `cancel()` ends it and drops what was heard.
 *
 * Most callers want `useTranscribe().listen()`, which routes to this engine (or a recording) by policy.
 */
export declare function useSpeechRecognition(options?: UseSpeechRecognitionOptions): UseSpeechRecognitionResult;
