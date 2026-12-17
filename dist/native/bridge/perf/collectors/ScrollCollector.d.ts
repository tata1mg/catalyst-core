/**
 * ScrollCollector.js
 *
 * Instruments: bugs #3, #13
 *   #3  keyboard sticky scroll bug   → scroll fires during keyboard session → sticky recalc → layout thrash
 *   #13 cart computation jank        → fps-drop-episode during scroll → scroll session marked janky
 *
 * Spans emitted:
 *   catalyst:session/scroll — scroll-start → scroll-end (Track: Input, shared with keyboard)
 *                             detail: frameDropCount, minFps, janky, scrollDuration
 *
 * Native events consumed (via index.js _routeNativeEvent):
 *   scroll-start  { nativeTime }   — GestureDetector first onScroll() in CustomWebview.kt
 *   scroll-end    { nativeTime }   — GestureDetector ACTION_UP / ACTION_CANCEL
 *
 * fps-drop-episode routed here (Option B) when scroll session is open:
 *   index.js checks this._scroll._session.isOpen before calling onFpsDrop(event)
 */
export declare class ScrollCollector {
    [key: string]: any;
    constructor(measure: any, nativeToWeb: any);
    init(): void;
    setInsightsSource(cb: any): void;
    setWaterfallSource(fn: any): void;
    onLoaf(): void;
    onScrollStart(event: any): void;
    onScrollEnd(event: any): void;
    onFpsDrop(event: any): void;
}
