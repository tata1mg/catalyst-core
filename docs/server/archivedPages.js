// Guides that only apply to Catalyst 0.x (webpack builds). They are served from
// the frozen 0.x docs under /v/0/ and shown only when that version is selected.
// Latest (1.x) no longer carries them, so the old URLs redirect (301) there.
export const ARCHIVED_PAGES = {
    '/content/Guides and Tutorials/webpack-customization':
        '/v/0/content/Guides and Tutorials/webpack-customization',
    '/content/Guides and Tutorials/react-compiler':
        '/v/0/content/Guides and Tutorials/react-compiler',
}

// Pages whose URL changed when duplicate slugs were resolved. Old URLs keep working.
export const RENAMED_PAGES = {
    '/content/Migration/0.0.1-beta.4': '/content/Migration/version-upgrades',
    '/content/Best Practices/data-fetching':
        '/content/Best Practices/data-fetching-best-practices',
    '/content/Best Practices/universal-app':
        '/content/Best Practices/universal-app-best-practices',
}

const encodePath = (path) => encodeURI(path)

/** [from, to] pairs with encoded paths, with and without a trailing slash. */
export const archivedRedirects = () =>
    Object.entries({ ...ARCHIVED_PAGES, ...RENAMED_PAGES }).map(([from, to]) => [
        encodePath(from),
        encodePath(to),
    ])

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
