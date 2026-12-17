/**
 * CacheCollector.js
 *
 * Instruments: bugs #1, #2, #10
 *   #1  page slowness OTC pages     → cache miss → slow fetch → resource blocks render
 *   #2  back-forward reloads screen → back navigation triggers a burst of cache misses
 *   #10 footer flash on Drug/OTC    → cache miss for footer chunk → layout shift after load
 *
 * Native events received in two modes:
 *
 * 1. Live (legacy path — only used if buffer disabled):
 *   cache-hit-memory / cache-hit-disk / cache-miss-fetch / network-fetch-complete
 *   → Each emits immediately to Catalyst > Cache track via onNativeEvent()
 *
 * 2. Batched (primary path via __catalystPerfBatch drain in index.js):
 *   Same event types arrive as part of the native buffer flush after onPageFinished.
 *   JS drains via requestIdleCallback → onBatchEvent() → emits spans on Catalyst > Cache > Detail
 *
 *   cache-summary { hits, misses, fetches, total, hitRatePct, avgFetchMs, topSlowest[] }
 *   → One summary span emitted on main Catalyst > Cache track for InsightsCollector
 *
 * Spans emitted:
 *   Catalyst > Cache > Detail  individual spans (one per file) during idle drain
 *   Catalyst > Cache           summary span (hit rate, avg fetch, top slowest)
 *
 * Reading the track:
 *   Blue        = cache HIT memory — fastest path
 *   Blue-light  = cache HIT disk   — good, slightly slower
 *   Red         = cache MISS       — matched pattern but not cached
 *   Yellow/Orange = network fetch  — orange if slow >300ms
 */
export declare class CacheCollector {
    [key: string]: any;
    constructor(measure: any, nativeToWeb: any);
    /** Called by index.js to wire up insights notifications for cache-summary. */
    setInsightsSource(fn: any): void;
    init(): void;
    onNativeEvent(event: any): void;
    onBatchEvent(event: any): void;
    _emitCacheSpan(event: any, track: any): void;
    _emitSummarySpan(event: any): void;
    _filename(url: any): string;
}
