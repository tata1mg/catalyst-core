import type { RouteDecision } from "./aiRouter.js";
import type { Schema } from "./vision/schema.js";
import type { ImageSource } from "./vision/source.js";
export type { Schema } from "./vision/schema.js";
export type { ImageSource } from "./vision/source.js";
/** idle -> running -> done | error; "needs-consent" / "denied" when the router would not run the call as configured. */
export type VisionStatus = "idle" | "running" | "needs-consent" | "denied" | "error" | "done";
export interface VisionConsent {
    /** Allow this one call to leave the device. */
    cloud?: boolean;
    /** Allow the in-browser model to start its large download. */
    download?: boolean;
}
export interface UseVisionOptions {
    /** The shape of the answer, as a JSON-Schema subset (type, properties, required, items, enum, nullable). */
    schema: Schema;
    /** What to read from the image. A default instruction is used when omitted. */
    instructions?: string;
    /** Tries per scan: after an unusable reply the model is told what was wrong and asked once more. Default 2. */
    maxAttempts?: number;
    /** Passed to useAI. `provider` defaults to "auto" (see AI_CONFIG.routing); `routing` overrides the policy. */
    [aiOption: string]: unknown;
}
export interface UseVisionResult<T> {
    /** Read the image and resolve with the typed result, or null when it did not complete (see `status`). */
    scan: (source: ImageSource) => Promise<T | null>;
    /** After status "needs-consent": allow what the router asked for and run the same scan again. */
    approve: (consent: VisionConsent) => Promise<T | null>;
    /** The validated result of the last scan. */
    data: T | null;
    /** The model's last raw reply (useful when `status` is "error"). */
    raw: string;
    status: VisionStatus;
    /** True while a scan is running. */
    loading: boolean;
    error: Error | null;
    /** Why the router picked its model, or why it would not run (auto routing only). */
    route: RouteDecision | null;
    /** Replies tried for the last scan. */
    attempts: number;
    /** Text arriving from the model while a scan runs. */
    partial: string;
    /**
     * State of the on-device model behind the scan, so a page can say whether it is downloaded, loading or ready.
     * `ready` is false until the model is loaded (it loads on the first scan); progress is null when nothing is
     * downloading. Cloud engines have nothing to download and report `ready: true`.
     */
    model: VisionModelState;
    clear: () => void;
}
export interface VisionModelState {
    ready: boolean;
    /** In-browser model download: { file, percent, status }. */
    downloadProgress: {
        file?: string;
        percent?: number;
        status?: string;
    } | null;
    /** Native model download or engine start: { phase, percent, bytesLoaded, bytesTotal, detail }. */
    nativeDownloadProgress: {
        phase?: string;
        percent?: number;
    } | null;
    downloadPaused: boolean;
    /** "offline", "weak" or "error" while paused. */
    downloadPauseReason: string | null;
}
export declare class VisionError extends Error {
    readonly code: "VISION_INVALID_OUTPUT" | "VISION_UNAVAILABLE" | "VISION_SOURCE";
    readonly problems: string[];
    constructor(message: string, code: "VISION_INVALID_OUTPUT" | "VISION_UNAVAILABLE" | "VISION_SOURCE", problems?: string[]);
}
/**
 * Read an image into typed data, on the device when it can.
 *
 *   const { scan, data, status } = useVision<LabReport>({ schema, instructions: "Read this lab report." })
 *   await scan(photo)            // a captured photo, a File/Blob, or a data:/blob:/https URL
 *
 * The photo goes to the model as an image part with a prompt built from `schema`; the reply is parsed and checked
 * against it, with one corrective retry. With provider "auto" nothing leaves the device unless the routing policy
 * says so: by default images are never sent to a cloud model, and a call that needs consent stops at
 * status "needs-consent" until `approve()` is called.
 */
export declare function useVision<T = unknown>(options: UseVisionOptions): UseVisionResult<T>;
