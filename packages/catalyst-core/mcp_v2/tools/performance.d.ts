// RFC(devtools-mcp): hand-written types for tools/performance.js (plain CJS, like
// errors.d.ts) so test/performance.test.ts gets real types. Keep in sync by hand.

export interface NormalizedReport {
    source: "lighthouse" | "psi" | "wpt" | "agent" | string
    kind: "lab" | "field" | "dev" | string
    build?: "dev" | "prod" | "unknown" | string
    url?: string | null
    profile?: string | null
    runs?: number | null
    metrics: Record<string, number | null | Record<string, number | null>>
    largest_assets?: { url: string; type: string; kb: number | null }[]
    notes?: string[]
}

export interface PerformanceCheckArgs {
    routes?: string[] | "all"
    profiles?: ("mobile" | "desktop")[]
    runs?: number
    route_params?: Record<string, Record<string, string>>
    label?: string
    report?: NormalizedReport | NormalizedReport[] | Record<string, unknown>
    report_path?: string
    url?: string
    route?: string
    build?: "dev" | "prod"
    compare_with?: string | NormalizedReport
    project_path?: string
    _query?: string
}

export interface Finding {
    recipe: string
    severity: "poor" | "needs-improvement" | "low" | "info" | string
    metric: string | null
    value: number | null
    threshold: { good: number; poor: number; unit: string } | null
    over_by: number | null
    likely_cause: string
    evidence_needed: { playbook?: string; or?: string } | null
    catalyst_fix: string[]
    verify: string
    note?: string
}

export interface PerformanceCheckResult {
    stage: "plan" | "analyze" | null
    error?: string
    // plan stage
    label?: string | null
    checks?: { server: string; build: string; warnings: string[] }
    plan?: { route: string; url: string; profile: string; runs: number; directions: string[] }[]
    needs_sample_values?: string[]
    report_shape?: Record<string, unknown>
    metrics?: Record<string, unknown>
    // analyze stage
    format?: string
    results?: {
        source: string
        kind: string
        build: string
        url: string | null
        profile: string | null
        ratings: Record<string, { value: number; rating: string }>
        facts: Record<string, unknown>
        findings: Finding[]
        missing_metrics: string[]
    }[]
    next_evidence?: Record<string, unknown>[]
    remeasure?: Record<string, unknown>[]
    delta?: { url: string | null; profile: string | null; kind: string; metrics: Record<string, { before: number; after: number; change: number; direction: string }> }[] | null
    notes?: string[]
}

export function init(projectInfo?: unknown, data?: { protocol?: unknown; recipes?: unknown }): void
export function handle_performance_check(args?: PerformanceCheckArgs): Promise<PerformanceCheckResult>
export function validateStage(args: PerformanceCheckArgs): { stage?: "plan" | "analyze"; error?: string }
