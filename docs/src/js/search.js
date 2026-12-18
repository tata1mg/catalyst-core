import manifest from './generated/docsManifest.json'
import { searchPages } from './docsFullText.js'

/**
 * In-browser docs search (same model as the docs site's local-search plugin):
 * the index is the build-time manifest; matching happens client-side.
 *
 * Shared between SearchModal.js (the shopper-facing ⌘K UI) and the
 * search_docs WebMCP tool (DocsLayout.js) — SearchModal searches the excerpt
 * in docsManifest.json while search_docs passes the lazy-loaded full text.
 */
export function search(query, { limit = 10, fullTextByUrl } = {}) {
    return searchPages(manifest, query, { limit, fullTextByUrl })
}

/** Every URL search()/open_doc can validate against — the manifest's own page list. */
export function isKnownDocUrl(url) {
    return manifest.some((page) => page.url === url)
}

/** The full manifest entry for one page — used by get_doc_content to hand an agent real grounding text. */
export function getDocByUrl(url) {
    return manifest.find((page) => page.url === url) || null
}
