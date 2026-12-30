import type { CloudPolicy, PipelineResult, PipelineStatus, PipelineStep, Stage } from "./aiPipeline.js";
export type { CloudPolicy, PipelineResult, PipelineStatus, PipelineStep, Stage, StageContext, PipelineType } from "./aiPipeline.js";
export { transcribeStage, jsonStage, imageStage, speechStage, codeStage, runPipeline } from "./aiPipeline.js";
export type UsePipelineStatus = "idle" | "running" | PipelineStatus;
export interface UsePipelineOptions {
    /** Default spend cap (USD) for every run. */
    maxCostUsd?: number;
    /** Default cloud policy; see runPipeline. */
    cloudPolicy?: CloudPolicy;
}
export interface UsePipelineResult {
    /** Runs the pipeline. Pass { cloudPolicy: "allow" } to retry after the user agreed to a "needs-consent" stop. */
    run: (input: unknown, overrides?: UsePipelineOptions) => Promise<PipelineResult>;
    /**
     * Cooperative: the run settles as "cancelled" and no later stage starts, but a stage (or the provider call inside it) that
     * has already started keeps going unless it observes `ctx.signal`. "cancelled" is not proof that provider work stopped.
     */
    cancel: () => void;
    /**
     * Events, growing while the run progresses: "start", "end", "error", and "blocked". "blocked" says why execution stopped
     * before a stage began (`reason`: "needs-consent", "denied" or "max-spend"); it is emitted instead of that stage's "start".
     */
    steps: PipelineStep[];
    output: unknown;
    status: UsePipelineStatus;
    error: Error | null;
    spentUsd: number;
}
/**
 * Typed multi-stage pipeline, e.g. audio -> text -> json(schema) -> image. The chain is checked when `stages` first
 * has a given identity (a mismatch throws, naming both stages); values are checked as they flow. Keep `stages` stable
 * (module level or useMemo); the latest array is used for each run.
 *
 *   const p = usePipeline([transcribeStage(whisper), jsonStage({ schema, generate }), imageStage({ requestImage, prompt: (j) => j.scene })])
 *   await p.run(audioBlob)  // status "needs-consent" if a cloud stage would see audio-derived data; re-run with { cloudPolicy: "allow" }
 */
export declare function usePipeline(stages: Stage[], options?: UsePipelineOptions): UsePipelineResult;
