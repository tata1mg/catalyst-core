import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
    FULL_TEXT_URL,
    DOC_CONTENT_CHUNK,
    searchPages,
    executeSearchDocs,
    executeGetDocContent,
    __resetDocsFullTextCacheForTests,
} from '../src/js/docsFullText.js'

const docsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(
    fs.readFileSync(path.join(docsRoot, 'src/js/generated/docsManifest.json'), 'utf8')
)
const searchTextByUrl = JSON.parse(
    fs.readFileSync(path.join(docsRoot, 'src/js/generated/docsSearch.json'), 'utf8')
)
const fullTextPath = path.join(docsRoot, 'public/docsFullText.json')
const fullTextByUrl = JSON.parse(fs.readFileSync(fullTextPath, 'utf8'))

const HOOKS_URL = '/content/API Reference/hooks'
const AI_HOOKS_URL = '/content/API Reference/Hooks/ai-hooks'

describe('generated manifest and lazy docsFullText split', () => {
    it('keeps page text out of docsManifest.json and caps the docsSearch.json excerpts at 5000 chars', () => {
        assert.ok(manifest.length > 0, 'manifest should not be empty')
        for (const page of manifest) {
            const excerpt = searchTextByUrl[page.url]
            assert.equal(typeof excerpt, 'string', `docsSearch.json is missing ${page.url}`)
            assert.ok(
                excerpt.length <= 5000,
                `${page.url} search text exceeded 5000 chars (${excerpt.length})`
            )
            assert.equal(
                Object.hasOwn(page, 'searchText'),
                false,
                `${page.url} must not carry searchText inside docsManifest.json`
            )
            assert.equal(
                Object.hasOwn(page, 'sections'),
                false,
                `${page.url} must not carry sections inside docsManifest.json`
            )
            assert.equal(
                Object.hasOwn(page, 'fullText'),
                false,
                `${page.url} must not carry fullText inside docsManifest.json`
            )
        }
    })

    it('writes public/docsFullText.json for every page and leaves it out of bundle imports', () => {
        for (const page of manifest) {
            const entry = fullTextByUrl[page.url]
            assert.ok(entry, `docsFullText.json missing ${page.url}`)
            assert.equal(typeof entry.text, 'string')
            assert.ok(Array.isArray(entry.sections))
        }

        const serverSrc = fs.readFileSync(path.join(docsRoot, 'server/server.js'), 'utf8')
        assert.ok(
            serverSrc.includes("'/docsFullText.json'"),
            'server.js must serve /docsFullText.json'
        )

        for (const rel of [
            'server/document.js',
            'src/js/search.js',
            'src/js/components/SearchModal.js',
            'src/js/layouts/DocsLayout.js',
        ]) {
            const src = fs.readFileSync(path.join(docsRoot, rel), 'utf8')
            assert.equal(
                src.includes('docsFullText.json'),
                false,
                `${rel} must not statically import or embed docsFullText.json`
            )
        }

        const routesSrc = fs.readFileSync(
            path.join(docsRoot, 'src/js/generated/docsRoutes.jsx'),
            'utf8'
        )
        // split() loads a route's chunk before the server renders it, so the first request still gets the full page.
        manifest.forEach((page, index) => {
            assert.ok(
                routesSrc.includes(`split(() => import("./pages/route-${index}.jsx"))`),
                `${page.url} must be code-split out of the main bundle`
            )
        })
    })

    it('stores full Hooks and AI Hooks text past 5000 chars with ordered section offsets searchable via searchPages', () => {
        const manifestHooks = manifest.find((p) => p.url === HOOKS_URL)
        const fullHooks = fullTextByUrl[HOOKS_URL]
        const manifestAiHooks = manifest.find((p) => p.url === AI_HOOKS_URL)
        const fullAiHooks = fullTextByUrl[AI_HOOKS_URL]
        assert.ok(manifestHooks, 'Hooks overview page missing from docsManifest.json')
        assert.ok(fullHooks, 'Hooks overview page missing from docsFullText.json')
        assert.ok(manifestAiHooks, 'AI Hooks page missing from docsManifest.json')
        assert.ok(fullAiHooks, 'AI Hooks page missing from docsFullText.json')

        assert.ok(
            fullHooks.text.length > 8000,
            `Expected full Hooks text > 8000 chars, got ${fullHooks.text.length}`
        )
        assert.ok(fullHooks.sections.length > 5, 'Expected > 5 sections on Hooks page')
        assert.ok(
            fullAiHooks.text.length > 12000,
            `Expected full AI Hooks text > 12000 chars, got ${fullAiHooks.text.length}`
        )
        assert.ok(fullAiHooks.sections.length > 10, 'Expected > 10 sections on AI Hooks page')

        for (const [label, entry] of [
            [HOOKS_URL, fullHooks],
            [AI_HOOKS_URL, fullAiHooks],
        ]) {
            let prevStart = 0
            for (const section of entry.sections) {
                assert.equal(typeof section.id, 'string')
                assert.equal(typeof section.title, 'string')
                assert.ok(
                    section.start > 0 && section.start < entry.text.length,
                    `${label} section ${section.id} out of range`
                )
                assert.ok(section.start >= prevStart, `${label} section ${section.id} out of order`)
                prevStart = section.start
            }
        }

        const lateSection = fullAiHooks.sections.find((s) => s.start > 5000)
        assert.ok(lateSection, 'Expected an AI Hooks section past char 5000')
        const sliced = fullAiHooks.text.slice(lateSection.start, lateSection.start + 120)
        const headingToken = lateSection.title.replace(/[#>*`~_|-]/g, ' ').trim().split(/\s+/)[0]
        assert.ok(
            sliced.includes(headingToken),
            `Expected slice at ${lateSection.start} to start with "${headingToken}", got "${sliced.slice(0, 60)}"`
        )

        // Pick a multi-character token from late in AI Hooks that is absent from its excerpt.
        const lateTokens =
            fullAiHooks.text
                .slice(Math.max(lateSection.start, 6000))
                .match(/[A-Za-z][A-Za-z0-9]{7,}/g) || []
        const lateOnlyTerm = lateTokens.find(
            (token) =>
                !searchTextByUrl[AI_HOOKS_URL].toLowerCase().includes(token.toLowerCase()) &&
                !manifestAiHooks.title.toLowerCase().includes(token.toLowerCase())
        )
        assert.ok(lateOnlyTerm, 'Expected a term past char 5000 absent from the search excerpt')

        const excerptPages = manifest.map((page) => ({ ...page, searchText: searchTextByUrl[page.url] }))
        const excerptResults = searchPages(excerptPages, lateOnlyTerm)
        assert.equal(
            excerptResults.some((p) => p.url === AI_HOOKS_URL),
            false,
            'Client excerpt search should not match AI Hooks term past 5000 chars'
        )
        const fullResults = searchPages(manifest, lateOnlyTerm, { fullTextByUrl })
        assert.ok(
            fullResults.some((p) => p.url === AI_HOOKS_URL),
            `Full-text search should find AI Hooks via late term "${lateOnlyTerm}"`
        )
    })
})

describe('lazy full-text WebMCP tool helpers', () => {
    beforeEach(() => {
        __resetDocsFullTextCacheForTests()
    })

    it('lazily fetches once across search_docs and get_doc_content, chunking and resolving sections', async () => {
        let fetchCalls = 0
        const fetchedUrls = []
        const fetchImpl = async (url) => {
            fetchCalls += 1
            fetchedUrls.push(url)
            return {
                ok: true,
                status: 200,
                json: async () => fullTextByUrl,
            }
        }

        assert.equal(fetchCalls, 0)

        const fullHooks = fullTextByUrl[HOOKS_URL]
        const lateSection = fullHooks.sections.find((s) => s.start > 5000)
        const searchRes = await executeSearchDocs({
            pages: manifest,
            query: lateSection.title,
            fetchImpl,
        })
        assert.equal(fetchCalls, 1)
        assert.deepEqual(fetchedUrls, [FULL_TEXT_URL])
        assert.ok(searchRes.results.some((r) => r.url === HOOKS_URL))

        const navigated = []
        const hooksDoc = manifest.find((p) => p.url === HOOKS_URL)
        const firstChunk = await executeGetDocContent({
            doc: hooksDoc,
            url: HOOKS_URL,
            navigate: (u) => navigated.push(u),
            highlightAfterNavigation: async () => true,
            fetchImpl,
        })
        assert.equal(fetchCalls, 1, 'cached promise must reuse the single fetch')
        assert.equal(firstChunk.offset, 0)
        assert.equal(firstChunk.content.length, DOC_CONTENT_CHUNK)
        assert.equal(firstChunk.nextOffset, DOC_CONTENT_CHUNK)
        assert.equal(firstChunk.totalChars, fullHooks.text.length)
        assert.equal(firstChunk.highlighted, true)

        const secondChunk = await executeGetDocContent({
            doc: hooksDoc,
            url: HOOKS_URL,
            offset: firstChunk.nextOffset,
            navigate: (u) => navigated.push(u),
            highlightAfterNavigation: async () => true,
            fetchImpl,
        })
        assert.equal(fetchCalls, 1)
        assert.equal(secondChunk.offset, DOC_CONTENT_CHUNK)
        assert.equal(
            firstChunk.content + secondChunk.content,
            fullHooks.text.slice(0, DOC_CONTENT_CHUNK * 2)
        )

        const sectionChunk = await executeGetDocContent({
            doc: hooksDoc,
            url: HOOKS_URL,
            section: lateSection.id,
            navigate: (u) => navigated.push(u),
            highlightAfterNavigation: async () => true,
            fetchImpl,
        })
        assert.equal(fetchCalls, 1)
        assert.equal(sectionChunk.offset, lateSection.start)
        assert.equal(
            sectionChunk.content,
            fullHooks.text.slice(lateSection.start, lateSection.start + DOC_CONTENT_CHUNK)
        )
        assert.deepEqual(navigated, [HOOKS_URL, HOOKS_URL, HOOKS_URL])

        await assert.rejects(
            () =>
                executeGetDocContent({
                    doc: hooksDoc,
                    url: HOOKS_URL,
                    section: 'nonexistent-section',
                    navigate: () => {},
                    highlightAfterNavigation: async () => false,
                    fetchImpl,
                }),
            (err) => err.isInvalidSection === true && err.message.includes(lateSection.id)
        )

        __resetDocsFullTextCacheForTests()
        let callsOnBadUrl = 0
        await assert.rejects(
            () =>
                executeGetDocContent({
                    doc: null,
                    url: '/content/does-not-exist',
                    navigate: () => {},
                    highlightAfterNavigation: async () => false,
                    fetchImpl: async () => {
                        callsOnBadUrl += 1
                        return { ok: true, status: 200, json: async () => fullTextByUrl }
                    },
                }),
            (err) => err.isInvalidUrl === true
        )
        assert.equal(callsOnBadUrl, 0, 'invalid URL must fail before fetching full text')
    })

    it('surfaces clear errors on fetch failures and recovers when fetch subsequently succeeds', async () => {
        const hooksDoc = manifest.find((p) => p.url === HOOKS_URL)

        await assert.rejects(
            () =>
                executeSearchDocs({
                    pages: manifest,
                    query: 'hooks',
                    fetchImpl: async () => ({ ok: false, status: 500 }),
                }),
            (err) =>
                err.message.includes(FULL_TEXT_URL) && err.message.includes('500')
        )

        await assert.rejects(
            () =>
                executeGetDocContent({
                    doc: hooksDoc,
                    url: HOOKS_URL,
                    navigate: () => {},
                    highlightAfterNavigation: async () => true,
                    fetchImpl: async () => {
                        throw new Error('network offline')
                    },
                }),
            (err) => err.message.includes('network offline')
        )

        let recoveryCalls = 0
        const recovered = await executeGetDocContent({
            doc: hooksDoc,
            url: HOOKS_URL,
            navigate: () => {},
            highlightAfterNavigation: async () => true,
            fetchImpl: async () => {
                recoveryCalls += 1
                return { ok: true, status: 200, json: async () => fullTextByUrl }
            },
        })
        assert.equal(recoveryCalls, 1)
        assert.equal(recovered.totalChars, fullTextByUrl[HOOKS_URL].text.length)
    })
})
