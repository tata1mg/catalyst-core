/**
 * ThreadCollector.js
 *
 * Instruments: thread visibility gap during cache serving.
 *
 * Problem: when shouldInterceptRequest serves from cache it calls
 * disableHardwareAcceleration() / enableHardwareAcceleration() on the WebView.
 * This creates a software-render window that is invisible in the Render track
 * because it happens on a bg thread and neither the thread name nor the
 * hw-accel state appears in any existing span.
 *
 * Native events received (via index.js router):
 *   hw-accel-change  { state: 'off'|'on', trigger: 'cache-serve'|'cleanup',
 *                      thread, nativeTime }
 *
 * Spans emitted (on Render track):
 *   catalyst:hw-accel/off  — software-render window open (error = bad, overlaps frames)
 *   catalyst:hw-accel/on   — hardware acceleration restored (primary)
 *
 * Overlap detection:
 *   If a LoAF overlaps a software-render window → notifyInsights so
 *   InsightsCollector can fire an 'hw-accel-during-frame' critical insight.
 */
export declare class ThreadCollector {
    [key: string]: any;
    constructor(measure: any, nativeToWeb: any);
    /** Called by index.js to wire up insights notifications. */
    setInsightsSource(fn: any): void;
    init(): void;
    onNativeEvent(event: any): void;
}
