import type { Schema } from "./vision/schema.js";
export type PipelineType = "audio" | "text" | "json" | "image" | "audio-out";
export declare const PIPELINE_TYPES: readonly PipelineType[];
export interface StageContext {
    signal: AbortSignal;
    /** Report what this stage cost (USD) so the shared spend cap can see it. Adds up across calls. */
    addCost: (usd: number) => void;
    index: number;
    name: string;
}
export interface Stage<I = any, O = any> {
    name: string;
    input: PipelineType;
    output: PipelineType;
    /** The stage calls something that leaves the device. See RunPipelineOptions.cloudPolicy. */
    cloud?: boolean;
    run: (input: I, ctx: StageContext) => Promise<O> | O;
}
export type CloudPolicy = "allow" | "ask" | "deny";
export type PipelineStatus = "done" | "cancelled" | "error" | "max-spend" | "needs-consent" | "denied";
export type PipelineStep = {
    type: "start";
    index: number;
    stage: string;
    inputType: PipelineType;
    cloud: boolean;
    at: number;
    preview: string;
} | {
    type: "end";
    index: number;
    stage: string;
    outputType: PipelineType;
    durationMs: number;
    costUsd: number;
    preview: string;
} | {
    type: "error";
    index: number;
    stage: string;
    durationMs: number;
    error: string;
} | {
    type: "blocked";
    index: number;
    stage: string;
    reason: "needs-consent" | "denied" | "max-spend";
};
export interface RunPipelineOptions {
    signal?: AbortSignal;
    onStep?: (step: PipelineStep) => void;
    /** Stop before the next stage once the cost reported so far reaches this (USD). Off by default. */
    maxCostUsd?: number;
    /**
     * What to do before a `cloud: true` stage that would see audio-derived data. Default "deny" there; for data that
     * did not come from audio the default is "allow". An explicit value applies to every cloud stage.
     */
    cloudPolicy?: CloudPolicy;
}
export interface PipelineResult {
    status: PipelineStatus;
    /** The last stage's output when status is "done", else undefined. */
    output?: unknown;
    steps: PipelineStep[];
    spentUsd: number;
    error?: Error;
    /** The stage that failed or was blocked. */
    stage?: string;
}
/** Problem with `value` as `type`, or null when it fits. Deliberately about shape, not content. */
export declare function checkType(type: PipelineType, value: unknown): string | null;
/** Short, safe-to-log description of a value (never dumps image/audio payloads). */
export declare function preview(type: PipelineType, value: unknown): string;
/** Throws a clear error for a malformed pipeline; returns the stages. Called by runPipeline and usePipeline. */
export declare function validatePipeline<T extends Stage[]>(stages: T): T;
/**
 * Runs the stages in order, passing each output to the next stage, and resolves with a `PipelineResult`.
 *
 * Throws (rejects) only for a malformed pipeline: the stage chain does not line up, so `validatePipeline` names both stages.
 * Everything that can happen while it runs comes back as a terminal `status` instead: "done", "error", "cancelled",
 * "max-spend", "needs-consent" or "denied", with the events in `steps`.
 *
 * Cancellation is cooperative. `options.signal` is raced against the running stage, so the result settles as "cancelled"
 * and no later stage starts, but a stage that has already started keeps running unless it observes `ctx.signal`.
 */
export declare function runPipeline(stagesInput: Stage[], input: unknown, options?: RunPipelineOptions): Promise<PipelineResult>;
/** A deterministic code step (a pure function between model stages). */
export declare function codeStage<I = any, O = any>(name: string, input: PipelineType, output: PipelineType, fn: (input: I, ctx: StageContext) => Promise<O> | O): Stage<I, O>;
type TranscribeResult = string | {
    text: string;
    costUsd?: number;
};
/** audio -> text. `fn(audio, ctx)` is any async function (Whisper, Gemini, a native recogniser); it may return a string or { text, costUsd }. */
export declare function transcribeStage(fn: (audio: any, ctx: StageContext) => Promise<TranscribeResult> | TranscribeResult, options?: {
    name?: string;
    cloud?: boolean;
}): Stage<any, string>;
type JsonGenerateResult = string | {
    output?: string;
    text?: string;
    costUsd?: number;
    error?: Error | string | null;
};
/**
 * text -> json. Calls `generate(prompt, ctx)` (any text generator), extracts the JSON from the reply and validates it
 * against `schema` (the same extractJson / validate / correctionPrompt useVision and useAgent use). One corrective
 * retry; a second failure ends the stage with an error naming the problems.
 */
export declare function jsonStage(options: {
    schema: Schema;
    generate: (prompt: string, ctx: StageContext) => Promise<JsonGenerateResult> | JsonGenerateResult;
    name?: string;
    instructions?: string;
    cloud?: boolean;
}): Stage<string, unknown>;
/**
 * json -> image via requestImage ({ images: [{ url, ... }], usage }). Marked cloud (requestImage uses the cloud route).
 * `cost(result)` maps the response to USD for the spend cap; without it the stage reports no cost.
 */
export declare function imageStage(options: {
    requestImage: (args: {
        prompt: string;
        signal?: AbortSignal;
    } & Record<string, unknown>) => Promise<{
        images?: any[];
        usage?: unknown;
    }>;
    prompt: (json: any) => string | Promise<string>;
    name?: string;
    cloud?: boolean;
    cost?: (result: {
        images?: any[];
        usage?: unknown;
    }) => number | undefined;
    /** Extra arguments for requestImage (provider, size, model, ...). */
    requestOptions?: Record<string, unknown>;
    /** Input images (data URLs or { mimeType, data }) derived from the stage input; makes the request an edit/transform. Omitted when empty. */
    images?: (json: any) => any[] | undefined | Promise<any[] | undefined>;
}): Stage<any, any>;
/** text -> audio-out. `fn(text, ctx)` is any text-to-speech function. */
export declare function speechStage(fn: (text: string, ctx: StageContext) => Promise<any> | any, options?: {
    name?: string;
    cloud?: boolean;
}): Stage<string, any>;
export {};
