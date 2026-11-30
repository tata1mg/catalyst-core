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

const sitemapRes = await get(`${base}/sitemap.xml`)
if (sitemapRes.status !== 200) fail(`sitemap.xml -> ${sitemapRes.status}, want 200`)
const sitemap = await sitemapRes.text()
const locs = [...sitemap.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1])
if (locs.length === 0) fail('sitemap.xml has no <loc> entries')

// Sitemap URLs carry the production origin; request the same path locally.
const localize = (loc) => base + new URL(loc).pathname
for (const loc of locs) {
    const res = await probe(localize(loc))
    if (res.status !== 200) fail(`sitemap URL ${loc} -> ${res.status}`)
}
console.log(`sitemap: ${locs.length} URLs checked`)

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

const missing = await probe(`${base}/content/definitely-not-a-page`)
if (missing.status !== 404) fail(`unknown page -> ${missing.status}, want 404`)

if (failures.length) process.exit(1)
console.log('seo smoke OK')
