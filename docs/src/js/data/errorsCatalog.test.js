import { test, beforeEach, afterEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { loadErrorsCatalog, resetErrorsCatalogCache } from './errorsCatalog.js'

const GOOD = {
    'NATIVE-001': { category: 'NATIVE', message: 'm', details: 'd', suggestedAction: 's' },
}
const TTL = 5 * 60 * 1000

let fetchCalls
let responder

beforeEach(() => {
    resetErrorsCatalogCache()
    fetchCalls = 0
    responder = async () => ({ ok: true, status: 200, json: async () => GOOD })
    mock.method(global, 'fetch', async () => {
        fetchCalls++
        return responder()
    })
    mock.timers.enable({ apis: ['Date'], now: 1_000_000 })
})

afterEach(() => {
    mock.timers.reset()
    mock.restoreAll()
})

test('a fresh catalog is cached for the TTL', async () => {
    assert.equal((await loadErrorsCatalog()).ok, true)
    await loadErrorsCatalog()
    assert.equal(fetchCalls, 1)
    mock.timers.tick(TTL + 1)
    await loadErrorsCatalog()
    assert.equal(fetchCalls, 2)
})

test('concurrent callers share one upstream fetch', async () => {
    const results = await Promise.all([loadErrorsCatalog(), loadErrorsCatalog(), loadErrorsCatalog()])
    assert.equal(fetchCalls, 1)
    assert.ok(results.every((r) => r.ok))
})

test('after the TTL a failed refresh serves the last good catalog, marked stale', async () => {
    await loadErrorsCatalog()
    mock.timers.tick(TTL + 1)
    responder = async () => ({ ok: false, status: 503, json: async () => ({}) })
    const res = await loadErrorsCatalog()
    assert.equal(res.ok, true)
    assert.equal(res.stale, true)
    assert.deepEqual(Object.keys(res.data), ['NATIVE-001'])
})

test('a failure is backed off, so an outage does not hammer GitHub', async () => {
    responder = async () => {
        throw new Error('network down')
    }
    const first = await loadErrorsCatalog()
    assert.equal(first.ok, false)
    assert.equal(fetchCalls, 1)
    await loadErrorsCatalog()
    await loadErrorsCatalog()
    assert.equal(fetchCalls, 1, 'no new fetch inside the backoff window')
    mock.timers.tick(31_000)
    await loadErrorsCatalog()
    assert.equal(fetchCalls, 2)
})

test('pages and sitemaps share the stale copy: one successful load covers both', async () => {
    // A page request loads the catalog...
    await loadErrorsCatalog()
    // ...the TTL passes, GitHub goes down, and a sitemap asks for it
    mock.timers.tick(TTL + 1)
    responder = async () => {
        throw new Error('network down')
    }
    const res = await loadErrorsCatalog()
    assert.equal(res.ok, true)
    assert.equal(res.stale, true)
})

test('malformed entries are dropped, and a catalog with none valid is a failure', async () => {
    const warn = console.warn
    console.warn = () => {}
    try {
        responder = async () => ({
            ok: true,
            status: 200,
            json: async () => ({ ...GOOD, 'BAD-1': { category: 7, message: 'x' }, 'BAD-2': null }),
        })
        const res = await loadErrorsCatalog()
        assert.equal(res.ok, true)
        assert.deepEqual(Object.keys(res.data), ['NATIVE-001'])

        resetErrorsCatalogCache()
        responder = async () => ({ ok: true, status: 200, json: async () => ({ 'BAD-1': { category: 7 } }) })
        const none = await loadErrorsCatalog()
        assert.equal(none.ok, false)
        assert.match(none.reason, /no valid entries/)
    } finally {
        console.warn = warn
    }
})

test('non-object and unparseable responses are failures', async () => {
    responder = async () => ({ ok: true, status: 200, json: async () => [] })
    assert.equal((await loadErrorsCatalog()).ok, false)
    resetErrorsCatalogCache()
    responder = async () => ({ ok: true, status: 200, json: async () => { throw new Error('bad json') } })
    assert.equal((await loadErrorsCatalog()).ok, false)
})

test('with no earlier catalog, an unreachable GitHub serves the bundled copy, marked stale', async () => {
    resetErrorsCatalogCache({
        snapshot: { 'NATIVE-009': { category: 'NATIVE', message: 'Bundled', details: '', suggestedAction: '' } },
    })
    responder = async () => {
        throw new Error('network down')
    }
    const res = await loadErrorsCatalog()
    assert.equal(res.ok, true)
    assert.equal(res.stale, true)
    assert.deepEqual(Object.keys(res.data), ['NATIVE-009'])
})

test('a live catalog wins over the bundled copy', async () => {
    resetErrorsCatalogCache({ snapshot: { 'OLD-001': { category: 'OLD', message: 'Old' } } })
    const res = await loadErrorsCatalog()
    assert.equal(res.stale, undefined)
    assert.deepEqual(Object.keys(res.data), ['NATIVE-001'])
})
