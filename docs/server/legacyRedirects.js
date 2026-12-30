// Legacy URL handling for the Docusaurus site this app replaced.
//
// The old site was mounted under /public_docs (and a private twin under
// /private_docs), and its generated links put a literal newline inside some
// folder names ("Guides and Tutorials/First\nCatalyst App"). Google still has
// both forms indexed, so they must resolve to the real permalink in one hop.

import { resolveArchivedOrRenamed } from './archivedPages.js'

const LEGACY_PREFIXES = ['/public_docs', '/private_docs']

/**
 * Returns the legacy prefix a path lives under, or null.
 */
export function legacyPrefixOf(pathname) {
    return (
        LEGACY_PREFIXES.find(
            (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
        ) ?? null
    )
}

/**
 * Maps a legacy request path (percent-encoded, as Express gives it) to the
 * canonical, percent-encoded path on this site:
 *   - drops the legacy prefix
 *   - turns newlines/tabs/runs of whitespace (raw or %0A, %09, %20...) into one space
 *   - drops the trailing slash, which the canonical tag and sitemap omit
 * Returns null when the path cannot be decoded.
 */
export function canonicalPathFor(pathname) {
    const prefix = legacyPrefixOf(pathname)
    if (!prefix) return null
    // Work per segment: decoding the whole suffix first would let %2F change
    // segment boundaries and %3F/%23 become query/fragment delimiters.
    let segments
    try {
        segments = pathname
            .slice(prefix.length)
            .split('/')
            .map((segment) => decodeURIComponent(segment))
    } catch {
        return null
    }
    // Backslashes are path separators to browsers, so treat them as such, and
    // collapse newlines/tabs/runs of whitespace left by the old Docusaurus links.
    const parts = segments
        .flatMap((segment) => segment.split('\\'))
        .map((segment) => segment.replace(/\s+/g, ' ').trim())
        .filter((segment) => segment !== '')
    const stripped = '/' + parts.map(encodeURIComponent).join('/')
    return resolveArchivedOrRenamed(stripped) ?? stripped
}

/**
 * Express middleware: one 301 from any legacy URL to its canonical URL.
 */
export function legacyRedirect(req, res, next) {
    if (!legacyPrefixOf(req.path)) return next()
    const target = canonicalPathFor(req.path)
    if (target === null) {
        return res.status(400).type('text/plain').send('Bad request')
    }
    const qs = req.originalUrl.indexOf('?')
    return res.redirect(301, qs === -1 ? target : target + req.originalUrl.slice(qs))
}
