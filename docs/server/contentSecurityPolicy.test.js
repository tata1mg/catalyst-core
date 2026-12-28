import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createServer } from 'node:http'
import { contentSecurityPolicy, setContentSecurityPolicy } from './contentSecurityPolicy.js'

const directive = (policy, name) =>
    policy.split('; ').find((part) => part.startsWith(`${name} `)) || ''

// catalyst-core nonces the <script> tags it renders but never its inline
// <style> (critical CSS, streamed route CSS). A nonce-only style-src makes the
// browser drop every inline style, so the whole site renders unstyled.
test('with a nonce, scripts are nonce-gated and inline styles stay allowed', () => {
    const policy = contentSecurityPolicy('abc123', "'sha256-xyz'")
    const script = directive(policy, 'script-src')
    const style = directive(policy, 'style-src')
    assert.match(script, /'nonce-abc123'/)
    assert.doesNotMatch(script, /'unsafe-inline'/)
    assert.match(style, /'unsafe-inline'/)
    assert.doesNotMatch(style, /nonce-/)
})

test('the renderer capability enables a matching style nonce', () => {
    const policy = contentSecurityPolicy('abc123', "'sha256-xyz'", true)
    assert.equal(directive(policy, 'style-src'), "style-src 'self' 'nonce-abc123'")
    assert.doesNotMatch(policy, /'unsafe-(inline|eval)'/)
})

test('terminal responses keep the deny-all policy and every no-fallback directive', async (t) => {
    const server = createServer((req, res) => {
        res.locals = { cspNonce: 'abc123', cspStyleNonceSupported: true }
        setContentSecurityPolicy(res, "'sha256-xyz'")
        if (req.url === '/img') {
            res.setHeader('Content-Security-Policy', "default-src 'none'")
            res.setHeader('Location', '/img/')
            res.statusCode = 301
        }
        res.end()
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    t.after(() => server.close())
    const base = `http://127.0.0.1:${server.address().port}`
    const response = await fetch(`${base}/img`, { redirect: 'manual' })
    assert.equal(response.status, 301)
    assert.equal(response.headers.get('content-security-policy'),
        "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
    const page = await fetch(base)
    assert.equal(page.headers.get('content-security-policy'), contentSecurityPolicy('abc123', "'sha256-xyz'", true))
})

test('without a nonce, inline scripts and styles are allowed instead of blocking the page', () => {
    const policy = contentSecurityPolicy(undefined, "'sha256-xyz'", true)
    assert.match(directive(policy, 'script-src'), /'unsafe-inline'/)
    assert.match(directive(policy, 'style-src'), /'unsafe-inline'/)
})

test('config template enables both CSP nonces and Subresource Integrity by default', () => {
    const template = JSON.parse(
        fs.readFileSync(new URL('../config/config_template.json', import.meta.url), 'utf8')
    )
    assert.equal(template.CSP_NONCE_ENABLE, true)
    assert.equal(template.SCRIPT_INTEGRITY_ENABLE, true)
})

test('embedded talks keep working: youtube-nocookie is an allowed frame source', () => {
    for (const nonce of ['abc123', undefined]) {
        const policy = contentSecurityPolicy(nonce, "'sha256-xyz'")
        // Exact source list: a substring match would also accept a lookalike host.
        const sources = directive(policy, 'frame-src').split(' ').slice(1)
        assert.deepEqual(sources, ['https://www.youtube-nocookie.com'])
    }
})
