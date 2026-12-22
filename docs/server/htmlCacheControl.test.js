import test from 'node:test'
import assert from 'node:assert/strict'
import { htmlCacheControl } from './htmlCacheControl.js'

function run(headers) {
    const sent = new Map(Object.entries(headers))
    const res = {
        getHeader: (name) => sent.get(name),
        setHeader: (name, value) => sent.set(name, value),
        writeHead() {},
    }
    htmlCacheControl({}, res, () => {})
    res.writeHead(200)
    return sent.get('Cache-Control')
}

test('HTML without its own Cache-Control revalidates', () => {
    assert.equal(run({ 'Content-Type': 'text/html; charset=utf-8' }), 'no-cache')
})

test('a value the response already set is kept', () => {
    assert.equal(
        run({ 'Content-Type': 'text/html', 'Cache-Control': 'public, max-age=300' }),
        'public, max-age=300'
    )
})

test('non-HTML responses are left alone', () => {
    assert.equal(run({ 'Content-Type': 'application/javascript' }), undefined)
    assert.equal(run({}), undefined)
})
