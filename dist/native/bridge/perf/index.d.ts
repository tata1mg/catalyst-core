/**
 * perf/index.js — WebPerfCollector
 *
 * Thin orchestrator. Responsibilities:
 *   1. Create all collectors with shared dependencies injected
 *   2. Route native events to the correct collector
 *   3. Wire cross-collector notifications (LoAF → Scroll, Keyboard → Scroll,
 *      Render → Interaction session, all events → Insights)
 *   4. Expose WebPerfCollector.init(bridge) — called from WebBridge.init()
 *   5. Drain native batch buffer via __catalystPerfBatch + requestIdleCallback
 *   6. Keep a normalized queryable store for console APIs and future DevTools UI
 *
 * No instrumentation logic lives here. All span logic is in collectors/.
 *
 * Native event routing (live path — __catalystPerfEvent):
 *   keyboard-show / keyboard-hide       → KeyboardCollector
 *   cold-start → NavigationCollector (live — emitted after page finishes, JS is ready)
 *   page-load-start / page-load-end / page-load-error → NavigationCollector.onBatchEvent
 *     (buffered — emitted during WebView lifecycle before JS is ready, flushed post-load)
 *   fps-drop-episode / long-task / memory-snapshot → RenderCollector
 *   hw-accel-change                               → ThreadCollector
 *   scroll-start / scroll-end                     → ScrollCollector
 *
 * Native batch routing (post-load idle drain — __catalystPerfBatch):
 *   boot-activity-created / boot-webview-constructed /
 *   boot-load-url / boot-page-started / boot-page-finished → NavigationCollector.onBatchEvent
 *   cache-hit-* / cache-miss-* / network-fetch-complete    → CacheCollector.onBatchEvent
 *   cache-summary                                          → CacheCollector.onBatchEvent
 *   api-call                                               → ApiCollector.onBatchEvent
 *
 * Web-side instrumentation:
 *   fetch / XMLHttpRequest                                 → NetworkTimingCollector
 *
 * Cross-collector wiring:
 *   RenderCollector.addLoafListener → ScrollCollector.onLoaf
 *   RenderCollector.addLoafListener → HookCollector.onLoaf
 *   KeyboardCollector (scroll during keyboard) → ScrollCollector.onScrollDuringKeyboard
 *   NavigationCollector.isLoading → RenderCollector session context
 *   InteractionCollector interaction range → RenderCollector spans
 *   InteractionCollector.activeInteractionId → NetworkTimingCollector fetch/XHR spans
 *   RenderCollector → InteractionCollector (onFpsDrop)
 *   CacheCollector.cache-summary → InsightsCollector.notifyCacheSummary
 *   All collectors → InsightsCollector (reactive warnings + session summary)
 *   All high-level collector outputs → PerfStore for waterfalls/tables/export
 */
declare class WebPerfCollector {
    [key: string]: any;
    constructor();
    static init(bridge: any): void;
    _setup(bridge: any): void;
    _drainBatch(events: any): void;
    _routeBatchEvent(event: any): void;
    _routeNativeEvent(event: any): void;
    _nativeRange(event: any): {
        startTime?: undefined;
        endTime?: undefined;
    } | {
        startTime: number;
        endTime: any;
    };
    _sessionContext(): "keyboard" | "navigation" | "none" | "scroll";
}
export default WebPerfCollector;
