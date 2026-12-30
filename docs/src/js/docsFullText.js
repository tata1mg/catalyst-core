/**
 * Lazy loader and slicing/search helpers for /docsFullText.json.
 *
 * Kept free of docsFullText.json and React imports so Vite never pulls the
 * full page corpus into the initial client JS bundle.
 */

export const FULL_TEXT_URL = '/docsFullText.json'
export const DOC_CONTENT_CHUNK = 8000

let cachedPromise = null

export function __resetDocsFullTextCacheForTests() {
    cachedPromise = null
}

/**
 * Fetch and cache { [url]: { text, sections } } from /docsFullText.json once per session.
 * Rejections clear the cache so a later call can retry, and always surface a clear Error.
 */
export function loadDocsFullText(fetchImpl) {
    if (cachedPromise) return cachedPromise
    const fetcher =
        fetchImpl === undefined
            ? typeof fetch === 'function'
                ? fetch
                : null
            : fetchImpl
    if (typeof fetcher !== 'function') {
        return Promise.reject(
            new Error('Failed to load documentation full text: fetch is unavailable.')
        )
    }

    const pending = Promise.resolve()
        .then(() => fetcher(FULL_TEXT_URL))
        .then(async (res) => {
            if (!res || !res.ok) {
                const status = res?.status ?? 'unknown'
                throw new Error(
                    `Failed to load documentation full text from ${FULL_TEXT_URL} (${status}).`
                )
            }
            const data = await res.json()
            if (!data || typeof data !== 'object' || Array.isArray(data)) {
                throw new Error(
                    `Invalid documentation full text payload returned from ${FULL_TEXT_URL}.`
                )
            }
            return data
        })
        .catch((err) => {
            if (cachedPromise === pending) cachedPromise = null
            throw err instanceof Error ? err : new Error(String(err))
        })

    cachedPromise = pending
    return pending
}

/**
 * Keyword search over manifest pages, using fullTextByUrl[url].text when loaded
 * or falling back to page.searchText (excerpt) for client search.
 */
export function searchPages(pages, query, { limit = 10, fullTextByUrl } = {}) {
    if (typeof query !== 'string') return []
    const normalizedQuery = query
        .toLowerCase()
        .replace(/[#>*`~_|-]/g, ' ')
        .trim()
    const terms = normalizedQuery.split(/\s+/).filter(Boolean)
    if (!terms.length) return []

    return pages
        .map((page) => {
            const title = page.title.toLowerCase()
            const url = (page.url || '').toLowerCase()
            const desc = (page.description || '').toLowerCase()
            const body = (fullTextByUrl?.[page.url]?.text ?? page.searchText ?? '').toLowerCase()
            let score = 0
            if (terms.length > 1) {
                if (title.includes(normalizedQuery)) score += 25
                else if (desc.includes(normalizedQuery)) score += 10
                else if (body.includes(normalizedQuery)) score += 5
            }
            for (const term of terms) {
                if (title.includes(term)) score += 10
                else if (url.includes(term)) score += 6
                else if (desc.includes(term)) score += 4
                else if (body.includes(term)) score += 1
                else return null
            }
            return { page, score }
        })
        .filter(Boolean)
        .sort((a, b) => b.score - a.score)
        .slice(0, limit)
        .map((entry) => entry.page)
}

/**
 * Return one chunk (up to chunkSize chars) of a doc's full text, starting at
 * `section` or numeric `offset`.
 */
export function sliceDocContent(entry, { section, offset, chunkSize = DOC_CONTENT_CHUNK } = {}) {
    const text = typeof entry?.text === 'string' ? entry.text : ''
    const sections = Array.isArray(entry?.sections) ? entry.sections : []
    let start = Number.isFinite(offset) ? Math.max(0, Math.floor(offset)) : 0
    if (section !== undefined) {
        const found = sections.find((s) => s.id === section)
        if (!found) {
            const err = new Error(
                `"${section}" is not a section of this page. Valid sections: ${sections.map((s) => s.id).join(', ') || '(none)'}.`
            )
            err.isInvalidSection = true
            throw err
        }
        start = found.start
    }
    const end = Math.min(text.length, start + chunkSize)
    return {
        content: text.slice(start, end),
        offset: start,
        nextOffset: end < text.length ? end : null,
        totalChars: text.length,
        sections: sections.map(({ id, title: sectionTitle, start: at }) => ({
            id,
            title: sectionTitle,
            start: at,
        })),
    }
}

export async function executeSearchDocs({ pages, query, limit, fetchImpl }) {
    const fullTextByUrl = await loadDocsFullText(fetchImpl)
    const results = searchPages(pages, query, { ...(limit ? { limit } : {}), fullTextByUrl })
    return {
        query,
        count: results.length,
        results: results.map(({ url, title, categories }) => ({ url, title, categories })),
    }
}

export async function executeGetDocContent({
    doc,
    url,
    section,
    offset,
    navigate,
    highlightAfterNavigation,
    fetchImpl,
}) {
    if (!doc) {
        const err = new Error(
            `"${url}" is not a known documentation page. Call search_docs to find a valid URL.`
        )
        err.isInvalidUrl = true
        throw err
    }
    const fullTextByUrl = await loadDocsFullText(fetchImpl)
    const entry = fullTextByUrl[doc.url]
    if (!entry || typeof entry.text !== 'string') {
        throw new Error(`Full text for "${doc.url}" is missing from ${FULL_TEXT_URL}.`)
    }
    const chunk = sliceDocContent(entry, { section, offset })
    navigate(url)
    const highlighted = await highlightAfterNavigation()
    return {
        url: doc.url,
        title: doc.title,
        categories: doc.categories,
        ...chunk,
        toc: doc.toc,
        highlighted,
    }
}
