import crypto from 'crypto'
import express from 'express'
import fs from 'fs'
import path from 'path'
import expressStaticGzip from 'express-static-gzip'
import { legacyRedirect } from './legacyRedirects.js'
import { registerArchivedRedirects } from './archivedPages.js'
import { createSitemapHandlers } from './sitemaps.js'
import { htmlCacheControl } from './htmlCacheControl.js'
import { loadErrorsCatalog } from '../src/js/data/errorsCatalog'
import { setContentSecurityPolicy } from './contentSecurityPolicy.js'
import { nonceHtml } from './nonceHtml.js'
import { BOOTSTRAP_SNIPPET } from '../src/js/components/DocumentBootstrap.js'

// Server middlewares are added here.

const PERMISSIONS_POLICY = [
    'accelerometer=()',
    'camera=()',
    'geolocation=()',
    'gyroscope=()',
    'magnetometer=()',
    'microphone=()',
    'payment=()',
    'usb=()',
].join(', ')

// The docs are public and fully same-origin (assets, search, pages), so no
// cross-origin caller needs access. Pin CORS to the site itself and to
// read-only methods instead of a wildcard. If a proxy in front of the app
// also injects `Access-Control-Allow-Origin: *`, that rule has to be removed
// there: this header cannot override a value added after the app responds.
const SITE_ORIGIN = (
    process.env.SITE_URL || 'https://catalyst.1mg.com'
).replace(/\/$/, '')

// X-Frame-Options and X-Content-Type-Options are not set here: the nginx in
// front of catalyst.1mg.com already adds both, and sending them from the app
// too produced duplicate headers. Framing is also covered by the CSP's
// frame-ancestors, which applies to every response.
export function securityHeaders(req, res, next) {
    res.setHeader('Access-Control-Allow-Origin', SITE_ORIGIN)
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
    res.vary('Origin')
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
    res.setHeader('Permissions-Policy', PERMISSIONS_POLICY)
    if (process.env.NODE_ENV === 'production') {
        setContentSecurityPolicy(res, BOOTSTRAP_HASH)
    }
    next()
}

// Production only: the dev build loads assets and hot updates from the
// webpack dev server on another port.
const BOOTSTRAP_HASH = `'sha256-${crypto
    .createHash('sha256')
    .update(BOOTSTRAP_SNIPPET)
    .digest('base64')}'`

export function addMiddlewares(app) {
    app.disable('x-powered-by')
    app.use(securityHeaders)
    app.use(htmlCacheControl)

    // The Docusaurus site this replaced was mounted under /public_docs (and a
    // private twin under /private_docs), and every indexed URL carries that
    // prefix. This app serves the same permalinks at the root, so both
    // prefixes keep resolving, in a single hop to the canonical URL (see
    // legacyRedirects.js for the newline and trailing-slash handling).
    app.use(legacyRedirect)

    // Webpack-era guides live only in the 0.x docs now.
    registerArchivedRedirects(app)

    // Legacy entry point → first docs page.
    app.get(['/docs', '/docs/'], (req, res) => {
        res.redirect(301, '/content/Introduction/why-catalyst')
    })

    // Archived 0.x root → first 0.x docs page.
    app.get(['/v/0', '/v/0/'], (req, res) => {
        res.redirect(301, '/v/0/content/Introduction/why-catalyst')
    })

    // Google still has the old Docusaurus configuration page indexed as a 404.
    app.get(['/docs/configuration', '/docs/configuration/'], (req, res) => {
        res.redirect(301, '/content/API%20Reference/configuration-api')
    })

    // The changelog page used to be called Releases; /releases is now the
    // release announcements, so the old changelog URL follows the page.
    app.get(['/content/releases', '/content/releases/'], (req, res) => {
        res.redirect(301, '/content/changelog')
    })

    // These versions had a plain page once; each now goes to the film page
    // that announced it.
    const RETIRED_RELEASE_PAGES = {
        '1.3.1': '1.3.2',
        '1.3.0': '1.3.2',
        '1.2.0': '1.2.1',
        '1.0.2': '1.1.0',
    }
    for (const [from, to] of Object.entries(RETIRED_RELEASE_PAGES)) {
        app.get([`/releases/${from}`, `/releases/${from}/`], (req, res) => {
            res.redirect(301, `/releases/${to}`)
        })
    }

    // Pages the old docs platform shipped that this site does not: admin
    // surfaces, and two Docusaurus starter pages that were never real content.
    // They are all in the live sitemap, so answer deliberately (410 Gone)
    // rather than letting them fall through to a soft 404.
    app.get(
        [
            '/jwt-gen',
            '/servicelist',
            '/access',
            '/create',
            '/create-doc',
            '/login',
            '/login/',
            '/blog',
            '/markdown-page',
        ],
        (req, res) => {
            res.status(410)
                .type('text/plain')
                .send('This page has been removed.')
        }
    )

    // SEO files (generated into public/ by scripts/generate-docs-manifest.mjs).
    // /sitemap.xml is an index: the docs sitemap (generated at build) plus one
    // sitemap per error category, read from the same build catalog the
    // /errors pages use (see sitemaps.js).
    const publicDir = path.join(__dirname, '../public')
    const docsSections = () => {
        try {
            return JSON.parse(
                fs.readFileSync(path.join(publicDir, 'sitemap-sections.json'), 'utf8')
            )
        } catch {
            return []
        }
    }
    const sitemaps = createSitemapHandlers({
        origin: SITE_ORIGIN,
        docsSections,
        sendDocsSitemap: (res, slug) => {
            res.type('application/xml')
            // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - false positive: slug is constrained by the route regex /^\/sitemap-docs-([a-z0-9-]+)\.xml$/ and checked against the generated docsSections allowlist (sitemaps.js) before this runs.
            res.sendFile(path.join(publicDir, `sitemap-docs-${slug}.xml`))
        },
        catalog: loadErrorsCatalog().data,
    })
    app.get('/sitemap.xml', sitemaps.index)
    app.get(/^\/sitemap-docs-([a-z0-9-]+)\.xml$/, sitemaps.docs)
    app.get(/^\/sitemap-errors-([a-z0-9-]+)\.xml$/, sitemaps.errors)
    app.get('/robots.txt', (req, res) => {
        res.type('text/plain')
        res.sendFile(path.join(__dirname, '../public/robots.txt'))
    })
    app.get('/llms.txt', (req, res) => {
        res.setHeader('Cache-Control', 'public, max-age=3600')
        res.setHeader('Content-Type', 'text/plain; charset=utf-8')
        res.sendFile(path.join(publicDir, 'llms.txt'))
    })
    app.get('/llms-full.txt', (req, res) => {
        res.setHeader('Cache-Control', 'public, max-age=3600')
        res.setHeader('Content-Type', 'text/plain; charset=utf-8')
        res.sendFile(path.join(publicDir, 'llms-full.txt'))
    })
    app.get('/docsFullText.json', (req, res) => {
        res.setHeader('Cache-Control', 'public, max-age=3600')
        res.type('application/json')
        res.sendFile(path.join(publicDir, 'docsFullText.json'))
    })

    // Normalize trailing slashes on live doc, release, and error routes with a
    // single 301 so slash and slash-less URLs never compete in search indexes.
    app.get(/^\/(content|releases|errors)\/.+\/$/, (req, res) => {
        const [pathname, query = ''] = req.originalUrl.split('?')
        const normalized = pathname.replace(/\/+$/, '')
        res.redirect(301, `${normalized}${query ? `?${query}` : ''}`)
    })

    if (process.env.NODE_ENV === 'production') {
        app.use(
            `${process.env.PUBLIC_STATIC_ASSET_PATH}/client`,
            expressStaticGzip(
                path.join(
                    __dirname,
                    `../${process.env.BUILD_OUTPUT_PATH}/client`
                ),
                {
                    enableBrotli: true,
                    orderPreference: ['br', 'gz'],
                    serveStatic: { maxAge: '1y', etag: true },
                }
            )
        )
    }

    // Docs image assets (generated into public/ by scripts/generate-docs-manifest.mjs).
    app.use(
        '/img',
        express.static(path.join(__dirname, '../public/img'), { maxAge: '1d' })
    )
    app.use(
        '/docs-assets',
        express.static(path.join(__dirname, '../public/docs-assets'), {
            maxAge: '1d',
        })
    )
    // Older versions keep the same layout under /v/<major>/. Misses fall
    // through to the router, which owns /v/<major>/content/... pages.
    app.use(
        '/v',
        express.static(path.join(__dirname, '../public/v'), { maxAge: '1d' })
    )

    // Browsers request /favicon.ico regardless of the <link rel="icon">, and the
    // icon only exists under the generated img/ tree — express.static needs a
    // directory root, so serve the file directly.
    app.get('/favicon.ico', (req, res) => {
        res.sendFile(path.join(__dirname, '../public/img/favicon.ico'))
    })

    if (process.env.NODE_ENV === 'production') app.use(nonceHtml)
}
