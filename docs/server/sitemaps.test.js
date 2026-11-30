import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
    buildSitemapIndex,
    buildErrorsSitemap,
    categoriesOf,
    codesOf,
    categorySlug,
    categoryForSlug,
    errorSitemapPath,
    createSitemapHandlers,
} from './sitemaps.js'

const origin = 'https://catalyst.1mg.com'
const catalog = {
    'NATIVE-10': { category: 'NATIVE' },
    'NATIVE-2': { category: 'NATIVE' },
    'IOS-001': { category: 'IOS' },
    'PRE-1': { category: 'PREFLIGHT' },
}

test('categories and codes come from the catalog, sorted', () => {
    assert.deepEqual(categoriesOf(catalog), ['IOS', 'NATIVE', 'PREFLIGHT'])
    assert.deepEqual(codesOf(catalog, 'NATIVE'), ['NATIVE-2', 'NATIVE-10'])
    assert.deepEqual(categoriesOf(null), [])
})

test('slugs are lowercase file-name parts and map back to a category', () => {
    assert.equal(categorySlug('PREFLIGHT'), 'preflight')
    assert.equal(errorSitemapPath('NATIVE'), '/sitemap-errors-native.xml')
    assert.equal(categoryForSlug('native', ['IOS', 'NATIVE']), 'NATIVE')
    assert.equal(categoryForSlug('nope', ['IOS', 'NATIVE']), null)
})

const docsSections = [
    { name: 'Introduction', slug: 'introduction' },
    { name: 'Guides and Tutorials', slug: 'guides-and-tutorials' },
]

test('the index lists every docs section sitemap and one sitemap per error category', () => {
    const xml = buildSitemapIndex({ origin, docsSections, categories: ['IOS', 'NATIVE'] })
    assert.match(xml, /<sitemapindex xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/)
    const locs = [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1])
    assert.deepEqual(locs, [
        `${origin}/sitemap-docs-introduction.xml`,
        `${origin}/sitemap-docs-guides-and-tutorials.xml`,
        `${origin}/sitemap-errors-ios.xml`,
        `${origin}/sitemap-errors-native.xml`,
    ])
})

test('a category sitemap lists exact-case, encoded code URLs', () => {
    const xml = buildErrorsSitemap({ origin, category: 'NATIVE', codes: ['NATIVE-2', 'NATIVE-10'] })
    const locs = [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1])
    assert.deepEqual(locs, [`${origin}/errors/NATIVE/NATIVE-2`, `${origin}/errors/NATIVE/NATIVE-10`])
})

test('XML-significant characters are escaped', () => {
    const xml = buildErrorsSitemap({ origin, category: 'A&B', codes: ['X<1>'] })
    assert.ok(!/<loc>[^<]*[<>][^<]*<\/loc>/.test(xml))
    assert.match(xml, /A%26B\/X%3C1%3E/)
})

const fakeRes = () => {
    const r = { headers: {}, status(c) { r.code = c; return r }, type(t) { r.contentType = t; return r }, send(b) { r.body = b; return r }, setHeader(k, v) { r.headers[k] = v } }
    return r
}
const handlers = (loadCatalog) =>
    createSitemapHandlers({
        origin,
        docsSections: () => docsSections,
        sendDocsSitemap: (res, slug) => res.send(`DOCS:${slug}`),
        loadCatalog,
    })

test('index handler serves categories from the live catalog', async () => {
    const res = fakeRes()
    await handlers(async () => ({ ok: true, data: catalog })).index({}, res)
    assert.equal(res.contentType, 'application/xml')
    assert.match(res.body, /sitemap-errors-preflight\.xml/)
    assert.equal(res.headers['Cache-Control'], 'public, max-age=300')
})

test('docs handler serves a known section and 404s an unknown one', async () => {
    const h = handlers(async () => ({ ok: true, data: catalog }))
    const ok = fakeRes()
    await h.docs({ params: ['routing-nope'] }, ok)
    assert.equal(ok.code, 404)
    const known = fakeRes()
    await h.docs({ params: ['introduction'] }, known)
    assert.equal(known.body, 'DOCS:introduction')
    // slugs are matched against the build's list, so a path-like slug never reaches the file system
    const evil = fakeRes()
    await h.docs({ params: ['../../etc/passwd'] }, evil)
    assert.equal(evil.code, 404)
})

test('errors handler lists a category, 404s an unknown one', async () => {
    const h = handlers(async () => ({ ok: true, data: catalog }))
    const ok = fakeRes()
    await h.errors({ params: ['ios'] }, ok)
    assert.match(ok.body, /\/errors\/IOS\/IOS-001</)
    const bad = fakeRes()
    await h.errors({ params: ['nope'] }, bad)
    assert.equal(bad.code, 404)
})

test('a GitHub outage serves the last good catalog, and 503s only with none', async () => {
    let up = true
    const h = handlers(async () => (up ? { ok: true, data: catalog } : { ok: false, reason: 'down' }))
    // down from the start: index still serves the docs sitemap, a category 503s
    up = false
    const idx = fakeRes()
    await h.index({}, idx)
    assert.match(idx.body, /sitemap-docs-introduction\.xml/)
    assert.ok(!/sitemap-errors-/.test(idx.body))
    const none = fakeRes()
    await h.errors({ params: ['ios'] }, none)
    assert.equal(none.code, 503)
    assert.equal(none.headers['Retry-After'], '300')
    // once it has loaded, an outage keeps serving the last good data
    up = true
    await h.index({}, fakeRes())
    up = false
    const stale = fakeRes()
    await h.errors({ params: ['ios'] }, stale)
    assert.match(stale.body, /IOS-001/)
})
