// Hand-written type declaration for doctor.js (plain CJS, see issue #420);
// used only by test/doctor.test.ts. Keep in sync by hand.

export interface DoctorFinding {
    kind: "check" | "event"
    id: string
    code: string | null
    category: string | null
    severity: "error" | "warning"
    status?: "pass" | "fail" | "unknown" | "skip"
    message: string
    details?: string
    remediation: string | null
    docUrl: string | null
    file?: string
    line?: number
}

export interface DoctorResult {
    findings: DoctorFinding[]
    summary: { total: number; failed: number; warnings: number; unknown: number }
}

export function init(projectInfo: { dir: string }): void
export function handle_doctor(args?: {
    project_path?: string
    deep?: boolean
}): Promise<DoctorResult | { error: string }>
