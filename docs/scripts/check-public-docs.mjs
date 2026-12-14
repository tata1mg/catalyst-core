import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { configKeys, files, inventory, json, read, transformSync } from './public-surface.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(process.env.DOCS_GATE_REPO ?? path.join(here, '../..'))
const docs = path.join(repo, 'docs')
const content = path.join(docs, 'content')
const contracts = path.join(here, '../contracts')
const mode = process.argv[2]
if (process.argv.length > 3 || (mode && !['--inventory', '--config-keys', '--report'].includes(mode))) {
    throw new Error('Usage: node docs/scripts/check-public-docs.mjs [--inventory|--config-keys|--report]')
}
if (mode === '--config-keys') {
    console.log(JSON.stringify(configKeys(repo), null, 2))
} else if (mode === '--inventory') {
    console.log(JSON.stringify(inventory(repo), null, 2))
} else {
    check()
}

function check() {
    const contract = json(path.join(contracts, 'public-surface.json'))
    const baseline = json(path.join(contracts, 'gate-baseline.json'))
    const items = inventory(repo)
    const byId = new Map(items.map((item) => [item.id, item]))
    const problems = new Map()
    const imports = new Map()
    for (const item of items.filter(({ kind }) => kind === 'export' || kind === 'hook')) {
        const [entry, symbol] = item.symbol.split(':')
        if (!imports.has(entry)) imports.set(entry, new Set())
        imports.get(entry).add(symbol)
    }
    function problem(id, message) {
        problems.set(id, message)
    }
    const docsFiles = files(content, /\.mdx?$/)
    const pages = new Map(docsFiles.map((file) => [path.relative(content, file), read(file)]))
    const ignored = new Set()
    for (const entry of contract.ignored) {
        if (!byId.has(entry.id) || !entry.reason?.trim() || ignored.has(entry.id)) {
            throw new Error(`Invalid or duplicate ignore: ${entry.id}`)
        }
        ignored.add(entry.id)
    }
    const mappings = new Set()
    const passing = new Set()
    const grouped = Object.groupBy(items, (item) => item.kind)
    if (!contract.entries.length || !items.length) throw new Error('Public docs contract and inventory must be nonempty')
    for (const entry of contract.entries) {
        const { id, source, page, anchor, changeType, verification } = entry
        if (mappings.has(id) || ignored.has(id)) throw new Error(`Duplicate contract or ignore overlap: ${id}`)
        mappings.add(id)
        const item = byId.get(id)
        if (!item || source !== item.source) {
            problem(`mapping:${id}`, `Invalid source mapping for ${id}: ${source}`)
            continue
        }
        const text = pages.get(page)
        if (!text || !anchor || !anchorExists(text, anchor) || !verification?.trim()
            || !['breaking', 'minor', 'major-feature', 'patch'].includes(changeType)) {
            problem(`mapping:${id}`, `Invalid page, anchor, change type or verification for ${id}`)
            continue
        }
        const label = item.kind === 'export' || item.kind === 'hook' ? item.symbol.split(':').at(-1) : item.symbol
        if (label !== 'default' && !mentions(text, label)) {
            problem(`mapping:${id}`, `${page} does not document ${label}`)
            continue
        }
        if (changeType === 'breaking' && !/^\d+\.\d+\.\d+$/.test(entry.migrationVersion ?? '')) {
            problem(`mapping:${id}`, `Breaking change ${id} requires a migrationVersion`)
            continue
        }
        passing.add(id)
    }
    for (const item of items) {
        if (!mappings.has(item.id) && !ignored.has(item.id)) {
            problem(`missing:${item.id}`, `${item.kind} ${item.symbol} has no doc page`)
        }
    }
    const configuration = pages.get('11-API Reference/02-Configuration.mdx') ?? ''
    const cli = pages.get('16-CLI.md') ?? ''
    for (const [kind, text] of [['config', configuration], ['cli', cli]]) {
        for (const item of grouped[kind] ?? []) {
            if (!mentions(text, item.symbol) && !ignored.has(item.id)) {
                problem(`reference:${item.id}`, `${item.symbol} missing from its ${kind} reference`)
            }
        }
    }

    const examples = checkExamples(pages, items, imports, problem)
    checkMigrations(pages, contract.entries, problem)

    const approved = new Set(baseline.ids)
    if (approved.size !== baseline.ids.length || !baseline.reason?.trim()) throw new Error('Invalid gate baseline')
    const failing = [...problems].filter(([id]) => !approved.has(id))
    if (mode === '--report') {
        console.log(JSON.stringify({ counts: Object.fromEntries(Object.entries(grouped).map(([kind, group]) => [kind, {
            total: group.length, documented: group.filter((item) => passing.has(item.id)).length, ignored: group.filter((item) => ignored.has(item.id)).length,
        }])), examples, problems: Object.fromEntries(problems) }, null, 2))
        return
    }
    for (const [kind, group] of Object.entries(grouped)) {
        console.log(`Docs ${kind}: ${group.filter((item) => passing.has(item.id)).length}/${group.length} mapped and valid`)
    }
    console.log(`Examples: ${examples.passed}/${examples.checked} passed static checks, ${examples.skipped} explicitly skipped`)
    console.log(`Existing baseline findings: ${problems.size - failing.length}; new findings: ${failing.length}`)
    for (const [id, message] of failing) console.error(`${id}: ${message}`)
    if (failing.length) process.exitCode = 1
}

function mentions(text, value) {
    const quoted = value.replace(/[.*+?^\${}()|[\]\\]/g, '\\$&')
    return new RegExp(`(?<![\\w:-])${quoted}(?![\\w:-])`).test(text)
}

function anchorExists(text, anchor) {
    if (text.includes(`id="${anchor}"`) || text.includes(`id='${anchor}'`)) return true
    return [...text.matchAll(/^#{1,6}\s+(.+)$/gm)].some(([, heading]) =>
        heading.toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu, '').trim().replace(/ /g, '-') === anchor)
}

function checkExamples(pages, items, imports, problem) {
    const counts = { checked: 0, passed: 0, skipped: 0 }
    const entrypoints = new Set(items.filter((item) => item.kind === 'entry').map((item) => item.symbol))
    for (const [page, text] of pages) {
        const lines = text.split(/\r?\n/)
        for (let i = 0; i < lines.length; i++) {
            const fence = /^\s*(`{3,}|~{3,})(.*)$/.exec(lines[i])
            if (!fence) continue
            const start = i + 1
            const [, delimiter, info] = fence
            const close = new RegExp(`^\\s*${delimiter[0]}{${delimiter.length},}\\s*$`)
            const snippet = []
            while (++i < lines.length && !close.test(lines[i])) snippet.push(lines[i])
            const loader = /^(jsx?|tsx?|json)\b/.exec(info.trim())?.[1]
            if (!loader) continue
            if (/\bno-check\b/.test(info)) {
                counts.skipped++
                continue
            }
            counts.checked++
            const raw = snippet.join('\n')
            const id = `example:${page}:${createHash('sha256').update(info.trim() + '\n' + raw).digest('hex').slice(0, 16)}`
            try {
                if (i >= lines.length) throw new Error('unclosed code fence')
                if (loader === 'json') JSON.parse(raw)
                else {
                    const { code } = transformSync(raw, { loader: loader === 'js' ? 'jsx' : loader, format: 'esm', sourcefile: `${page}:${start}` })
                    for (const [, target] of raw.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["'](catalyst-core(?:\/[^"']*)?)["']/g)) {
                        if (!entrypoints.has(target)) throw new Error(`unpublished import "${target}"`)
                    }
                    for (const [, names, target] of raw.matchAll(/import\s*\{([^}]+)\}\s*from\s*["'](catalyst-core(?:\/[^"']*)?)["']/g)) {
                        for (const part of names.split(',')) {
                            const name = part.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0]
                            if (name && !imports.get(target)?.has(name)) throw new Error(`unknown import "${name}" from "${target}"`)
                        }
                    }
                    const exported = [...code.matchAll(/^export\s*\{([^}]+)\}/gm)].flatMap(([, list]) =>
                        list.split(',').map((name) => name.trim().split(/\s+as\s+/).at(-1)))
                    for (const hook of ['preServerInit', 'addMiddlewares']) {
                        if (new RegExp(`\\b(?:function|const|let|var)\\s+${hook}\\b`).test(raw) && !exported.includes(hook)) {
                            throw new Error(`${hook} must be a named export`)
                        }
                    }
                    for (const fetcher of ['serverFetcher', 'clientFetcher']) {
                        if (exported.includes(fetcher)) throw new Error(`attach ${fetcher} to the page component, not a named export`)
                    }
                }
                counts.passed++
            } catch (error) {
                problem(id, `${page}:${start}: ${error.message.split('\n').at(-1) || error.message}`)
            }
        }
    }
    return counts
}

function checkMigrations(pages, entries, problem) {
    const changelog = read(path.join(repo, 'packages/catalyst-core/changelog.md'))
    const required = new Set(['1.3.4'])
    for (const [, version, major, minor] of changelog.matchAll(/^##\s+\[((\d+)\.(\d+)\.\d+)\]/gm)) {
        if (+major > 1 || (+major === 1 && +minor >= 4)) required.add(version)
    }
    const breaking = new Set(entries.filter((entry) => entry.changeType === 'breaking').map((entry) => entry.migrationVersion).filter(Boolean))
    for (const version of breaking) required.add(version)
    const migrationPages = [...pages].filter(([page]) => page.startsWith('12-Migration/'))
    for (const version of required) {
        const escaped = version.replaceAll('.', '\\.')
        const matches = migrationPages.filter(([page, text]) =>
            new RegExp(`(?:^|/)\\d+-(?:[0-9.]+-to-)?${escaped}\\.mdx?$`).test(page)
            || new RegExp(`^migration_to:\\s*["']?${escaped}["']?\\s*$`, 'm').test(text.slice(0, text.indexOf('\n---', 3) + 1)))
        const id = `migration:${version}`
        if (matches.length !== 1) {
            problem(id, `Expected one migration page for ${version}, found ${matches.length}`)
            continue
        }
        const [, text] = matches[0]
        const headings = [...text.matchAll(/^#{2,6}\s+(.+)$/gm)].map(([, heading]) => heading.trim().toLowerCase())
        const requiredHeadings = ['breaking changes', 'who is affected', 'how to resolve', 'before-after']
        if (requiredHeadings.some((heading) => !headings.includes(heading))) {
            problem(id, `Migration ${version} needs: ${requiredHeadings.join(', ')}`)
        } else if (breaking.has(version) && !/^#{2,6}\s+How to resolve\s*\n+(?!\s*#)\S/im.test(text)) {
            problem(id, `Migration ${version} needs a resolution for the breaking change`)
        }
    }
}
