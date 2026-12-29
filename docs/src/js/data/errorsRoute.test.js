import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
    resolveErrorRequest,
    errorPageMeta,
    sanitizeCatalog,
    lookupEntry,
    categoryContext,
    relatedCodes,
    errorStructuredData,
} from './errorsRoute.js'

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

test('categoryContext covers all supported error categories and falls back cleanly', () => {
    const categories = [
        'AI',
        'ANDROID',
        'BUNDLE',
        'CCA',
        'IOS',
        'NATIVE',
        'PREFLIGHT',
        'PROCESS',
        'RUNTIME-NATIVE',
        'RUNTIME-WEB',
    ]
    for (const category of categories) {
        const ctx = categoryContext(category)
        assert.ok(ctx.summary.length >= 40, category)
        assert.ok(ctx.guideLabel, category)
        assert.ok(ctx.guideUrl.startsWith('/content/'), `${category}: ${ctx.guideUrl}`)
    }
    const fallback = categoryContext('constructor')
    assert.equal(fallback.guideUrl, '/content/API Reference/error-api')
})

test('relatedCodes returns sorted same-category siblings without the current code', () => {
    const multi = {
        'NATIVE-003': { category: 'NATIVE', message: 'three' },
        'NATIVE-001': { category: 'NATIVE', message: 'one' },
        'NATIVE-002': { category: 'NATIVE', message: 'two' },
        'IOS-001': { category: 'IOS', message: 'ios' },
    }
    assert.deepEqual(relatedCodes(multi, 'NATIVE', 'NATIVE-002'), [
        { code: 'NATIVE-001', message: 'one' },
        { code: 'NATIVE-003', message: 'three' },
    ])
    assert.equal(relatedCodes(multi, 'NATIVE', 'NATIVE-002', 1).length, 1)
    assert.deepEqual(relatedCodes(null, 'NATIVE', 'NATIVE-001'), [])
})

test('errorStructuredData emits TechArticle and BreadcrumbList JSON-LD', () => {
    const schema = errorStructuredData('NATIVE-001', catalog['NATIVE-001'], 'https://catalyst.1mg.com/')
    assert.equal(schema.length, 2)
    assert.equal(schema[0]['@type'], 'TechArticle')
    assert.equal(schema[0].url, 'https://catalyst.1mg.com/errors/NATIVE/NATIVE-001')
    assert.equal(schema[1]['@type'], 'BreadcrumbList')
    assert.equal(schema[1].itemListElement.length, 4)
    assert.equal(schema[1].itemListElement[2].item, 'https://catalyst.1mg.com/errors#NATIVE')
    assert.equal(schema[1].itemListElement[3].item, 'https://catalyst.1mg.com/errors/NATIVE/NATIVE-001')
})
