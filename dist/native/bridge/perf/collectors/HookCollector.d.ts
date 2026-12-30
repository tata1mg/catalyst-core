/**
 * HookCollector.js — Option A (symptom detection only)
 *
 * Instruments: bugs #13, #15, #16
 *   #13 cart computation loop jank    → LoAF bursts sustained over time, not tied to a single interaction
 *                                       detected as: LoAF count > threshold within a rolling window
 *   #15 quantity selector slow first  → interaction → first LoAF burst → long gap → paint
 *                                       detected as: LoAF fires within LAZY_LOAF_WINDOW_MS after tap
 *   #16 prescription screen touch lag → same pattern as #15
 *
 * Option A strategy (no React hooks needed):
 *   - Watch for LoAF bursts within 2s of a pointerdown (taps that might trigger lazy load)
 *   - If LoAF count > 0 in that window → emit hook/lazy span showing the blocked period
 *   - Sustained LoAF (3+ frames in 5s with no user interaction) → emit hook/mount span
 *     flagging a background computation loop
 *
 * Spans emitted:
 *   catalyst:hook/lazy|<label>    — LoAF burst after interaction (Track: Hook)
 *                                   detail: loafCount, totalBlockingMs, triggerTarget
 *   catalyst:hook/mount|loop      — sustained background LoAF (Track: Hook)
 *                                   detail: loafCount, windowMs, likelyCause='computation-loop'
 *
 * TODO (Option B — future):
 *   Expose window.catalyst.markComponentMount(name) / markComponentReady(name)
 *   for precise hook-lifecycle spans without symptom inference.
 */
export declare class HookCollector {
    [key: string]: any;
    constructor(measure: any);
    init(): void;
    /** Called by index.js to feed the normalized perf store. */
    setWaterfallSource(fn: any): void;
    onLoaf(start: any, end: any): void;
    _onPointerDown(e: any): void;
    _closeLazySpan(): void;
    _emitLoopSpan(): void;
}
