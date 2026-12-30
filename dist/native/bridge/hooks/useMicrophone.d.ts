export interface UseMicrophoneOptions {
    /** Called with the finished clip as a data URL, e.g. "data:audio/webm;codecs=opus;base64,...". */
    onRecorded?: (dataUrl: string, info: {
        seconds: number;
    }) => void;
    /** Stop when the speaker pauses. Default true. */
    autoStop?: boolean;
    /** Quiet time after speech that ends the recording, in ms. Default 2000. */
    silenceMs?: number;
    /** Longest recording, in seconds. Default 120 (what useTranscribe accepts in one go). */
    maxSeconds?: number;
    /** Called with the reason when a recording fails or ends with no speech (the same text as `error`). */
    onError?: (message: string) => void;
}
/** What start() reports: recording began, or why it could not (the same text as `error`). */
export interface MicrophoneStartResult {
    started: boolean;
    error?: string;
}
export interface UseMicrophoneResult {
    state: "idle" | "listening";
    listening: boolean;
    /** 0..1, how loud the input is right now. */
    level: number;
    seconds: number;
    error: string | null;
    /** False where the page cannot record (no MediaRecorder or getUserMedia, e.g. a non-secure page). */
    supported: boolean;
    start: () => Promise<MicrophoneStartResult>;
    /** Ends the recording and delivers the clip to onRecorded. */
    stop: () => void;
    /** Ends the recording and drops it. */
    cancel: () => void;
}
export declare const canRecord: () => boolean;
/**
 * Click-to-talk recording for web pages: `MediaRecorder` makes the clip, `level` shows how loud it is, and the recording
 * stops by itself after `silenceMs` of quiet once speech was heard, or at `maxSeconds`. The clip is handed to `onRecorded`
 * as a data URL and stays on the page.
 *
 * - **Web only.** `supported` is false where the page cannot record (no `MediaRecorder` or `getUserMedia`, e.g. a non-secure page).
 * - `start()` resolves `{ started: true }`, or `{ started: false, error }` when the microphone cannot be used (permission refused,
 *   no device, a recorder that cannot be built); it does not throw. Inside the apps the shell is asked for the microphone first.
 * - `stop()` delivers the clip to `onRecorded`; `cancel()` drops it. A `start()` you cancel, or that outlives its component,
 *   releases the microphone instead of recording.
 * - `onError(message)` reports a recording that failed or ended with no speech.
 */
export declare function useMicrophone(options?: UseMicrophoneOptions): UseMicrophoneResult;
