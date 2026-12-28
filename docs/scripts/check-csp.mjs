// Check the CSP of a running production docs server.
import { createHash } from 'node:crypto'

const [baseArg, ...flags] = process.argv.slice(2)
if (!baseArg || flags.length) {
    console.error('Usage: node scripts/check-csp.mjs <baseUrl>')
    process.exit(1)
}
const base = new URL(baseArg)
const failures = []
const nonces = new Set()
const fail = (message) => failures.push(message)
const urlFor = (route) => base.origin + route
const get = async (route) => {
    const url = urlFor(route)
    try {
        const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15_000) })
        return { response, text: await response.text() }
    } catch (error) {
        fail(`${url}: ${error.message}`)
        return null
    }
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
    const result = await get(route)
    if (!result) return
    const { response, text } = result
    if (response.status !== expected) fail(`${urlFor(route)}: HTTP ${response.status}, wanted ${expected}`)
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
            sources.includes("'unsafe-inline'")) {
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
            if (!style.includes(nonce)) fail(`${route}: script and style nonces differ`)
        }
    }

    if (!response.headers.get('content-type')?.includes('text/html')) return
    for (const { name, attrs, body } of htmlTags(text.replace(/\r\n?/g, '\n'))) {
        if (attrs.has('style')) fail(`${route}: style attribute on <${name}>`)
        if (name !== 'style' && (name !== 'script' || attrs.has('src'))) continue
        const sources = directives.get(`${name}-src-elem`) ??
            directives.get(`${name}-src`) ?? directives.get('default-src') ?? []
        if (!allowedInline(sources, attrs, body)) fail(`${route}: inline <${name}> has no matching nonce or hash`)
    }
}

const locations = (xml) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, url]) => {
    const { pathname, search } = new URL(url)
    return pathname + search
})

async function readSitemap(route) {
    const result = await get(route)
    if (!result) return []
    try {
        if (result.response.status !== 200) throw new Error(`HTTP ${result.response.status}, wanted 200`)
        const pages = locations(result.text)
        if (!pages.length) throw new Error('no sitemap locations found')
        return pages
    } catch (error) {
        fail(`${urlFor(route)}: ${error.message}`)
        return []
    }
}

const routes = new Map([
    ['/', 200], ['/releases', 200], ['/releases/1.4.0', 200],
    ['/errors', 200], ['/content/mcp-integration', 200],
    ['/content/csp-smoke-missing-page', 404], ['/img/csp-smoke-missing.svg', 404],
    ['/img', 301], ['/%', 400],
])

for (const sitemap of await readSitemap('/sitemap.xml')) {
    for (const page of await readSitemap(sitemap)) routes.set(page, 200)
}

const pending = routes.entries()
await Promise.all(Array.from({ length: 8 }, async () => {
    for (const [route, status] of pending) await check(route, status)
}))
await check('/', 200)

for (const message of failures) console.error(`FAIL ${message}`)
console.log(`CSP strict: ${routes.size} URLs, ${nonces.size} unique nonces, ${failures.length} failures`)
if (failures.length) process.exitCode = 1
