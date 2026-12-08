export declare const isPPREnabled: () => boolean;
export declare const PPR_SHELL_CACHE_MAX: () => any;
export declare const STATIC_PAGE_CACHE_MAX: () => any;
export declare const STATIC_PAGE_CACHE_MAX_BYTES: () => any;
export declare const STATIC_PAGE_CACHE_TTL_MS: () => any;
export declare const PPR_SHELL_BUILDS_MAX: () => any;
export declare const PPR_PRERENDER_SETTLE_MS: () => any;
export declare const PPR_RESUME_TIMEOUT_MS: () => any;
export declare const PPR_PROGRESSIVE_CHUNK_SIZE: () => any;
/** Bounded LRU of built shells. Keys come from the URL, so the bound also caps memory. */
type ShellCacheOptions = {
    maxEntries?: () => number;
    /** Total size budget; negative means none. */
    maxBytes?: () => number;
    sizeOf?: (value: any) => number;
    /** Entries older than this many ms are dropped on read; 0 means no expiry. */
    maxAgeMs?: () => number;
};
export declare class ShellCache {
    map: Map<string, any>;
    inflight: Map<string, Promise<any>>;
    epoch: number;
    versions: Map<string, number>;
    bytes: number;
    maxEntries: () => number;
    maxBytes: () => number;
    sizeOf: (value: any) => number;
    maxAgeMs: () => number;
    storedAt: Map<string, number>;
    constructor({ maxEntries, maxBytes, sizeOf, maxAgeMs, }?: ShellCacheOptions);
    token(key: string): string;
    get(key: string): any;
    remove(key: string): void;
    set(key: string, value: any): void;
    delete(key: string): void;
    clear(): void;
    /** True when a new build for this key would exceed PPR_SHELL_BUILDS_MAX. */
    isSaturated(key: string, max?: any): boolean;
    /** One build per key at a time; concurrent requests for a missing shell share it. */
    build(key: string, builder: () => Promise<any>): Promise<any>;
    stats(): {
        size: number;
        bytes: number;
        keys: string[];
        building: number;
    };
}
export declare const shellCache: ShellCache;
export declare const clearPPRShellCache: () => void;
export declare const getPPRShellCacheStats: () => {
    size: number;
    bytes: number;
    keys: string[];
    building: number;
};
/** Stable signature of the deferred CSS a route had learned when its shell was built. */
export declare const cssSignature: (paths?: string[]) => string;
/** Same shape as a real nonce, unguessable, and unique per shell. */
export declare const createNoncePlaceholder: () => string;
export declare const applyNonce: (html: string, placeholder: string | null, nonce?: string | null) => string;
export declare const isRevealThrottleEnabled: () => boolean;
export declare const prepareReactScripts: (html: string, placeholder: string | null) => string;
/** JSON for an inline <script>: no `</script>` breakout, no U+2028/9 line terminators. */
export declare const serializeForScript: (value: unknown) => string;
/**
 * On a PPR request the status line and headers go out with the shell, before route data
 * is fetched. serverFetcher code and app hooks written for the classic path may still call
 * res.cookie / res.redirect / res.setHeader afterwards, which would throw
 * ERR_HTTP_HEADERS_SENT and fail the data fetch. This guard keeps those calls working:
 * cookies set after the flush are replayed with document.cookie (httpOnly/signed ones
 * cannot be, so they are logged), and a late redirect becomes a client-side location.replace.
 * Returns { scripts(), restore() }.
 */
export declare const isReplayableRedirect: (url: unknown) => url is string;
export declare const guardLateResponseCalls: (res: any, logger?: any) => {
    readonly redirectTo: string;
    scripts(nonce?: string | null): string;
    restore(): void;
};
export declare const isPreloadLearningEnabled: () => boolean;
export declare const MAX_LEARNED_PRELOADS = 4;
export declare class PreloadLearner {
    maxKeys: number;
    entries: Map<string, {
        last: string[];
        stable: string[];
    }>;
    constructor(maxKeys?: number);
    /** Preloads to write at the top of the head for this key. */
    get(key: string): string[];
    /** Records the priority preloads one resumed response wrote. */
    record(key: string, seen: string[]): void;
}
export declare const extractPriorityImagePreloads: (html: string) => string[];
/** Where React would hoist preloads: before the first <link> in <head> (after charset/viewport). */
export declare const findHeadPreloadOffset: (html: string) => number;
export declare const insertAt: (html: string, offset: number, text: string) => string;
export {};
