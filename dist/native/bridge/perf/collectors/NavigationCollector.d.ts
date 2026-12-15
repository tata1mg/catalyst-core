/**
 * NavigationCollector.js
 *
 * Instruments: bugs #2, #7, #9, #11, #14
 *   #2  back-forward reloads screen     → new nav session opens, cache miss burst follows
 *   #7  header disappears on back       → route-transition span shows animation torn down early
 *   #9  forward transition broken       → route-transition fires but no visual end mark
 *   #11 banner overlaps search box      → nav session ends but layout-shift fires after
 *   #14 transitions not soft            → skeleton→content swap visible as layout-shift during nav
 *
 * Spans emitted:
 *   catalyst:session/navigation         — page start → LCP finalized (Track: Navigation)
 *   catalyst:route-transition|<from→to> — popstate/hashchange → rAF settle (Track: Navigation)
 *   catalyst:lcp|<ms>ms                 — LCP candidate finalized (Track: Navigation)
 *   catalyst:fcp|<ms>ms                 — FCP (iOS fallback) (Track: Navigation)
 *   catalyst:page-load|<url>            — native page-load-start → page-load-end (Track: Navigation)
 *   catalyst:cold-start|<ms>ms          — native app cold start duration (Track: Navigation)
 *   catalyst:boot/activity-created      — batch: MainActivity.onCreate (Track: Navigation)
 *   catalyst:boot/webview-constructed   — batch: CustomWebView init{} (Track: Navigation)
 *   catalyst:boot/load-url              — batch: WebView.loadUrl() call (Track: Navigation)
 *   catalyst:boot/page-started          — batch: onPageStarted callback (Track: Navigation)
 *   catalyst:boot/page-finished         — batch: onPageFinished callback (Track: Navigation)
 */
export declare class NavigationCollector {
    [key: string]: any;
    constructor(measure: any, nativeToWeb: any);
    init(): void;
    /** Called by index.js to feed the normalized perf store. */
    setWaterfallSource(fn: any): void;
    get isLoading(): any;
    _observeLCP(): void;
    _setupLcpFinalization(): void;
    _finalizeLcp(): void;
    _observeRouteTransitions(): void;
    onNativeEvent(event: any): void;
    onBatchEvent(event: any): void;
}
