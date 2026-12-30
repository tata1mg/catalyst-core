import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canonicalPathFor, legacyRedirect } from './legacyRedirects.js'

const cases = [
    ['/public_docs', '/'],
    ['/public_docs/', '/'],
    ['/public_docs/content/Introduction/getting-started', '/content/Introduction/getting-started'],
    // trailing slash dropped so the redirect lands on the canonical form
    ['/public_docs/content/Introduction/getting-started/', '/content/Introduction/getting-started'],
    // spaces stay percent-encoded
    [
        '/public_docs/content/Guides%20and%20Tutorials/First%20Catalyst%20App/installation/',
        '/content/Guides%20and%20Tutorials/First%20Catalyst%20App/installation',
    ],
    // the Docusaurus links that carried a newline inside a folder name
    [
        '/public_docs/content/Guides%20and%20Tutorials/First%20%0ACatalyst%20App/installation/',
        '/content/Guides%20and%20Tutorials/First%20Catalyst%20App/installation',
    ],
    [
        '/public_docs/content/Guides%20and%20Tutorials/First%0ACatalyst%20App/installation',
        '/content/Guides%20and%20Tutorials/First%20Catalyst%20App/installation',
    ],
    ['/public_docs/content/Core%20%0AConcepts/universal-app-state-management-flow', '/content/Core%20Concepts/universal-app-state-management-flow'],
    ['/private_docs/content/Routing/navigation/', '/content/Routing/navigation'],
    // encoded delimiters stay inside the path
    ['/public_docs/content/a%23b', '/content/a%23b'],
    ['/public_docs/content/what%3Fis', '/content/what%3Fis'],
    ['/public_docs/content/a%2Fb', '/content/a%2Fb'],
    // protocol-relative lookalikes must not become open redirects
    ['/public_docs//evil.com', '/evil.com'],
    ['/public_docs/\\evil.com', '/evil.com'],
    // renamed and archived paths resolve in a single hop
    [
        '/public_docs/content/Universal%20App/universal-app',
        '/content/Introduction/universal-app',
    ],
    [
        '/public_docs/content/Features%20and%20Customization/csrf',
        '/content/Best%20Practices/security',
    ],
    [
        '/public_docs/content/Migration/0.0.1-beta.4/',
        '/content/Migration/version-upgrades',
    ],
    [
        '/public_docs/content/Guides%20and%20Tutorials/webpack-customization',
        '/v/0/content/Guides%20and%20Tutorials/webpack-customization',
    ],
]

for (const [input, expected] of cases) {
    test(`canonicalPathFor ${input}`, () => {
        assert.equal(canonicalPathFor(input), expected)
    })
}

test('non-legacy paths are ignored', () => {
    assert.equal(canonicalPathFor('/content/fonts'), null)
    assert.equal(canonicalPathFor('/public_docs_extra/x'), null)
})

test('undecodable paths are rejected', () => {
    assert.equal(canonicalPathFor('/public_docs/%E0%A4%A'), null)
})

function run(path, originalUrl = path) {
    const out = {}
    const res = {
        redirect: (code, to) => Object.assign(out, { code, to }),
        status(code) {
            out.code = code
            return this
        },
        type() {
            return this
        },
        send: () => out,
    }
    let nexted = false
    legacyRedirect({ path, originalUrl }, res, () => (nexted = true))
    return { ...out, nexted }
}

test('middleware sends one 301 and keeps the query string', () => {
    const r = run('/public_docs/content/fonts/', '/public_docs/content/fonts/?utm=x')
    assert.equal(r.code, 301)
    assert.equal(r.to, '/content/fonts?utm=x')
})

test('middleware passes through normal requests', () => {
    assert.equal(run('/content/fonts').nexted, true)
})

test('middleware answers 400 for undecodable legacy paths', () => {
    const r = run('/public_docs/%E0%A4%A')
    assert.equal(r.code, 400)
    assert.equal(r.nexted, false)
})
