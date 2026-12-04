import { CHECKS, createProject } from "./checks/index.js"
import { unknown } from "./finding.js"

/**
 * Run every check against an app and collect what each found. Never prints
 * and never exits; a check that throws reports "unknown" and the rest still run.
 * @param {string} projectRoot - absolute path of the app
 * @param {{deep?: boolean}} [options] - deep also runs checks that execute the app's code
 */
export async function runDoctor(projectRoot, { deep = false } = {}) {
    const project = createProject(projectRoot)
    const findings = []
    for (const check of CHECKS) {
        if (check.tier === "deep" && !deep) continue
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
