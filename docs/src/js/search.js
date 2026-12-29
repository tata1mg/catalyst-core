import manifest from './generated/docsManifest.json'
import versions from './generated/versions.json'
import { searchPages } from './docsFullText.js'

const LATEST = versions.find((version) => version.latest)?.label
const latestPages = LATEST
    ? manifest.filter((page) => page.version === LATEST)
    : manifest

/**
 * In-browser docs search (same model as the docs site's local-search plugin):
 * the index is the build-time manifest; matching happens client-side.
 *
 * Shared between SearchModal.js (the shopper-facing ⌘K UI) and the
 * search_docs WebMCP tool (DocsLayout.js) — SearchModal searches the excerpts
 * in docsSearch.json while search_docs passes the lazy-loaded full text.
 */
let searchTextPromise
/**
 * The per-page search text, keyed by URL. Loaded on first use (modal open) so it stays out of the main app chunk.
 */
export function loadSearchText() {
    if (!searchTextPromise) {
        searchTextPromise = import('./generated/docsSearch.json')
            .then((mod) => mod.default || mod)
            .catch((error) => {
                searchTextPromise = undefined
                throw error
            })
    }
    return searchTextPromise
}

export async function search(query, { limit = 10, fullTextByUrl } = {}) {
    if (fullTextByUrl) return searchPages(latestPages, query, { limit, fullTextByUrl })
    const texts = await loadSearchText()
    const pages = latestPages.map((page) => ({ ...page, searchText: texts[page.url] || '' }))
    return searchPages(pages, query, { limit })
}

/** Every URL search()/open_doc can validate against — the manifest's own page list. */
export function isKnownDocUrl(url) {
    return manifest.some((page) => page.url === url)
}

/** The manifest entry for one page, or null. */
export function getDocByUrl(url) {
    return manifest.find((page) => page.url === url) || null
}
