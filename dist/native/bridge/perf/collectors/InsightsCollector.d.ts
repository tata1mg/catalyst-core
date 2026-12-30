/**
 * InsightsCollector.js
 *
 * Watches accumulated perf data and emits actionable warnings to the
 * Catalyst > Insights track in Chrome DevTools.
 *
 * Each insight is a point-in-time span with:
 *   - severity: 'critical' | 'warning' | 'info'
 *   - rule:     short machine-readable id (e.g. 'slow-page-load')
 *   - message:  one-sentence human diagnosis
 *   - fix:      immediate actionable recommendation
 *   - evidence: the numbers that triggered the rule
 *
 * Insights are emitted in two modes:
 *   1. Reactive — emitted immediately when a threshold breach is detected
 *      (e.g. an fps-drop episode during interaction)
 *   2. Summary — emitted once after SESSION_SUMMARY_DELAY_MS of inactivity
 *      to give a rolled-up view of what happened in the last session
 *
 * How to read this in DevTools:
 *   Performance tab → Catalyst > Insights track
 *   Click any span → Tooltip shows: severity, rule, message, fix, evidence
 *   Red spans = critical (user-visible jank/failure)
 *   Yellow (tertiary) = warning
 *   Blue (secondary) = info / optimization opportunity
 */
export declare class InsightsCollector {
    [key: string]: any;
    constructor(measure: any);
    init(): void;
    setStoreSource(fn: any): void;
    notifyFpsDrop({ minFps, avgFps, durationMs, duringInteraction, deltaFps, baselineFps, startTime, endTime, interactionId, }: {
        avgFps: any;
        baselineFps: any;
        deltaFps: any;
        durationMs: any;
        duringInteraction: any;
        endTime: any;
        interactionId: any;
        minFps: any;
        startTime: any;
    }): void;
    notifySlowLoad({ url, durationMs, startTime, endTime }: {
        durationMs: any;
        endTime: any;
        startTime: any;
        url: any;
    }): void;
    notifyColdStart({ durationMs, startTime, endTime }: {
        durationMs: any;
        endTime: any;
        startTime: any;
    }): void;
    notifyLoafDuringNav({ durationMs, startTime, endTime }: {
        durationMs: any;
        endTime: any;
        startTime: any;
    }): void;
    notifySlowInteraction({ target, responseMs, startTime, endTime, interactionId }: {
        endTime: any;
        interactionId: any;
        responseMs: any;
        startTime: any;
        target: any;
    }): void;
    notifyHighMemory({ currentMb, startTime, endTime, memoryId }: {
        currentMb: any;
        endTime: any;
        memoryId: any;
        startTime: any;
    }): void;
    notifyHwAccelDuringFrame({ durationMs, thread, trigger, startTime, endTime }: {
        durationMs: any;
        endTime: any;
        startTime: any;
        thread: any;
        trigger: any;
    }): void;
    notifyLayoutShift({ value, sessionContext, startTime, endTime }: {
        endTime: any;
        sessionContext: any;
        startTime: any;
        value: any;
    }): void;
    notifyScrollJank({ minFps, frameDropCount, startTime, endTime }: {
        endTime: any;
        frameDropCount: any;
        minFps: any;
        startTime: any;
    }): void;
    notifyCacheSummary({ hitRatePct, total, avgFetchMs, startTime, endTime }: {
        avgFetchMs: any;
        endTime: any;
        hitRatePct: any;
        startTime: any;
        total: any;
    }): void;
    _emitReactive({ severity, rule, message, fix, evidence, startTime, endTime, related }: any): void;
    _titleFor(rule: any, evidence: any, message: any): any;
    _categoryFor(rule: any): "cache" | "general" | "interaction" | "memory" | "navigation" | "render" | "scroll" | "session";
    _scheduleSummary(): void;
    _emitSummary(): void;
}
