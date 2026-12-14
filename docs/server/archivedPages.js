// Guides that only apply to Catalyst 0.x (webpack builds). They are served from
// the frozen 0.x docs under /v/0/ and shown only when that version is selected.
// Latest (1.x) no longer carries them, so the old URLs redirect (301) there.
export const ARCHIVED_PAGES = {
    '/content/Guides and Tutorials/webpack-customization':
        '/v/0/content/Guides and Tutorials/webpack-customization',
    '/content/Guides and Tutorials/react-compiler':
        '/v/0/content/Guides and Tutorials/react-compiler',
}

const encodePath = (path) => encodeURI(path)

/** [from, to] pairs with encoded paths, with and without a trailing slash. */
export const archivedRedirects = () =>
    Object.entries(ARCHIVED_PAGES).map(([from, to]) => [
        encodePath(from),
        encodePath(to),
    ])
