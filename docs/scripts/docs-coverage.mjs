import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { inventory, json } from './public-surface.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const functionKinds = new Set(['hook', 'server-hook', 'export'])
const kinds = [...functionKinds, 'cli', 'config', 'entry']
const metrics = ['items', 'documented', 'tagged', 'excluded', 'untagged']

export function coverage(items, contract) {
    const pages = new Map(contract.entries.filter(({ page }) => page?.trim()).map(({ id, page }) => [id, page]))
    const ignored = new Set(contract.ignored.filter(({ reason }) => reason?.trim()).map(({ id }) => id))
    const totals = () => Object.fromEntries(metrics.map((metric) => [metric, 0]))
    const groups = Object.fromEntries(kinds.map((kind) => [kind, {
        ...totals(), taggable: functionKinds.has(kind),
    }]))
    const functions = totals()
    const byPage = new Map()
    const untagged = []
    for (const item of items) {
        const { id, kind, source } = item
        const group = groups[kind]
        const excluded = ignored.has(id)
        const tagged = !excluded && !!item.tags?.some(({ attached }) => attached)
        const page = pages.get(id)
        group.items++
        group.documented += Number(!!page && !excluded)
        group.tagged += Number(tagged)
        group.excluded += Number(excluded)
        group.untagged += Number(!excluded && !tagged)
        if (group.taggable && !excluded) {
            if (page) {
                const mapped = byPage.get(page) ?? { page, functions: 0, tagged: 0 }
                mapped.functions++
                mapped.tagged += Number(tagged)
                byPage.set(page, mapped)
            }
            if (!tagged) untagged.push({ id, source: source.split('#')[0] })
        }
    }
    for (const kind of functionKinds) {
        for (const metric of metrics) functions[metric] += groups[kind][metric]
    }
    const docsToFunctions = [...byPage.values()].sort((a, b) => b.functions - a.functions || a.page.localeCompare(b.page))
    return { groups, functions, docsToFunctions, untagged }
}

export function ratchet(groups, baseline) {
    const regressed = []
    const improved = []
    for (const kind of kinds) {
        const count = groups[kind].tagged
        const minimum = baseline[kind]
        if (!Number.isSafeInteger(minimum) || minimum < 0) throw new Error(`Invalid tag baseline for ${kind}`)
        if (count < minimum) regressed.push(`${kind}: ${count} < ${minimum}`)
        if (count > minimum) improved.push(`${kind}: ${count} > ${minimum}`)
    }
    return { regressed, improved }
}

function render(report, markdown) {
    const { groups, functions, docsToFunctions, untagged } = report
    const rows = Object.entries(groups).map(([kind, group]) => [
        kind, ...metrics.map((metric) => group[metric]), group.taggable ? '' : 'Not taggable yet',
    ])
    rows.push(['Function-level total', ...metrics.map((metric) => functions[metric]), ''])
    function table(headers, rows) {
        const all = [headers, ...rows]
        if (markdown) {
            const line = (cells) => `| ${cells.join(' | ')} |`
            return [line(headers), line(headers.map(() => '---')), ...rows.map(line)].join('\n')
        }
        const widths = headers.map((_, index) => Math.max(...all.map((row) => String(row[index]).length)))
        return all.map((row) => row.map((cell, index) => String(cell).padEnd(widths[index])).join('  ').trimEnd()).join('\n')
    }

    return [
        markdown ? '### @docs tag coverage' : '@docs tag coverage',
        table(['Kind', 'Items', 'Documented', 'Tagged', 'Excluded', 'Untagged', 'Notes'], rows),
        `Docs -> functions (top ${Math.min(15, docsToFunctions.length)} of ${docsToFunctions.length})`,
        table(['Page', 'Functions', 'Tagged'], docsToFunctions.slice(0, 15).map(({ page, functions, tagged }) => [page, functions, tagged])),
        'Untagged function-level items',
        untagged.slice(0, 30).map(({ id, source }) => `- ${id} (${source})`).join('\n') || 'None.',
        ...(untagged.length > 30 ? [`${untagged.length - 30} more.`] : []),
        ...report.ratchet.regressed.map((entry) => `Below tag baseline: ${entry}`),
        ...report.ratchet.improved.map((entry) => `Tag coverage increased. Raise the baseline for ${entry}.`),
    ].join('\n\n')
}

function main() {
    const { values } = parseArgs({ options: {
        json: { type: 'boolean' },
        summary: { type: 'boolean' },
        update: { type: 'boolean' },
    } })
    if (values.update && process.env.CI !== undefined) throw new Error('Update the tag baseline locally.')
    const repo = path.resolve(process.env.DOCS_GATE_REPO ?? path.join(here, '../..'))
    const contractDir = path.join(repo, 'docs/contracts')
    const baselineFile = path.join(contractDir, 'tag-coverage-baseline.json')
    const report = coverage(inventory(repo), json(path.join(contractDir, 'public-surface.json')))
    report.ratchet = ratchet(report.groups, json(baselineFile))
    if (values.update) {
        if (report.ratchet.regressed.length) throw new Error(`Cannot lower the tag baseline: ${report.ratchet.regressed.join(', ')}`)
        const updated = Object.fromEntries(kinds.map((kind) => [kind, report.groups[kind].tagged]))
        fs.writeFileSync(baselineFile, JSON.stringify(updated, null, 2) + '\n')
    }
    console.log(values.json ? JSON.stringify(report, null, 2) : render(report, false))
    if (values.summary && process.env.GITHUB_STEP_SUMMARY) {
        fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, render(report, true) + '\n')
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
