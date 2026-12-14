import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ARCHIVED_PAGES, archivedRedirects } from './archivedPages.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(
    fs.readFileSync(path.join(root, 'src/js/generated/docsManifest.json'), 'utf8')
)
const urls = new Map(manifest.map((page) => [page.url, page]))

for (const [from, to] of Object.entries(ARCHIVED_PAGES)) {
    test(`${from} is gone from latest and archived in 0.x`, () => {
        assert.equal(urls.has(from), false, 'still published in latest')
        assert.equal(urls.get(to)?.version, '0.x', `${to} missing from 0.x`)
    })
}

test('redirect targets are encoded absolute paths', () => {
    for (const [from, to] of archivedRedirects()) {
        assert.ok(from.startsWith('/content/') && !from.includes(' '))
        assert.ok(to.startsWith('/v/0/content/') && !to.includes(' '))
    }
})

test('latest content does not link to an archived page', () => {
    const offenders = manifest
        .filter((page) => page.version !== '0.x')
        .filter((page) =>
            Object.keys(ARCHIVED_PAGES).some((from) =>
                JSON.stringify(page.searchText ?? '').includes(encodeURI(from))
            )
        )
        .map((page) => page.url)
    assert.deepEqual(offenders, [])
})
