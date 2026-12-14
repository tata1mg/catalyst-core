import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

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
})
