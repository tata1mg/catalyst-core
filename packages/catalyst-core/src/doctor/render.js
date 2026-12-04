import { createRequire } from "module"
import { renderRegistryError } from "../scripts/preflight.js"
import { resolveOutputMode } from "../scripts/scriptUtils.js"
import { errorOf } from "./finding.js"

const requireCjs = createRequire(import.meta.url)
const { GUTTER, glyph, t } = requireCjs("../cli/theme.js")

const MARK = { pass: t.ok(glyph.done), skip: t.dim(glyph.pending), unknown: t.warn(glyph.warn) }

function renderText({ findings, summary }, mode) {
    const count = (status) => findings.filter((f) => f.status === status).length
    const tally = [
        `${count("pass")} passed`,
        summary.failed && t.bad(`${summary.failed} failed`),
        summary.warnings && t.warn(`${summary.warnings} warnings`),
        summary.unknown && t.warn(`${summary.unknown} could not run`),
        count("skip") && `${count("skip")} skipped`,
    ].filter(Boolean)
    return [
        "",
        ...findings.filter((f) => f.status !== "fail").map((f) => `${GUTTER}${MARK[f.status]} ${f.message}`),
        ...findings
            .filter((f) => f.status === "fail")
            .map((f) => renderRegistryError(errorOf(f), mode, { scope: f.id, severity: f.severity })),
        `${GUTTER}${t.dim(`${summary.total} checks:`)} ${tally.join(t.dim(", "))}`,
        "",
    ].join("\n")
}

/**
 * @param {{findings: import("./finding.js").Finding[], summary: object}} result
 * @param {string[]} argv
 */
export function doctorReport(result, argv) {
    return {
        output: argv.includes("--json")
            ? `${JSON.stringify(result, null, 2)}\n`
            : renderText(result, resolveOutputMode(argv)),
        exitCode: result.summary.failed > 0 ? 1 : 0,
    }
}
