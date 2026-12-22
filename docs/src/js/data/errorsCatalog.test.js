import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'
import { githubBlobUrlFor, groupByCategory, loadErrorsCatalog } from './errorsCatalog.js'
import { sanitizeCatalog } from './errorsRoute.js'

test('the bundled catalog matches the checked-in release catalog', () => {
    const index = JSON.parse(fs.readFileSync(new URL('../../../../errors/index.json', import.meta.url), 'utf8'))
    const result = loadErrorsCatalog()
    assert.deepEqual(result, { ok: true, data: sanitizeCatalog(index).catalog })
    assert.ok(result.data['NATIVE-005'])
    assert.equal(loadErrorsCatalog().data, result.data)
    assert.ok(groupByCategory(result.data).some(({ category, codes }) =>
        category === 'NATIVE' && codes.includes('NATIVE-005')))
})

test('GitHub links point to the per-code source', () => {
    assert.equal(githubBlobUrlFor('NATIVE', 'NATIVE-005'),
        'https://github.com/tata1mg/catalyst-core/blob/main/errors/NATIVE/NATIVE-005.md')
})
