/** "web" is accepted as "a plain browser, either kind"; the router itself resolves to web-desktop / web-mobile. */
export type Platform = "ios" | "android" | "web" | "web-desktop" | "web-mobile";
export type Target = "onDevice" | "cloud";
export type Modality = "text" | "image" | "audio";
/** What a call asks a model to do. Candidates declare the tasks they can serve; modalities say what goes in. */
export type Task = "text.generate" | "vision.read" | "speech.transcribe" | "speech.synthesize" | "image.generate" | "embed";
export declare const TASKS: Task[];
export declare const DEFAULT_TASK: Task;
export declare const isTask: (v: unknown) => v is Task;
export declare const isWebPlatform: (p: string) => p is "web" | "web-desktop" | "web-mobile";
/** A candidate that lists no tasks serves what its modalities imply, so configs written before tasks existed keep working. */
export declare function tasksFromModalities(modalities: Modality[]): Task[];
/** Chrome's built-in model (Prompt API), as reported by LanguageModel.availability(). */
export type PromptApiState = "unavailable" | "downloadable" | "downloading" | "available";
export declare const PROMPT_API = "prompt-api";
/**
 * The phone's own speech recogniser (Android SpeechRecognizer, iOS SFSpeechRecognizer). It listens to the live microphone,
 * so it can only serve speech.transcribe for a caller that is listening (useTranscribe.listen), never a call that hands
 * over a recorded clip. generate() leaves it out; see withoutLiveEngines.
 */
export declare const PLATFORM_SPEECH = "platform-speech";
export type CloudPolicy = "allow" | "ask" | "deny";
export type Objective = "balanced" | "cost" | "latency" | "speed" | "order";
export interface Price {
    /** USD per 1M tokens. */
    input: number;
    output: number;
}
export interface Priors {
    ttftMs?: number;
    /** Output tokens per second. */
    tps?: number;
    /** Time to load this model when it is not the one currently loaded (on-device only). */
    loadMs?: number;
}
export interface Candidate {
    id: string;
    target: Target;
    mode: "native" | "local" | "cloud";
    /** On-device: native engine ("litert" | "foundation-models" | "platform-speech"); in a browser "prompt-api" (Chrome's built-in model) or omitted (Transformers.js). */
    engine?: string;
    model?: string;
    modelPath?: string;
    /** Cloud only. */
    provider?: string;
    modalities: Modality[];
    tasks: Task[];
    priors: Priors;
    price?: Price;
}
export interface Policy {
    /**
     * Default priority, applied left to right as sort keys. An entry is a candidate id or a group ("onDevice",
     * "cloud"), which puts those candidates first, or a metric: "cost" (cheapest first), "latency" (quickest
     * first), "tps" (most tokens/sec first), which sorts by the estimate. A later entry only matters where earlier
     * ones tie, and candidates still tied follow config order. It breaks score ties and, with objective "order",
     * is the whole decision.
     */
    order: string[];
    objective: Objective;
    weights: {
        cost: number;
        latency: number;
        tps: number;
    };
    constraints: {
        maxLatencyMs?: number;
        minTps?: number;
        maxCostUsd?: number;
    };
    cloud: CloudPolicy;
    cloudMedia: CloudPolicy;
    autoDownload: boolean;
    expectedInputTokens: number;
    expectedOutputTokens: number;
}
export interface Observed {
    n: number;
    ttftMs?: number;
    tps?: number;
}
export interface Signals {
    platform: Platform;
    nativeAvailable: boolean;
    webgpu: boolean;
    online: boolean;
    /** Web model already in memory; false means using it starts a download. */
    webModelLoaded: boolean;
    /** Which web model is loaded right now. When given it decides, per candidate; `webModelLoaded` alone says that some model is. */
    webLoadedModel?: string | null;
    /** Candidate currently loaded on device (a different on-device pick pays loadMs). */
    loadedId?: string | null;
    /** Chrome Prompt API availability (desktop Chrome). Undefined = not checked, treated as unavailable. */
    promptApi?: PromptApiState;
    /**
     * The shell can recognise speech on the device (the support reply of the platform recogniser). Undefined = not known,
     * treated as unavailable. This is separate from nativeAvailable, which is about the native AI plugin.
     */
    platformSpeech?: boolean;
    /** Providers the server has keys for. Undefined = unknown, assume all configured. */
    cloudProviders?: string[];
}
export interface Consent {
    cloud?: boolean;
    download?: boolean;
    /**
     * Candidate id to stay on. Routing normally re-ranks on every call (observed speed, which model is loaded), so a job
     * made of several calls, such as the chunks of one recording, pins the id its first call chose. The privacy policy
     * still applies to the pinned candidate. Ignored when the id is unknown.
     */
    pin?: string;
}
export interface Estimate {
    latencyMs: number;
    tps: number;
    costUsd: number;
    /** False for a cloud model with no price: its cost is unknown, not zero. On-device models are free, so theirs is always known. */
    costKnown: boolean;
    /** "observed" once real samples back the numbers; "config" while it is still the prior. */
    source: "observed" | "config" | "default";
}
export interface Skipped {
    id: string;
    why: string;
}
export interface RouteDecision {
    action: "run" | "ask" | "deny";
    candidate: Candidate | null;
    reason: string;
    estimate?: Estimate;
    scores: {
        id: string;
        score: number;
        estimate: Estimate;
    }[];
    skipped: Skipped[];
}
export declare const DEFAULT_ORDER: string[];
export declare const ORDER_METRICS: string[];
export declare const isLiveEngine: (c: Pick<Candidate, "engine">) => boolean;
/** generate() hands a model a recorded clip; an engine that only listens live cannot take one, so it is never a choice there. */
export declare const withoutLiveEngines: (candidates: Candidate[]) => Candidate[];
/**
 * The candidates for a caller that is listening live (useTranscribe.listen): the configured ones, plus the platform
 * recogniser first on iOS and Android unless the config lists its own entry (to place it) or turns it off with
 * `routing.platformSpeech: false`. It is never added in a browser. Opt out is one line, because it keeps voice on the phone.
 */
export declare function withPlatformSpeech(candidates: Candidate[], platform: Platform, raw?: any): Candidate[];
/**
 * Policy and candidates for one call. `live` is a caller that listens to the microphone itself (it may get the platform
 * recogniser); any other call, which hands a model a recorded clip, never sees a live-only engine, even if the config
 * lists one first.
 */
export declare function routingFor(raw: any, platform: Platform, override: any, live: boolean, warn?: (m: string) => void): {
    policy: Policy;
    candidates: Candidate[];
};
/**
 * AI_CONFIG.routing -> policy + the candidates that apply to this platform. A per-call override is merged over the
 * policy only; candidates always come from config.json. Bad entries are dropped with a warning, never thrown.
 *
 *   routing: {
 *     policy: { objective, weights, constraints: { maxLatencyMs, minTps, maxCostUsd }, cloud, cloudMedia, autoDownload },
 *     onDevice: { ios: [...], android: [...], "web-desktop": [...], "web-mobile": [...], web: [...] },
 *     cloud: [{ id, provider, model, modalities, tasks, ttftMs, tps, price: { input, output } }]
 *
 * `tasks` (text.generate, vision.read, speech.transcribe, speech.synthesize, image.generate, embed) is optional; left
 * out, it follows from `modalities`. A browser reads onDevice["web-desktop"] or ["web-mobile"] and falls back to ["web"].
 *   }
 */
export declare function normalizeRouting(raw: any, platform: Platform, override?: any, warn?: (m: string) => void): {
    policy: Policy;
    candidates: Candidate[];
};
/** Fold one finished call's metrics (computeMetrics output) into the running average. */
export declare function recordObserved(prev: Observed | undefined, metrics: {
    ttftMs?: number | null;
    tps?: number | null;
} | null): Observed | undefined;
export declare function estimate(c: Candidate, policy: Policy, observed: Observed | undefined, loadedId?: string | null): Estimate;
/** Position of each candidate in the default order: named ids/groups first, the rest in config order. */
export declare function rankCandidates(candidates: Candidate[], order: string[]): Map<string, number>;
export declare function chooseCandidate(modalities: Modality[], candidates: Candidate[], signals: Signals, policy: Policy, observed?: Record<string, Observed>, consent?: Consent, task?: Task): RouteDecision;
export declare function modalitiesOf(messages: any): Modality[];
export declare function taskOf(args: any, options: any): any;
export declare const GENERATE_TASKS: string[];
