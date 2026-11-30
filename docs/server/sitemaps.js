// Sitemap pieces. The docs pages are listed in a sitemap generated at build
// time (public/sitemap-docs.xml). The error reference pages come from a live
// catalog on GitHub (see src/js/data/errorsCatalog.js), so their sitemaps are
// built when Google asks: /sitemap.xml is an index that lists the docs sitemap
// plus one sitemap per error category, and each category sitemap lists that
// category's code pages. A new code or category appears as soon as the pages do.

const NS = 'http://www.sitemaps.org/schemas/sitemap/0.9'

export const xmlEscape = (text) =>
    String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;')

/** "PREFLIGHT" -> "preflight": the file name part of a category sitemap. */
export const categorySlug = (category) =>
    String(category)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')

export const errorSitemapPath = (category) =>
    `/sitemap-errors-${categorySlug(category)}.xml`

/** The category a slug stands for, or null. */
export const categoryForSlug = (slug, categories) =>
    categories.find((category) => categorySlug(category) === slug) ?? null

/** The distinct categories in a catalog, sorted. */
export const categoriesOf = (catalog) =>
    [
        ...new Set(
            Object.values(catalog ?? {})
                .map((entry) => entry?.category)
                .filter(Boolean)
        ),
    ].sort((a, b) => a.localeCompare(b, 'en'))

/** Codes of one category, in natural order (NATIVE-2 before NATIVE-10). */
export const codesOf = (catalog, category) =>
    Object.keys(catalog ?? {})
        .filter((code) => catalog[code]?.category === category)
        .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))

export function buildSitemapIndex({ origin, categories = [] }) {
    const locs = [
        `${origin}/sitemap-docs.xml`,
        ...categories.map((category) => `${origin}${errorSitemapPath(category)}`),
    ]
    return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        `<sitemapindex xmlns="${NS}">`,
        ...locs.map((loc) => `    <sitemap><loc>${xmlEscape(loc)}</loc></sitemap>`),
        '</sitemapindex>',
        '',
    ].join('\n')
}

export function buildErrorsSitemap({ origin, category, codes }) {
    return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        `<urlset xmlns="${NS}">`,
        ...codes.map((code) => {
            const loc = `${origin}/errors/${encodeURIComponent(category)}/${encodeURIComponent(code)}`
            return `    <url><loc>${xmlEscape(loc)}</loc></url>`
        }),
        '</urlset>',
        '',
    ].join('\n')
}

/**
 * Express handlers for the three sitemap URLs. `loadCatalog` resolves to
 * `{ ok: true, data }` or `{ ok: false, reason }` (errorsCatalog.js's shape).
 * The last good catalog is kept, so a GitHub outage serves slightly old
 * sitemaps instead of dropping the error pages from the index.
 */
export function createSitemapHandlers({ origin, sendDocsSitemap, loadCatalog }) {
    let lastGood = null

    const catalog = async () => {
        const res = await loadCatalog()
        if (res.ok) lastGood = res.data
        return res.ok ? res.data : lastGood
    }
    const send = (res, body) => {
        res.setHeader('Cache-Control', 'public, max-age=300')
        res.type('application/xml').send(body)
    }

    return {
        index: async (req, res) => {
            const data = await catalog()
            // With no catalog at all, still serve the docs sitemap rather than fail.
            send(res, buildSitemapIndex({ origin, categories: categoriesOf(data) }))
        },
        docs: (req, res) => sendDocsSitemap(res),
        errors: async (req, res) => {
            const data = await catalog()
            if (!data) {
                res.setHeader('Retry-After', '300')
                return res
                    .status(503)
                    .type('text/plain')
                    .send('The error catalog is temporarily unavailable.')
            }
            const category = categoryForSlug(req.params[0], categoriesOf(data))
            if (!category) {
                return res.status(404).type('text/plain').send('No such error category.')
            }
            send(res, buildErrorsSitemap({ origin, category, codes: codesOf(data, category) }))
        },
    }
}
