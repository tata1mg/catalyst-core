import crypto from 'crypto'
import express from 'express'
import fs from 'fs'
import path from 'path'
import expressStaticGzip from 'express-static-gzip'
import { legacyRedirect } from './legacyRedirects.js'
import { archivedRedirects } from './archivedPages.js'
import { createSitemapHandlers } from './sitemaps.js'
import { loadErrorsCatalog } from '../src/js/data/errorsCatalog'
import { BOOTSTRAP_SNIPPET } from '../src/js/components/DocumentBootstrap.js'

// Server middlewares are added here.

// Inline scripts and styles run only with this request's nonce. With
// CSP_NONCE_ENABLE, catalyst-core puts res.locals.cspNonce on every inline
// <script> and <style> it renders. The theme bootstrap script
// (DocumentBootstrap) renders inside the app, which has no nonce, so it is
// allowed by its hash. Cloudflare reads the nonce from this header and puts
// it on the bot-detection script it injects. Every origin below is one the
// site loads today:
//   img-src     onemg.gumlet.io                  landing and social images
//               img.youtube.com, placehold.co    video thumbnails (VideoLinkGrid)
//               github.com, avatars.githubusercontent.com
//                                                contributor avatars on release
//                                                pages (github.com/<login>.png
//                                                redirects to avatars.*)
//   media-src   github.com, release-assets.githubusercontent.com
//                                                release films (release-pages.json;
//                                                /releases/download redirects to
//                                                release-assets.*)
//   connect-src raw.githubusercontent.com        error catalogue (data/errorsSource.js)
//               cloudflareinsights.com           Cloudflare Web Analytics beacon
//   script-src  static.cloudflareinsights.com    Cloudflare Web Analytics script,
//                                                injected at the edge
// Production only: the dev build loads assets and hot updates from the
// webpack dev server on another port.
const BOOTSTRAP_HASH = `'sha256-${crypto
    .createHash('sha256')
    .update(BOOTSTRAP_SNIPPET)
    .digest('base64')}'`

// Without a nonce (CSP_NONCE_ENABLE off, or a catalyst-core older than 1.3.3)
// the inline tags carry none, so the policy falls back to 'unsafe-inline'
// rather than blocking the page.
const contentSecurityPolicy = (nonce) =>
    [
        "default-src 'self'",
        nonce
            ? `script-src 'self' 'nonce-${nonce}' ${BOOTSTRAP_HASH} https://static.cloudflareinsights.com`
            : "script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com",
        nonce
            ? `style-src 'self' 'nonce-${nonce}'`
            : "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: https://onemg.gumlet.io https://img.youtube.com https://placehold.co https://github.com https://avatars.githubusercontent.com",
        "media-src 'self' https://github.com https://release-assets.githubusercontent.com",
        "font-src 'self' data:",
        "connect-src 'self' https://raw.githubusercontent.com https://cloudflareinsights.com",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'self'",
    ].join('; ')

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
        res.setHeader(
            'Content-Security-Policy',
            contentSecurityPolicy(res.locals.cspNonce)
        )
    }
    next()
}

export function addMiddlewares(app) {
    app.disable('x-powered-by')
    app.use(securityHeaders)

    // The Docusaurus site this replaced was mounted under /public_docs (and a
    // private twin under /private_docs), and every indexed URL carries that
    // prefix. This app serves the same permalinks at the root, so both
    // prefixes keep resolving, in a single hop to the canonical URL (see
    // legacyRedirects.js for the newline and trailing-slash handling).
    app.use(legacyRedirect)

    // Webpack-era guides live only in the 0.x docs now.
    for (const [from, to] of archivedRedirects()) {
        app.get([from, `${from}/`], (req, res) => {
            res.redirect(301, to)
        })
    }

    // Legacy entry point → first docs page.
    app.get(['/docs', '/docs/'], (req, res) => {
        res.redirect(301, '/content/Introduction/why-catalyst')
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
    // live sitemap per error category, read from the same GitHub catalog the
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
        loadCatalog: loadErrorsCatalog,
    })
    app.get('/sitemap.xml', sitemaps.index)
    app.get(/^\/sitemap-docs-([a-z0-9-]+)\.xml$/, sitemaps.docs)
    app.get(/^\/sitemap-errors-([a-z0-9-]+)\.xml$/, sitemaps.errors)
    app.get('/robots.txt', (req, res) => {
        res.type('text/plain')
        res.sendFile(path.join(__dirname, '../public/robots.txt'))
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
}
