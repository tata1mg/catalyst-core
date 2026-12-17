import { findInstalledVite } from "../vite/toolchain.js"
import scan from "../cli/migrateCheck.js"
import theme from "../cli/theme.js"

const { header, step, t, GUTTER } = theme
const SEVERITY = { error: t.bad, warning: t.warn, info: t.dim }

function installedVite(root) {
    try {
        return findInstalledVite(root)
    } catch (error) {
        if (error.code !== "CATALYST_VITE_MISSING") throw error
        return null
    }
}

function printReport(vite, findings, counts, scanned, elapsed) {
    const lines = [header("catalyst migrate check", `vite: ${vite?.version ?? "not installed"}`)]
    for (const { rule, severity, file, line, column, message, fix } of findings) {
        lines.push(
            `${GUTTER}${t.accent(`${file}:${line}:${column}`)}  ${SEVERITY[severity](severity)} ${t.dim(rule)}`,
            `${GUTTER}${message}`,
            `${GUTTER}${t.accent("fix")}  ${fix}`,
            ""
        )
    }
    const state = counts.error ? "fail" : counts.warning ? "warn" : "done"
    const errors = `${counts.error} ${counts.error === 1 ? "error" : "errors"}`
    const warnings = `${counts.warning} ${counts.warning === 1 ? "warning" : "warnings"}`
    lines.push(
        step(
            `${errors}, ${warnings}, ${counts.info} info — scanned ${scanned} files in ${(elapsed / 1000).toFixed(2)} s`,
            null,
            state
        ),
        ""
    )
    process.stdout.write(lines.join("\n"))
}

async function main(args) {
    if (args[0] !== "check" || args.length > 2 || (args.length === 2 && args[1] !== "--json")) {
        process.stderr.write(`${GUTTER}Usage: catalyst migrate check [--json]\n`)
        return 2
    }

    const started = performance.now()
    // A parent process can set cwd without updating the inherited PWD.
    const root = process.cwd()
    const vite = installedVite(root)
    const { findings, scanned } = await scan.scanApp(root, vite)
    const counts = { error: 0, warning: 0, info: 0 }
    for (const { severity } of findings) counts[severity]++
    if (args[1] === "--json") process.stdout.write(`${JSON.stringify(findings, null, 4)}\n`)
    else printReport(vite, findings, counts, scanned, performance.now() - started)
    return counts.error || counts.warning ? 1 : 0
}

try {
    process.exitCode = await main(process.argv.slice(2))
} catch (error) {
    process.stderr.write(`${GUTTER}${t.bad("error")} Migration check failed: ${error.message}\n`)
    process.exitCode = 2
}
