import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { coverage, ratchet } from './docs-coverage.mjs'
import { docsTags, inventory, json } from './public-surface.mjs'

const repo = fileURLToPath(new URL('../..', import.meta.url))
const baseline = json(path.join(repo, 'docs/contracts/tag-coverage-baseline.json'))
const contract = json(path.join(repo, 'docs/contracts/public-surface.json'))

test('the JSON report matches inventory and attached tags', () => {
    const report = JSON.parse(execFileSync(process.execPath, [
        path.join(repo, 'docs/scripts/docs-coverage.mjs'), '--json',
    ], { encoding: 'utf8', env: { ...process.env, DOCS_GATE_REPO: repo } }))
    const items = inventory(repo)
    const excluded = new Set(contract.ignored.filter(({ reason }) => reason?.trim()).map(({ id }) => id))
    const attached = new Set(docsTags(repo, items).filter((tag) => tag.attached).map(({ id }) => id))
    for (const [kind, counts] of Object.entries(report.groups)) {
        const group = items.filter((item) => item.kind === kind)
        assert.equal(counts.items, group.length, kind)
        assert.equal(counts.tagged, group.filter(({ id }) => attached.has(id) && !excluded.has(id)).length, kind)
        assert.equal(counts.excluded, group.filter(({ id }) => excluded.has(id)).length, kind)
        assert.equal(counts.untagged, counts.items - counts.tagged - counts.excluded, kind)
    }
    for (const metric of ['items', 'documented', 'tagged', 'excluded', 'untagged']) {
        const expected = Object.values(report.groups).filter(({ taggable }) => taggable)
            .reduce((total, group) => total + group[metric], 0)
        assert.equal(report.functions[metric], expected, metric)
    }
    assert.equal(report.docsToFunctions.reduce((total, page) => total + page.functions, 0), report.functions.documented)
    assert.equal(report.untagged.length, report.functions.untagged)
})

test('tagged counts meet the committed minima', () => {
    const report = coverage(inventory(repo), contract)
    assert.deepEqual(ratchet(report.groups, baseline).regressed, [])
})

test('the ratchet detects lost tags and accepts additional tags', (t) => {
    const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-tag-coverage-'))
    t.after(() => fs.rmSync(fixture, { force: true, recursive: true }))
    const pkg = 'packages/catalyst-core'
    const source = pkg + '/src/index.js'
    fs.mkdirSync(path.join(fixture, pkg, 'bin'), { recursive: true })
    fs.mkdirSync(path.join(fixture, pkg, 'src'), { recursive: true })
    fs.writeFileSync(path.join(fixture, pkg, 'bin/catalyst.js'), '')
    const items = ['one', 'two'].map((name) => ({
        id: `export:catalyst-core:${name}`, kind: 'export',
        symbol: `catalyst-core:${name}`, source: `${source}#catalyst-core:${name}`,
    }))
    const fixtureContract = {
        entries: items.map(({ id }) => ({ id, page: 'example.md' })),
        ignored: [],
    }
    const minimum = { hook: 0, 'server-hook': 0, export: 1, cli: 0, config: 0, entry: 0 }
    function check(taggedNames) {
        fs.writeFileSync(path.join(fixture, source), ['one', 'two'].map((name) =>
            (taggedNames.includes(name) ? `/** @docs export:catalyst-core:${name} */\n` : '')
                + `export function ${name}() {}\n`).join('\n'))
        const tags = docsTags(fixture, items)
        const withTags = items.map((item) => ({ ...item, tags: tags.filter(({ id }) => id === item.id) }))
        return ratchet(coverage(withTags, fixtureContract).groups, minimum)
    }

    assert.deepEqual(check(['one']), { regressed: [], improved: [] })
    assert.deepEqual(check([]), { regressed: ['export: 0 < 1'], improved: [] })
    assert.deepEqual(check(['one', 'two']), { regressed: [], improved: ['export: 2 > 1'] })
})
