// Sitemap pieces. The docs pages are listed in one sitemap per sidebar section,
// generated at build time (public/sitemap-docs-<section>.xml, listed in
// public/sitemap-sections.json). The error reference pages come from a live
// catalog on GitHub (see src/js/data/errorsCatalog.js), so their sitemaps are
// built when Google asks. /sitemap.xml is an index of both: the docs sections
// plus one sitemap per error category, each listing that category's code
// pages. A new code or category appears as soon as the pages do.

import { categorySlug } from './sectionSlug.mjs'

export { categorySlug }

const NS = 'http://www.sitemaps.org/schemas/sitemap/0.9'

// The sitemap protocol allows at most 50,000 URLs per file.
export const MAX_SITEMAP_URLS = 50000

export const xmlEscape = (text) =>
    String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;')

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
                .filter((category) => typeof category === 'string' && category !== '')
        ),
    ].sort((a, b) => a.localeCompare(b, 'en'))

/** Codes of one category, in natural order (NATIVE-2 before NATIVE-10). */
export const codesOf = (catalog, category) =>
    Object.keys(catalog ?? {})
        .filter((code) => catalog[code]?.category === category)
        .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))

/** The docs section sitemaps are named sitemap-docs-<slug>.xml. */
export const docsSitemapPath = (slug) => `/sitemap-docs-${slug}.xml`

export function buildSitemapIndex({ origin, docsSections = [], categories = [] }) {
    const locs = [
        ...docsSections.map(({ slug }) => `${origin}${docsSitemapPath(slug)}`),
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
    // An over-limit file is invalid and would be discarded whole, so refuse to
    // build it. (The catalog has about a hundred codes; if a category ever
    // approaches this, split it into parts and list them in the index.)
    if (codes.length > MAX_SITEMAP_URLS) {
        throw new RangeError(
            `Category ${category} has ${codes.length} codes, over the ${MAX_SITEMAP_URLS} URL sitemap limit`
        )
    }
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
 * Express handlers for the sitemap URLs. `docsSections()` returns the build's
 * `[{ name, slug }]` list of docs section sitemaps. `loadCatalog` resolves to
 * `{ ok: true, data }` or `{ ok: false, reason }` (errorsCatalog.js's shape). That
 * loader already serves the last good catalog while GitHub is unreachable, so
 * the pages and the sitemaps share one cache and one fallback.
 */
export function createSitemapHandlers({ origin, docsSections, sendDocsSitemap, loadCatalog }) {
    const catalog = async () => {
        const res = await loadCatalog()
        return res.ok ? res.data : null
    }
    const send = (res, body) => {
        res.setHeader('Cache-Control', 'public, max-age=300')
        res.type('application/xml').send(body)
    }

    return {
        index: async (req, res) => {
            const data = await catalog()
            // With no catalog at all, still serve the docs sitemaps rather than fail.
            send(
                res,
                buildSitemapIndex({
                    origin,
                    docsSections: docsSections(),
                    categories: categoriesOf(data),
                })
            )
        },
        docs: (req, res) => {
            const slug = req.params[0]
            if (!docsSections().some((section) => section.slug === slug)) {
                return res.status(404).type('text/plain').send('No such sitemap.')
            }
            sendDocsSitemap(res, slug)
        },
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
            try {
                send(res, buildErrorsSitemap({ origin, category, codes: codesOf(data, category) }))
            } catch (error) {
                console.error(error.message)
                res.status(500).type('text/plain').send('This category sitemap is too large.')
            }
        },
    }
}
