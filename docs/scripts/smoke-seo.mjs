// Live SEO smoke test against a running docs server:
//   node scripts/smoke-seo.mjs http://localhost:3005
// Fails if any sitemap URL is not a direct 200 (a redirect or 404 in the sitemap
// is exactly what Search Console reports as "Page with redirect"/"Not found"),
// if legacy /public_docs URLs do not resolve in one 301 to a 200, or if an
// unknown page is not a 404.
const base = (process.argv[2] || 'http://localhost:3005').replace(/\/$/, '')
const failures = []
const fail = (msg) => {
    failures.push(msg)
    console.error(`FAIL ${msg}`)
}
// A stalled server must fail the check promptly, not hang the CI job.
const get = (url) =>
    fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10_000) })
// Read the body to the end so each connection is released before the next
// request (an unread body keeps it busy).
const probe = async (url) => {
    const res = await get(url)
    await res.arrayBuffer()
    return res
}

// /sitemap.xml is an index: the docs sitemap plus live error sitemaps.
const fetchSitemap = async (url) => {
    const res = await get(url)
    return { status: res.status, xml: await res.text() }
}
const locsOf = (xml) => [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1])
// Sitemap URLs carry the production origin; request the same path locally.
const localize = (loc) => base + new URL(loc).pathname

const index = await fetchSitemap(`${base}/sitemap.xml`)
if (index.status !== 200) fail(`sitemap.xml -> ${index.status}, want 200`)
if (!index.xml.includes('<sitemapindex')) fail('sitemap.xml is not a sitemap index')
const children = locsOf(index.xml)
if (!children.some((c) => c.includes('/sitemap-docs-'))) fail('sitemap index lists no docs section sitemaps')

// The error sitemaps read a live GitHub catalog. A run that exercised none of
// them has not tested the live path, so it fails unless the caller says the
// catalog is expected to be unreachable (SMOKE_ALLOW_NO_ERROR_SITEMAPS=1).
const allowNoErrorSitemaps = process.env.SMOKE_ALLOW_NO_ERROR_SITEMAPS === '1'
let errorSitemapsFetched = 0
let pagesChecked = 0
for (const child of children) {
    const sm = await fetchSitemap(localize(child))
    const isErrors = new URL(child).pathname.startsWith('/sitemap-errors-')
    if (sm.status === 503 && isErrors && allowNoErrorSitemaps) {
        console.warn(`WARN ${child} -> 503 (error catalog unreachable), skipped`)
        continue
    }
    if (sm.status !== 200) { fail(`${child} -> ${sm.status}`); continue }
    if (isErrors) errorSitemapsFetched++
    const urls = locsOf(sm.xml)
    if (urls.length === 0) fail(`${child} lists no URLs`)
    for (const loc of urls) {
        const res = await probe(localize(loc))
        if (res.status !== 200) fail(`sitemap URL ${loc} -> ${res.status}`)
        pagesChecked++
    }
}
if (errorSitemapsFetched === 0 && !allowNoErrorSitemaps) {
    fail('no live error sitemap was fetched (catalog unreachable? rerun, or set SMOKE_ALLOW_NO_ERROR_SITEMAPS=1)')
}
console.log(`sitemaps: ${children.length} sitemaps (${errorSitemapsFetched} error), ${pagesChecked} URLs checked`)

const legacy = [
    ['/public_docs/', '/'],
    [
        '/public_docs/content/Guides%20and%20Tutorials/First%20%0ACatalyst%20App/installation/',
        '/content/Guides%20and%20Tutorials/First%20Catalyst%20App/installation',
    ],
    [
        '/public_docs/content/Introduction/getting-started/',
        '/content/Introduction/getting-started',
    ],
    [
        '/public_docs/content/Universal%20App/universal-app',
        '/content/Introduction/universal-app',
    ],
    ['/v/0/', '/v/0/content/Introduction/why-catalyst'],
]
for (const [from, to] of legacy) {
    const res = await probe(base + from)
    const location = res.headers.get('location')
    if (res.status !== 301 || location !== to) {
        fail(`${from} -> ${res.status} ${location} (want 301 ${to})`)
        continue
    }
    const landed = await probe(base + location)
    if (landed.status !== 200) fail(`${location} -> ${landed.status}`)
}

// The error reference index is in the sitemap, so it must be a direct 200 (the
// loop above already requests it); unknown nested paths are not this test's
// business because they depend on the live GitHub catalog.

const missing = await probe(`${base}/content/definitely-not-a-page`)
if (missing.status !== 404) fail(`unknown page -> ${missing.status}, want 404`)

// Verify LLM discovery files and dedicated watch page return 200.
for (const [p, wantType] of [
    ['/llms.txt', 'text/plain'],
    ['/llms-full.txt', 'text/plain'],
    ['/releases/1.4.0/watch', 'text/html'],
]) {
    const res = await probe(`${base}${p}`)
    if (res.status !== 200) fail(`${p} -> ${res.status}, want 200`)
    const ct = res.headers.get('content-type') || ''
    if (!ct.includes(wantType)) fail(`${p} content-type -> ${ct}, want ${wantType}`)
}

// Verify trailing-slash and newly archived 301s.
for (const [from, to] of [
    ['/content/faqs/', '/content/faqs'],
    [
        '/content/Best%20Practices/android-build-optimization',
        '/v/0/content/Best%20Practices/android-build-optimization',
    ],
]) {
    const res = await probe(`${base}${from}`)
    const loc = res.headers.get('location')
    if (res.status !== 301 || loc !== to) {
        fail(`${from} -> ${res.status} ${loc} (want 301 ${to})`)
    }
}

if (failures.length) process.exit(1)
console.log('seo smoke OK')
