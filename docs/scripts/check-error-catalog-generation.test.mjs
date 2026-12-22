import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

test('docs generation fails early for a missing, malformed, or empty error catalog', (t) => {
    const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-error-catalog-'))
    t.after(() => fs.rmSync(fixture, { force: true, recursive: true }))
    for (const file of ['scripts/generate-docs-manifest.mjs', 'scripts/remark-admonitions.mjs',
        'server/sectionSlug.mjs', 'src/js/data/errorsRoute.js']) {
        const destination = path.join(fixture, 'docs', file)
        fs.mkdirSync(path.dirname(destination), { recursive: true })
        fs.copyFileSync(new URL(`../${file}`, import.meta.url), destination)
    }
    fs.symlinkSync(new URL('../node_modules', import.meta.url), path.join(fixture, 'docs/node_modules'), 'dir')
    fs.mkdirSync(path.join(fixture, 'errors'))
    const run = (expected) => {
        const result = spawnSync(process.execPath, [
            path.join(fixture, 'docs/scripts/generate-docs-manifest.mjs'),
        ], { encoding: 'utf8' })
        assert.equal(result.status, 1, result.stderr)
        assert.match(result.stderr, expected)
        assert.equal(fs.existsSync(path.join(fixture, 'docs/src/js/generated/errorsCatalog.js')), false)
    }
    run(/Cannot read errors\/index\.json: ENOENT/)
    fs.writeFileSync(path.join(fixture, 'errors/index.json'), '{')
    run(/Cannot read errors\/index\.json:/)
    fs.writeFileSync(path.join(fixture, 'errors/index.json'), '{}')
    run(/errors\/index\.json has no valid error entries/)
})
