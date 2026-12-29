// Guides that only apply to Catalyst 0.x (webpack builds). They are served from
// the frozen 0.x docs under /v/0/ and shown only when that version is selected.
// Latest (1.x) no longer carries them, so the old URLs redirect (301) there.
export const ARCHIVED_PAGES = {
    '/content/Guides and Tutorials/webpack-customization':
        '/v/0/content/Guides and Tutorials/webpack-customization',
    '/content/Guides and Tutorials/react-compiler':
        '/v/0/content/Guides and Tutorials/react-compiler',
    '/content/Best Practices/android-build-optimization':
        '/v/0/content/Best Practices/android-build-optimization',
}

// Pages whose URL changed when duplicate slugs were resolved. Old URLs keep working.
export const RENAMED_PAGES = {
    '/content/Migration/0.0.1-beta.4': '/content/Migration/version-upgrades',
    '/content/Best Practices/data-fetching':
        '/content/Best Practices/data-fetching-best-practices',
    '/content/Best Practices/universal-app':
        '/content/Best Practices/universal-app-best-practices',
    '/content/Core Concepts/ssr-flow': '/content/Core Concepts/app-shell',
    '/content/Core Concepts/state-management':
        '/content/Core Concepts/universal-app-state-management-flow',
    '/content/Core Concepts/Routing/routing/index':
        '/content/Routing/routing/index',
    '/content/Core Concepts/Routing/navigation': '/content/Routing/navigation',
    '/content/Core Concepts/Routing/routing/router-data-provider':
        '/content/Routing/routing/router-data-provider',
    '/content/Features and Customization/adding-middleware-on-the-server':
        '/content/Guides and Tutorials/adding-express-middlewares',
    '/content/Features and Customization/csrf':
        '/content/Best Practices/security',
    '/content/Features and Customization/suspense':
        '/content/Lazy Loading/suspense',
    '/content/Universal App/universal-app':
        '/content/Introduction/universal-app',
    '/content/Universal App/API': '/content/API Reference/hooks',
    '/content/Universal App/Offline-Support':
        '/content/Guides and Tutorials/First Universal App/Offline-Support',
}

const encodePath = (path) => encodeURI(path)

/** [from, to] pairs with encoded paths, with and without a trailing slash. */
export const archivedRedirects = () =>
    Object.entries({ ...ARCHIVED_PAGES, ...RENAMED_PAGES }).map(([from, to]) => [
        encodePath(from),
        encodePath(to),
    ])

const ARCHIVED_OR_RENAMED_MAP = new Map(archivedRedirects())

/**
 * Resolves an encoded canonical-candidate path against archived and renamed
 * pages so legacy redirects can land on the final URL in a single hop.
 */
export const resolveArchivedOrRenamed = (encodedPath) =>
    ARCHIVED_OR_RENAMED_MAP.get(encodedPath) ?? null

/** Registers the 301s for archived and renamed pages, keeping any query string. */
export const registerArchivedRedirects = (app) => {
    for (const [from, to] of archivedRedirects()) {
        app.get([from, `${from}/`], (req, res) => {
            const query = req.originalUrl.includes('?')
                ? req.originalUrl.slice(req.originalUrl.indexOf('?'))
                : ''
            res.redirect(301, `${to}${query}`)
        })
    }
}
