import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveErrorRequest, errorPageMeta, sanitizeCatalog, lookupEntry, isCrawler, looksLikeErrorCode } from './errorsRoute.js'

const catalog = {
    'NATIVE-001': {
        category: 'NATIVE',
        message: 'config not found in config folder',
        details: 'A config object must be exported.',
        suggestedAction: 'Create config/config.json.',
    },
    'PREFLIGHT-002': { category: 'PREFLIGHT', message: 'm', details: '', suggestedAction: '' },
}

test('exact category and code is ok', () => {
    const r = resolveErrorRequest(catalog, { category: 'NATIVE', code: 'NATIVE-001' })
    assert.equal(r.kind, 'ok')
    assert.equal(r.entry.category, 'NATIVE')
})

test('wrong-case category or code redirects to the canonical URL', () => {
    for (const req of [
        { category: 'native', code: 'NATIVE-001' },
        { category: 'NATIVE', code: 'native-001' },
        { category: 'Native', code: 'Native-001' },
    ]) {
        assert.deepEqual(resolveErrorRequest(catalog, req), {
            kind: 'redirect',
            to: '/errors/NATIVE/NATIVE-001',
        })
    }
})

test('right code under the wrong category redirects to its own category', () => {
    assert.deepEqual(resolveErrorRequest(catalog, { category: 'IOS', code: 'NATIVE-001' }), {
        kind: 'redirect',
        to: '/errors/NATIVE/NATIVE-001',
    })
})

test('unknown codes are not found', () => {
    for (const req of [
        { category: 'FOO', code: 'BAR' },
        { category: 'NATIVE', code: 'NATIVE-999' },
        { category: 'NATIVE' },
        {},
    ]) {
        assert.equal(resolveErrorRequest(catalog, req).kind, 'notFound')
    }
    assert.equal(resolveErrorRequest(null, { category: 'NATIVE', code: 'NATIVE-001' }).kind, 'notFound')
})

test('prototype keys are not codes', () => {
    assert.equal(resolveErrorRequest(catalog, { category: 'X', code: 'constructor' }).kind, 'notFound')
    assert.equal(resolveErrorRequest(catalog, { category: 'X', code: '__proto__' }).kind, 'notFound')
})

test('title and description lead with the catalog message', () => {
    const m = errorPageMeta('NATIVE-001', catalog['NATIVE-001'])
    assert.equal(m.title, 'NATIVE-001: config not found in config folder | Catalyst')
    assert.equal(
        m.description,
        'config not found in config folder A config object must be exported. Create config/config.json.'
    )
})

test('long text is clipped and an empty entry still gets a description', () => {
    const long = errorPageMeta('X-1', { message: 'm'.repeat(100), details: 'd'.repeat(300), suggestedAction: '' })
    assert.ok(long.title.length <= 70, long.title)
    assert.ok(long.description.length <= 155)
    assert.match(errorPageMeta('X-2', { message: 'boom', details: '', suggestedAction: '' }).description, /boom/)
    assert.equal(errorPageMeta('NOPE', null).title, 'NOPE | Catalyst Errors')
})

test('sanitizeCatalog keeps well-formed entries and drops the rest', () => {
    const { catalog: clean, dropped } = sanitizeCatalog({
        'A-1': { category: 'A', message: 'ok', details: 'd', suggestedAction: 's' },
        'A-2': { category: 'A', message: 'no details' },
        'B-1': { category: 7, message: 'numeric category' },
        'B-2': { category: 'B' },
        'B-3': null,
        'B-4': ['x'],
        'B-5': { category: '', message: 'empty category' },
    })
    assert.deepEqual(Object.keys(clean), ['A-1', 'A-2'])
    assert.equal(clean['A-2'].details, '')
    assert.equal(dropped, 5)
    assert.deepEqual(sanitizeCatalog(null), { catalog: {}, dropped: 0 })
})

test('lookupEntry finds own codes only', () => {
    assert.equal(lookupEntry(catalog, 'NATIVE-001'), catalog['NATIVE-001'])
    for (const code of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'NATIVE-999', '', undefined]) {
        assert.equal(lookupEntry(catalog, code), null, String(code))
    }
    assert.equal(lookupEntry(null, 'NATIVE-001'), null)
})

test('isCrawler recognises search and preview crawlers, not browsers', () => {
    assert.equal(isCrawler('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'), true)
    assert.equal(isCrawler('Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36 (compatible; Googlebot/2.1)'), true)
    assert.equal(isCrawler('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15'), false)
    assert.equal(isCrawler(undefined), false)
})

test('isCrawler does not match ordinary devices whose name ends in bot', () => {
    assert.equal(isCrawler('Mozilla/5.0 (Linux; Android 10; CUBOT X30) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36'), false)
})

test('looksLikeErrorCode rejects path tricks', () => {
    assert.equal(looksLikeErrorCode('RUNTIME-NATIVE', 'RUNTIME-NATIVE-005'), true)
    assert.equal(looksLikeErrorCode('..', 'x'), false)
    assert.equal(looksLikeErrorCode('NATIVE', '005#frag'), false)
    assert.equal(looksLikeErrorCode('NATIVE', undefined), false)
})
