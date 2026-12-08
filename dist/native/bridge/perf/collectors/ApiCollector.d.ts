/**
 * ApiCollector.js
 *
 * Instruments native API call timing — how long each @JavascriptInterface
 * method takes from native receipt until its immediate native handler work is
 * dispatched. It does not measure JS-to-native transport, JS callback delivery,
 * or UI completion.
 *
 * Native events received (via __catalystPerfBatch drain):
 *   api-call { callId, method, nativeStartMs, nativeEndMs, durationMs, thread }
 *
 * Spans emitted (one per call, on Catalyst > Native API track):
 *   catalyst:api/<method>  — nativeStart → nativeEnd
 *                            color: primary-dark (<50ms), secondary (<200ms), error (>200ms)
 *   properties: method, durationMs, callId, thread, simulatorValid: false
 *
 * Reading the track:
 *   Blue  = fast native call (<50ms)   — expected for sync APIs (getDeviceInfo, haptic)
 *   Grey  = medium native call (<200ms) — native work worth inspecting
 *   Red   = slow native call (>200ms)  — native work worth inspecting
 */
export declare class ApiCollector {
    [key: string]: any;
    constructor(measure: any, nativeToWeb: any);
    init(): void;
    /** Called by index.js to feed the normalized perf store. */
    setWaterfallSource(fn: any): void;
    setInteractionSource(fn: any): void;
    onBatchEvent(event: any): void;
}
