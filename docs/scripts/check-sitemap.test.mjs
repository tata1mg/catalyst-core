// Run after `npm run docs:generate` (the npm "test" script does this).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const sitemap = fs.readFileSync(path.join(root, 'public/sitemap-docs.xml'), 'utf8')
const manifest = JSON.parse(
    fs.readFileSync(path.join(root, 'src/js/generated/docsManifest.json'), 'utf8')
)
const locs = [...sitemap.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1])
const origin = (process.env.SITE_URL || 'https://catalyst.1mg.com').replace(/\/$/, '')

test('sitemap is not empty and has no duplicates', () => {
    assert.ok(locs.length > 0)
    assert.equal(new Set(locs).size, locs.length)
})

test('every URL is absolute, percent-encoded, slash-less and not legacy', () => {
    for (const loc of locs) {
        const parsed = new URL(loc)
        assert.equal(parsed.origin, new URL(origin).origin, loc)
        // Compare the raw text after the origin: it must stay percent-encoded.
        const p = loc.slice(parsed.origin.length)
        assert.ok(!/[\s]/.test(loc), `raw whitespace in ${loc}`)
        assert.ok(!/%0A/i.test(loc), `newline in ${loc}`)
        assert.ok(!/^\/(public|private)_docs/.test(p), `legacy prefix in ${loc}`)
        assert.ok(p === '' || !p.endsWith('/'), `trailing slash in ${loc}`)
    }
})

test('every manifest page of the latest version is listed', () => {
    const listed = new Set(locs.map((l) => decodeURI(l.slice(origin.length)) || '/'))
    const latest = manifest.filter((p) => p.version?.latest !== false && !p.url.startsWith('/v/'))
    for (const page of latest) {
        assert.ok(listed.has(page.url), `${page.url} missing from sitemap`)
    }
})

test('the error reference index is listed (its code pages are in the live error sitemaps)', () => {
    assert.ok(locs.includes(`${origin}/errors`), '/errors missing from sitemap-docs.xml')
})

test('the build writes no static sitemap.xml that would shadow the live index', () => {
    assert.equal(fs.existsSync(path.join(root, 'public/sitemap.xml')), false)
})

test('sitemap does not list versioned or redirecting URLs', () => {
    for (const loc of locs) {
        assert.ok(!/\/v\/\d+\//.test(loc), loc)
        assert.ok(!/\/content\/releases$/.test(loc), loc)
    }
})
