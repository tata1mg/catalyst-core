// Check a production docs server. Strict by default.
// Use --expect-style-fallback only for a deployment pinned to core without style nonces.
import { createHash } from 'node:crypto'

const [baseArg, ...flags] = process.argv.slice(2)
if (!baseArg || flags.some((flag) => flag !== '--expect-style-fallback')) {
    console.error('Usage: node scripts/check-csp.mjs <baseUrl> [--expect-style-fallback]')
    process.exit(1)
}
const base = new URL(baseArg)
const fallback = flags.includes('--expect-style-fallback')
const failures = []
const nonces = new Set()
const fail = (message) => failures.push(message)
const get = async (route) => {
    const response = await fetch(base.origin + route, { redirect: 'manual', signal: AbortSignal.timeout(15_000) })
    return { response, text: await response.text() }
}

function attributes(tag) {
    return new Map(
        [...tag.matchAll(/([^\s=/"'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>\x60]+)))?/g)].map(
            ([, name, double, single, bare]) => [name.toLowerCase(), double ?? single ?? bare ?? '']
        )
    )
}

function* htmlTags(html) {
    // Skip comments and the raw text inside script/style/title/textarea. Match
    // quoted attributes as a unit so an embedded > does not end the opening tag.
    const token = /<!--[\s\S]*?-->|<([a-z][\w:-]*)((?:[^"'<>]|"[^"]*"|'[^']*')*)>/gi
    const closeRaw = /<\/(script|style|title|textarea)\s*>/gi
    for (let match; (match = token.exec(html)); ) {
        if (!match[1]) continue
        const name = match[1].toLowerCase()
        let body = ''
        if (['script', 'style', 'title', 'textarea'].includes(name)) {
            closeRaw.lastIndex = token.lastIndex
            let closing
            do {
                closing = closeRaw.exec(html)
            } while (closing && closing[1].toLowerCase() !== name)
            body = html.slice(token.lastIndex, closing?.index ?? html.length)
            token.lastIndex = closing ? closeRaw.lastIndex : html.length
        }
        yield { name, attrs: attributes(match[2]), body }
    }
}

function allowedInline(sources, attrs, body) {
    const nonce = attrs.get('nonce')
    return (nonce && sources.includes(`'nonce-${nonce}'`)) ||
        ['sha256', 'sha384', 'sha512'].some((algorithm) =>
            sources.includes(`'${algorithm}-${createHash(algorithm).update(body).digest('base64')}'`)
        )
}

async function check(route, expected) {
    const { response, text } = await get(route)
    if (response.status !== expected) fail(`${route}: HTTP ${response.status}, wanted ${expected}`)
    const policy = response.headers.get('content-security-policy')
    if (!policy) {
        fail(`${route}: missing CSP`)
        return
    }
    const directives = new Map()
    for (const directive of policy.split(';')) {
        const [name, ...sources] = directive.trim().split(/\s+/)
        if (!name) continue
        if (directives.has(name)) fail(`${route}: duplicate ${name}`)
        directives.set(name, sources)
    }
    // ZAP 10055-13 lists exactly these directives.
    for (const name of ['base-uri', 'form-action', 'frame-ancestors']) {
        if (!directives.get(name)?.length) fail(`${route}: missing ${name}`)
    }
    for (const [name, sources] of directives) {
        if (sources.includes("'unsafe-eval'") ||
            (sources.includes("'unsafe-inline'") && !(fallback && name === 'style-src'))) {
            fail(`${route}: unsafe source in ${name}`)
        }
    }

    const script = directives.get('script-src') ?? []
    const style = directives.get('style-src') ?? []
    const denyAll = directives.get('default-src')?.join(' ') === "'none'" && !directives.has('script-src')
    if (!denyAll) {
        const scriptNonces = script.filter((source) => /^'nonce-[A-Za-z0-9+/_-]+={0,2}'$/.test(source))
        if (scriptNonces.length !== 1) fail(`${route}: expected one script nonce`)
        for (const nonce of scriptNonces) {
            if (nonces.has(nonce)) fail(`${route}: reused request nonce`)
            nonces.add(nonce)
            if (!fallback && !style.includes(nonce)) fail(`${route}: script and style nonces differ`)
        }
        if (fallback && !style.includes("'unsafe-inline'")) fail(`${route}: expected legacy style fallback`)
    }

    if (!response.headers.get('content-type')?.includes('text/html')) return
    for (const { name, attrs, body } of htmlTags(text.replace(/\r\n?/g, '\n'))) {
        if (attrs.has('style')) fail(`${route}: style attribute on <${name}>`)
        if (name !== 'style' && (name !== 'script' || attrs.has('src'))) continue
        // The published renderer emits inert JSON-LD without a nonce and
        // critical styles without a nonce. This exception is fallback-only.
        if (fallback && !denyAll && (name === 'style' || attrs.get('type') === 'application/ld+json')) continue
        const sources = directives.get(`${name}-src-elem`) ??
            directives.get(`${name}-src`) ?? directives.get('default-src') ?? []
        if (!allowedInline(sources, attrs, body)) fail(`${route}: inline <${name}> has no matching nonce or hash`)
    }
}

const locations = (xml) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, url]) => {
    const { pathname, search } = new URL(url)
    return pathname + search
})
const routes = new Map([
    ['/', 200], ['/releases', 200], ['/releases/1.4.0', 200],
    ['/errors', 200], ['/content/mcp-integration', 200],
    ['/content/csp-smoke-missing-page', 404], ['/img/csp-smoke-missing.svg', 404],
    ['/img', 301], ['/%', 400],
])

try {
    const index = await get('/sitemap.xml')
    const sitemaps = locations(index.text)
    if (index.response.status !== 200 || !sitemaps.length) fail('Cannot read sitemap index')
    for (const sitemap of sitemaps) {
        const result = await get(sitemap)
        const pages = locations(result.text)
        if (result.response.status !== 200 || !pages.length) fail(`Cannot read ${sitemap}`)
        for (const page of pages) routes.set(page, 200)
    }
    for (const [route, status] of routes) await check(route, status)
    await check('/', 200)
} catch (error) {
    fail(error.message)
}
for (const message of failures) console.error(`FAIL ${message}`)
console.log(`CSP ${fallback ? 'explicit style fallback' : 'strict'}: ${routes.size} URLs, ${nonces.size} unique nonces, ${failures.length} failures`)
if (failures.length) process.exitCode = 1
