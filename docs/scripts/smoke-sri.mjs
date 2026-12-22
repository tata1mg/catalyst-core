// Live Subresource Integrity check against a running docs server:
//   node scripts/smoke-sri.mjs http://localhost:3005
// Verifies every Catalyst-rendered <script src> and <link rel="modulepreload">
// carries a sha384 integrity hash and crossorigin="anonymous", and that each
// hash matches the served asset bytes.
import crypto from 'node:crypto'

const base = (process.argv[2] || 'http://localhost:3005').replace(/\/$/, '')
const baseOrigin = new URL(base).origin
const failures = []
const fail = (msg) => {
    failures.push(msg)
    console.error(`FAIL ${msg}`)
}

const attr = (tag, name) => {
    // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp - name is only ever src, rel, href, integrity or crossorigin (see the callers below), never taken from the URL or the page; the script is run by CI or by hand against a docs server we start.
    const match = new RegExp(`\\b${name}=(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag)
    return match ? (match[1] ?? match[2] ?? '') : null
}

const isLocalAsset = (url) => {
    try {
        return new URL(url, base).origin === baseOrigin
    } catch {
        return false
    }
}

const routes = ['/', '/content/Introduction/why-catalyst', '/errors']
const hashedUrls = new Map()
let checkedTags = 0

for (const route of routes) {
    const res = await fetch(`${base}${route}`, {
        redirect: 'manual',
        signal: AbortSignal.timeout(10_000),
    })
    const html = await res.text()
    if (res.status !== 200) {
        fail(`${route} -> ${res.status}, want 200`)
        continue
    }

    const tags = [
        ...[...html.matchAll(/<script\b[^>]*>/gi)]
            .map((m) => m[0])
            .filter((tag) => attr(tag, 'src') !== null)
            .map((tag) => ({ kind: 'script', url: attr(tag, 'src'), tag })),
        ...[...html.matchAll(/<link\b[^>]*>/gi)]
            .map((m) => m[0])
            .filter((tag) => /\bmodulepreload\b/i.test(attr(tag, 'rel') || '') && attr(tag, 'href') !== null)
            .map((tag) => ({ kind: 'modulepreload', url: attr(tag, 'href'), tag })),
    ].filter(({ url }) => isLocalAsset(url))

    if (route === '/' && !tags.some((t) => t.kind === 'script')) {
        fail('/ rendered no same-origin <script src> tags')
    }
    if (route === '/' && !tags.some((t) => t.kind === 'modulepreload')) {
        fail('/ rendered no same-origin <link rel="modulepreload"> tags')
    }

    for (const { kind, url, tag } of tags) {
        checkedTags++
        const integrity = attr(tag, 'integrity')
        const crossorigin = attr(tag, 'crossorigin')
        if (!integrity || !/^sha384-[A-Za-z0-9+/]+={0,2}$/.test(integrity)) {
            fail(`${route}: ${kind} ${url} missing valid sha384 integrity (${integrity || 'none'})`)
            continue
        }
        if (crossorigin !== 'anonymous') {
            fail(`${route}: ${kind} ${url} missing crossorigin="anonymous" (${crossorigin || 'none'})`)
            continue
        }
        const assetUrl = new URL(url, base).href
        const prev = hashedUrls.get(assetUrl)
        if (prev && prev !== integrity) {
            fail(`${route}: conflicting integrity hashes for ${assetUrl}`)
        }
        hashedUrls.set(assetUrl, integrity)
    }
}

for (const [assetUrl, expected] of hashedUrls) {
    const res = await fetch(assetUrl, { signal: AbortSignal.timeout(10_000) })
    if (res.status !== 200) {
        fail(`${assetUrl} -> ${res.status}, want 200`)
        continue
    }
    const bytes = Buffer.from(await res.arrayBuffer())
    const actual = `sha384-${crypto.createHash('sha384').update(bytes).digest('base64')}`
    if (actual !== expected) {
        fail(`${assetUrl}: integrity mismatch (rendered ${expected}, served ${actual})`)
    }
}

if (failures.length) process.exit(1)
console.log(`sri smoke OK: ${checkedTags} tags (${hashedUrls.size} unique scripts) matched sha384`)
