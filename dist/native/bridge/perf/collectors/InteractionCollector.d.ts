/**
 * InteractionCollector.js
 *
 * Instruments: bugs #6, #8, #13, #17
 *   #6  blank screens              → tap → no paint → LoAF blocked first render
 *                                    detected as: interaction span with no following rAF / LoAF overlap
 *   #8  long press context menu    → pointerdown held > 500ms = native context menu will appear
 *                                    detected as: long-press span so devs see which elements trigger it
 *   #13 cart jank haywire clicks   → interaction timestamps vs render timestamps diverge
 *                                    detected as: tap → paint delta > INTERACTION_SLOW_MS
 *   #17 prescription modal wrong   → event queue backed up: pointerdown fires long after it was queued
 *                                    detected as: slow interaction span overlapping LoAF
 *
 * Spans emitted:
 *   catalyst:session/interaction|<tag>#<id>  — currently disabled; preserved below as the
 *                                              old 2s grouping window for future re-enable.
 *   catalyst:interaction|<tag>#<id>          — pointerdown → next rAF (Track: Interaction)
 *                                              detail: responseMs, loafOverlap, target, sessionId
 *   catalyst:long-press|<tag>                — pointerdown held > 500ms (Track: Interaction)
 *                                              detail: target, heldMs
 *
 * Correlation:
 *   A lightweight interaction ID remains active from pointerdown to the next frame.
 *   Related work is tagged without emitting a parent session track.
 *
 * Disabled session nesting:
 *   On pointerdown, a 2-second interaction session opens.
 *   RenderCollector queries activeSessionId to tag its spans.
 *   Session closes after SESSION_WINDOW_MS (2s) or next pointerdown, whichever comes first.
 */
export declare class InteractionCollector {
    [key: string]: any;
    constructor(measure: any);
    get activeInteractionId(): any;
    interactionIdForRange(startTime: any, endTime?: any): any;
    /** Called by index.js to wire up insights notifications. */
    setInsightsSource(fn: any): void;
    /** Called by index.js to feed the normalized perf store. */
    setWaterfallSource(fn: any): void;
    /** Called by RenderCollector when an fps-drop-episode fires. */
    onFpsDrop(): void;
    /** Called by NetworkTimingCollector when a fetch/XHR starts during an interaction. */
    onNetworkCall(): void;
    init(): void;
    _openSession(target: any, startTime: any): void;
    _closeSession(): void;
    _onPointerDown(e: any): void;
    _onPointerUp(e: any): void;
    _onPointerCancel(e: any): void;
    _rememberInteraction(id: any, startTime: any, endTime: any): void;
    _emitLongPress(pointerId: any, target: any, startTime: any): void;
    _describeTarget(el: any): string;
}
