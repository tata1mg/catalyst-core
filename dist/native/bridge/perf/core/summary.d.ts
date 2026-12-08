export declare function buildSummary(data: any): {
    generatedAt: string;
    counts: {
        events: any;
        sessions: any;
        requests: any;
        metrics: any;
        insights: any;
    };
    byKind: {
        sessions: any;
        requests: any;
        metrics: any;
    };
    slowest: {
        interactions: {
            id: any;
            label: any;
            durationMs: any;
        }[];
        requests: {
            id: any;
            kind: any;
            label: any;
            durationMs: any;
        }[];
        render: {
            id: any;
            kind: any;
            label: any;
            durationMs: any;
        }[];
    };
    interactions: {
        id: any;
        label: any;
        target: any;
        startTime: any;
        durationMs: any;
        requestCount: any;
        renderIssueCount: any;
        insightCount: any;
        nativeApiTimeMs: any;
        networkTimeMs: any;
        slowestRequest: {
            id: any;
            kind: any;
            label: any;
            durationMs: any;
        };
        severity: string;
    }[];
    memory: {
        label: any;
        latest: any;
        peak: any;
        sampleCount: any;
    };
    findings: any[];
};
