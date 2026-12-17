// Run after `npm run docs:generate` (the npm "test" script does this).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
// One sitemap per sidebar section (see emitSeoFiles); together they list every page.
const publicDir = path.join(root, 'public')
const sectionFiles = fs
    .readdirSync(publicDir)
    .filter((f) => /^sitemap-docs-[a-z0-9-]+\.xml$/.test(f))
    .sort()
const sitemap = sectionFiles
    .map((f) => fs.readFileSync(path.join(publicDir, f), 'utf8'))
    .join('\n')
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
    assert.equal(fs.existsSync(path.join(publicDir, 'sitemap.xml')), false)
    assert.equal(fs.existsSync(path.join(publicDir, 'sitemap-docs.xml')), false)
})

test('section sitemaps match sitemap-sections.json and stay under the 50,000 URL limit', () => {
    const sections = JSON.parse(fs.readFileSync(path.join(publicDir, 'sitemap-sections.json'), 'utf8'))
    assert.deepEqual(
        sections.map((s) => `sitemap-docs-${s.slug}.xml`).sort(),
        sectionFiles
    )
    for (const section of sections) {
        const xml = fs.readFileSync(path.join(publicDir, `sitemap-docs-${section.slug}.xml`), 'utf8')
        const n = [...xml.matchAll(/<loc>/g)].length
        assert.equal(n, section.urls, `${section.slug}: manifest says ${section.urls}, file has ${n}`)
        assert.ok(n > 0 && n <= 50000, `${section.slug}: ${n} URLs`)
    }
})

test('each docs page is in the sitemap of its own sidebar section', () => {
    const slugOf = (name) => String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    for (const page of manifest.filter((p) => !p.url.startsWith('/v/'))) {
        const section = slugOf(page.categories?.[0] ?? 'General')
        const xml = fs.readFileSync(path.join(publicDir, `sitemap-docs-${section}.xml`), 'utf8')
        assert.ok(xml.includes(encodeURI(page.url).replace(/&/g, '&amp;')), `${page.url} not in sitemap-docs-${section}.xml`)
    }
})

test('sitemap does not list versioned or redirecting URLs', () => {
    for (const loc of locs) {
        assert.ok(!/\/v\/\d+\//.test(loc), loc)
        assert.ok(!/\/content\/releases$/.test(loc), loc)
    }
})
