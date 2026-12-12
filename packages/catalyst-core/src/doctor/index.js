import { CHECKS, createProject } from "./checks/index.js"
import { unknown } from "./finding.js"

/**
 * Run every check against an app and collect what each found. Never prints
 * and never exits; a check that throws reports "unknown" and the rest still run.
 * @param {string} projectRoot - absolute path of the app
 * @param {{deep?: boolean, env?: Record<string, string | undefined>}} [options] - deep also
 *   runs checks that execute the app's code; env defaults to process.env
 */
export async function runDoctor(projectRoot, { deep = false, env } = {}) {
    const project = createProject(projectRoot, env)
    const findings = []
    const active = CHECKS.filter((check) => deep || check.tier !== "deep")
    const replaced = new Set(active.flatMap((check) => check.replaces ?? []))
    for (const check of active) {
        if (replaced.has(check.id)) continue
        try {
            findings.push(...(await check.run(project)))
        } catch (error) {
            findings.push(unknown(check, error))
        }
    }
    const fails = findings.filter((f) => f.status === "fail")
    return {
        findings,
        summary: {
            total: findings.length,
            failed: fails.filter((f) => f.severity === "error").length,
            warnings: fails.filter((f) => f.severity === "warning").length,
            unknown: findings.filter((f) => f.status === "unknown").length,
        },
    }
}
