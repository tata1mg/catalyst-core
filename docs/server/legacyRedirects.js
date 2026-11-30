// Legacy URL handling for the Docusaurus site this app replaced.
//
// The old site was mounted under /public_docs (and a private twin under
// /private_docs), and its generated links put a literal newline inside some
// folder names ("Guides and Tutorials/First\nCatalyst App"). Google still has
// both forms indexed, so they must resolve to the real permalink in one hop.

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
    let decoded
    try {
        decoded = decodeURIComponent(pathname.slice(prefix.length))
    } catch {
        return null
    }
    const normalized = decoded
        .replace(/\s+/g, ' ')
        // "First \nCatalyst App" collapses to "First Catalyst App" above, but a
        // newline that sat at a segment edge must not leave a stray space.
        .replace(/ ?\/ ?/g, '/')
        .replace(/^[/\\]+/, '/')
        .replace(/\/+$/, '')
    // Encode per segment so an encoded %23 or %3F stays inside the path
    // instead of becoming a fragment or query delimiter.
    return (normalized.startsWith('/') ? normalized : `/${normalized}`)
        .split('/')
        .map(encodeURIComponent)
        .join('/')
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
