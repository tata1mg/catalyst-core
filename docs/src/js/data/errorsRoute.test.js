import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveErrorRequest, errorPageMeta } from './errorsRoute.js'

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
    assert.equal(m.description, 'A config object must be exported. Create config/config.json.')
})

test('long text is clipped and an empty entry still gets a description', () => {
    const long = errorPageMeta('X-1', { message: 'm'.repeat(100), details: 'd'.repeat(300), suggestedAction: '' })
    assert.ok(long.title.length <= 70, long.title)
    assert.ok(long.description.length <= 155)
    assert.match(errorPageMeta('X-2', { message: 'boom', details: '', suggestedAction: '' }).description, /boom/)
    assert.equal(errorPageMeta('NOPE', null).title, 'NOPE | Catalyst Errors')
})
