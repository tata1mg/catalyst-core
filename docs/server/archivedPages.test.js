import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ARCHIVED_PAGES, RENAMED_PAGES, archivedRedirects } from './archivedPages.js'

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

for (const [from, to] of Object.entries(RENAMED_PAGES)) {
    test(`${from} was renamed and still redirects to a live page`, () => {
        assert.equal(urls.has(from), false, 'old URL is still a page')
        assert.equal(urls.get(to)?.version, '1.x', `${to} is not a 1.x page`)
    })
}

test('redirect targets are encoded absolute paths', () => {
    for (const [from, to] of archivedRedirects()) {
        assert.ok(from.startsWith('/content/') && !from.includes(' '))
        assert.ok(to.startsWith('/') && !to.includes(' '))
    }
})

const walk = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name)
        return entry.isDirectory() ? walk(full) : [full]
    })

// Reads the raw markdown: the manifest's searchText drops link targets, so it
// cannot show a link. Only latest (content/) is scanned; versions/ keeps them.
const linksTo = (text, target) =>
    [encodeURI(target), target, target.replace(/ /g, '%20')].some((form) =>
        text.includes(form)
    )

test('latest content does not link to an archived page', () => {
    const offenders = walk(path.join(root, 'content'))
        .filter((file) => /\.mdx?$/.test(file))
        .filter((file) => {
            const text = fs.readFileSync(file, 'utf8')
            return Object.keys(ARCHIVED_PAGES).some((from) => linksTo(text, from))
        })
    assert.deepEqual(offenders, [])
})

test('the link detector sees a link when one exists', () => {
    const sample = '[x](/content/Guides%20and%20Tutorials/webpack-customization)'
    assert.ok(linksTo(sample, '/content/Guides and Tutorials/webpack-customization'))
})

test('archived and renamed URLs redirect over HTTP, keeping the query string', async () => {
    const { default: express } = await import('express')
    const { archivedRedirects, registerArchivedRedirects } = await import('./archivedPages.js')
    const app = express()
    registerArchivedRedirects(app)
    const server = app.listen(0)
    try {
        const { port } = server.address()
        for (const [from, to] of archivedRedirects()) {
            for (const suffix of ['', '/', '?utm_source=x']) {
                const res = await fetch(`http://127.0.0.1:${port}${from}${suffix}`, {
                    redirect: 'manual',
                })
                assert.equal(res.status, 301, from + suffix)
                const expected = suffix === '?utm_source=x' ? to + suffix : to
                assert.equal(res.headers.get('location'), expected, from + suffix)
            }
        }
    } finally {
        server.close()
    }
})
