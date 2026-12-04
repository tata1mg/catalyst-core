import { statSync } from "fs"
import path from "path"
import { createError } from "../../errors/index.js"
import { runAudit } from "../audit/walk.js"
import { RULES } from "../audit/rules/index.js"
import { failed, inconclusive, passed, skipped } from "../finding.js"

/** @type {import("../finding.js").Check} */
export const AUDIT_CHECK = {
    id: "source-audit",
    tier: "doctor",
    severity: "error",
    async run(project) {
        if (!statSync(path.join(project.root, "src"), { throwIfNoEntry: false })?.isDirectory())
            return [skipped(this, "Source not audited: no src/ folder")]
        const { files, violations, unparsable } = await runAudit(project, RULES)
        const findings = [
            ...unparsable.map(({ file, line, message }) =>
                inconclusive(this, `${file}: not audited, it does not parse: ${message}`, { file, line })
            ),
            ...violations.map(({ code, file, line, details }) =>
                failed(this, createError(code, { details: `${file}:${line}: ${details}` }), { file, line })
            ),
        ]
        return findings.length ? findings : [passed(this, `src/: ${files} files audited, no problems found`)]
    },
}
