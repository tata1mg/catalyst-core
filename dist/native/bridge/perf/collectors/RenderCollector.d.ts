/**
 * RenderCollector.js
 *
 * Instruments: bugs #1, #6, #10, #14, #15, #16
 *   #1  page slowness / cache miss     → LoAF during navigation session = render blocked by loading
 *   #6  blank screens                  → LoAF blocks first render; LCP may never fire
 *   #10 footer flash on Drug/OTC       → layout-shift fires just after navigation session closes
 *   #14 transitions not soft           → layout-shift during nav = skeleton→content swap too abrupt
 *   #15 quantity selector slow         → LoAF burst in the 2s after interaction (lazy chunk blocks)
 *   #16 prescription screen touch lag  → same LoAF burst pattern after tap
 *
 * Spans emitted:
 *   catalyst:loaf|<ms>ms           — long animation frame (Track: Render)
 *                                    detail: blockingDuration, scriptCount, sessionContext
 *   catalyst:layout-shift|<value>  — unexpected layout shift (Track: Render)
 *                                    detail: value, sessionContext
 *   catalyst:fps-drop|<fps>fps-min|<ms>ms — native fps-drop episode (Track: Render)
 *                                    detail: minFps, avgFps, durationMs, sessionContext
 *                                    closes on recovery >55fps OR after 10s max
 *   catalyst:long-task|<ms>ms      — native long task > 16ms (Track: Render)
 *   catalyst:mem/jvm|<MB>MB     — JVM heap PSS — Kotlin/Java objects (Track: Render, blue)
 *   catalyst:mem/native|<MB>MB  — native heap PSS — V8 + Blink + JNI, WebView proxy (Track: Render, orange)
 *   catalyst:mem/total|<MB>MB   — total process PSS — what Android OOM killer sees (Track: Render, purple→red)
 *
 * Notifies:
 *   ScrollCollector.onLoaf()       — so scroll session can increment its loafCount
 *   HookCollector.onLoaf()         — so hook mount sessions can detect LoAF bursts
 */
export declare class RenderCollector {
    [key: string]: any;
    constructor(measure: any, getSessionContext: any, nativeToWeb: any);
    /** Called by index.js to wire up interaction session context. */
    setInteractionSource(fn: any): void;
    /** Called by index.js to wire up insights notifications. */
    setInsightsSource(fn: any): void;
    /** Called by index.js to feed the normalized perf store. */
    setWaterfallSource(fn: any): void;
    addLoafListener(fn: any): void;
    init(): void;
    onNativeEvent(event: any): {
        interactionId: any;
        startTime: number;
        endTime: number;
    };
    _observeLoAF(): void;
    _observeLayoutShift(): void;
}
