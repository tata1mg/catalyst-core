// HTML pages revalidate on every request, so a deploy is never hidden behind a
// stale page that points at asset files that no longer exist. The header is
// set from the app because the proxy in front adds a blanket no-store that
// nobody remembers the reason for (see PR #699); once that is removed the
// pages must not be left with no Cache-Control at all.
//
// It is added at write time and only to HTML responses that have not set their
// own value, so static files (one-year max-age) and sitemaps keep theirs.
export function htmlCacheControl(req, res, next) {
    const writeHead = res.writeHead
    res.writeHead = function (...args) {
        const type = String(res.getHeader('Content-Type') ?? '')
        if (!res.getHeader('Cache-Control') && /^text\/html\b/i.test(type)) {
            res.setHeader('Cache-Control', 'no-cache')
        }
        return writeHead.apply(this, args)
    }
    next()
}
