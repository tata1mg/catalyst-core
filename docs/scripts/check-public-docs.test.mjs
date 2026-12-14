import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { anchorSection, fenceLoader, mentions, validateImports } from './public-docs-markdown.mjs'
import { configKeys, docsTags } from './public-surface.mjs'

const script = fileURLToPath(new URL('./check-public-docs.mjs', import.meta.url))
const source = path.resolve(process.env.DOCS_GATE_REPO ?? path.dirname(script) + '/../..')

test('legacy pages are excluded and a new bad latest example fails', (t) => {
    const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'catalyst-doc-gate-'))
    t.after(() => fs.rmSync(fixture, { recursive: true, force: true }))
    for (const dir of ['docs/content', 'packages/catalyst-core/src',
        'packages/catalyst-core/bin', 'packages/create-catalyst-app/templates/common/config']) {
        fs.cpSync(path.join(source, dir), path.join(fixture, dir), { recursive: true })
    }
    for (const file of ['package.json', 'changelog.md']) {
        const rel = path.join('packages/catalyst-core', file)
        fs.copyFileSync(path.join(source, rel), path.join(fixture, rel))
    }
    const run = (...args) => spawnSync(process.execPath, [script, ...args], {
        encoding: 'utf8',
        env: { ...process.env, DOCS_GATE_REPO: fixture },
    })
    const first = run('--report')
    assert.equal(first.status, 0, first.stderr)
    const legacy = path.join(fixture, 'docs/versions/0/content')
    fs.mkdirSync(legacy, { recursive: true })
    const wrong = '\n```js\nexport const serverFetcher = () => {}\n```\n'
    fs.writeFileSync(path.join(legacy, 'legacy.md'), wrong)
    const excluded = run('--report')
    assert.equal(excluded.status, 0, excluded.stderr)
    assert.equal(excluded.stdout, first.stdout)
    fs.writeFileSync(path.join(fixture, 'docs/content/test-gate.md'), wrong)
    const rejected = run()
    assert.equal(rejected.status, 1, rejected.stderr)
    assert.match(rejected.stderr, /test-gate\.md.*attach serverFetcher/)
    const changelog = path.join(fixture, 'packages/catalyst-core/changelog.md')
    fs.appendFileSync(changelog, '\n## [9.0.0] - 2099-01-01\n')
    const migration = run('--report')
    assert.equal(migration.status, 0, migration.stderr)
    assert.match(JSON.parse(migration.stdout).problems['migration:9.0.0'], /one migration page/)
    const keys = new Set(configKeys(fixture).map(({ symbol }) => symbol))
    for (const key of ['SENTRY_CONFIG', 'CSP_NONCE_ENABLE', 'SCRIPT_INTEGRITY_ENABLE',
        'WEBVIEW_CONFIG.cache.maxAge', 'WEBVIEW_CONFIG.android.security.mode']) {
        assert.ok(keys.has(key), key)
    }
    assert.ok(!keys.has('WEBVIEW_CONFIG.android.security.googleToken'), 'commented native readers are excluded')
    const publicIndex = 'packages/catalyst-core/src/index.tsx'
    const id = 'export:catalyst-core:fixtureOnly'
    fs.appendFileSync(path.join(fixture, publicIndex), `\n/** @docs ${id} */\nexport const fixtureOnly = true\n`)
    const tags = docsTags(fixture, [{ id, kind: 'export', symbol: 'catalyst-core:fixtureOnly', source: `${publicIndex}#catalyst-core:fixtureOnly` }])
    assert.ok(tags.some((tag) => tag.id === id && tag.attached))
    const tagged = run('--report')
    assert.equal(tagged.status, 0, tagged.stderr)
    assert.match(Object.keys(JSON.parse(tagged.stdout).problems).join(' '), /tag-unknown:export:catalyst-core:fixtureOnly/)
})

test('documentation evidence is formatted code in the mapped section', () => {
    const markdown = [
        '## Unrelated {#custom-id}',
        'Plain prose mentions build, AI_CONFIG, split and useBattery.',
        '### Nested',
        '`serve`',
        '## Actual',
        '`build` `AI_CONFIG` `split()` `useBattery`',
    ].join('\n')
    const unrelated = anchorSection(markdown, 'custom-id')
    assert.ok(unrelated)
    assert.ok(mentions(unrelated, 'serve'))
    for (const symbol of ['build', 'AI_CONFIG', 'split', 'useBattery']) {
        assert.equal(mentions(unrelated, symbol), false, symbol)
        assert.ok(mentions(anchorSection(markdown, 'actual'), symbol))
    }
    assert.equal(anchorSection(markdown, 'missing'), null)
})

test('fence aliases and default and namespace imports are checked', () => {
    for (const info of ['javascript', 'mjs', 'cjs']) assert.equal(fenceLoader(info), 'jsx')
    assert.equal(fenceLoader('typescript title="example"'), 'tsx')
    const entrypoints = new Set(['catalyst-core/errors', 'catalyst-core/WebBridge'])
    const exports = new Map([
        ['catalyst-core/errors', new Set(['CatalystError'])],
        ['catalyst-core/WebBridge', new Set(['default'])],
    ])
    assert.doesNotThrow(() => validateImports(
        'import Bridge from "catalyst-core/WebBridge"; import * as E from "catalyst-core/errors"; new E.CatalystError();', entrypoints, exports
    ))
    assert.throws(() => validateImports('import E from "catalyst-core/errors";', entrypoints, exports), /missing default/)
    assert.throws(() => validateImports(
        'import * as E from "catalyst-core/errors"; E.NotReal();', entrypoints, exports
    ), /unknown namespace member/)
})
