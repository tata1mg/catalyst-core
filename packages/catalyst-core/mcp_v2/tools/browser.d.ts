// RFC(devtools-mcp): hand-written types for tools/browser.js (plain CJS, like
// errors.d.ts) so test/browser.test.ts gets real types. Keep in sync by hand.

export interface PlanBrowserDebugArgs {
    query?: string
    playbook?: string
    route?: string
    url?: string
    error_text?: string
    element_hint?: string
    project_path?: string
    _query?: string
}

export interface Direction {
    check: string
    where?: string
    look_for?: string
    why?: string
}

export interface PlanBrowserDebugResult {
    error?: string
    playbook?: string
    title?: string
    goal?: string
    confidence?: "given" | "error_text" | "keyword" | "fallback"
    alternatives?: string[]
    hints?: { hint: string; then_call?: string; match: string }[]
    target?: {
        url: string
        pathname: string
        search: string
        route: string | null
        route_match: "exact" | "param" | "prefix" | "none"
        component_file: string | null
        route_key_hint: string
        read_only: boolean
        notes: string[]
        route_candidates?: string[]
        // RFC(devtools-mcp): set for nested routes.
        parent_route?: string
        parent_route_key_hint?: string
        generation: string
        dev_server: { probed: boolean; up?: boolean; mode?: string; status?: number }
    }
    requires?: Record<string, unknown>
    preconditions?: string[]
    page_handling?: string
    observer?: string
    inspect_rules?: string[]
    static_findings?: {
        route_component: string | null
        route_data_usage?: {
            invalid_keys: string[]
            note?: string
            has_server_fetcher: boolean
            has_client_fetcher: boolean
        }
        candidate_files?: string[]
    }
    directions?: Direction[]
    code_steps?: string[]
    decide?: { if: string; then: string }[]
    catalyst_notes?: string[]
    verify?: string[]
    then_call?: { tool: string; args_hint?: string } | null
}

export interface PlaybookData {
    playbooks: { id: string; match?: string[]; alternatives?: string[] }[]
    error_text_rules: { pattern: string; playbook: string; hint: string; then_call?: string }[]
    [key: string]: unknown
}

export function init(projectInfo?: unknown, data?: unknown): void
export function handle_plan_browser_debug(args?: PlanBrowserDebugArgs): Promise<PlanBrowserDebugResult>
export function choosePlaybook(
    args: PlanBrowserDebugArgs,
    data: PlaybookData
): { pb: { id: string }; confidence: string; hints: { hint: string; then_call?: string; match: string }[] }
