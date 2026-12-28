// Use a style nonce only when the running core advertises support. Published
// builds without style nonces still need inline CSS. The theme bootstrap script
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
//   frame-src   www.youtube-nocookie.com        embedded talks (VideoLinkGrid)
//   connect-src raw.githubusercontent.com        error catalogue (data/errorsSource.js)
//               cloudflareinsights.com           Cloudflare Web Analytics beacon
//   script-src  static.cloudflareinsights.com    Cloudflare Web Analytics script,
//                                                injected at the edge
// Without a request nonce, both directives need the legacy fallback.
const header = 'Content-Security-Policy'
const noFallback = ['base-uri', 'form-action', 'frame-ancestors']

export const contentSecurityPolicy = (nonce, bootstrapHash, styleNonceSupported = false) =>
    [
        "default-src 'self'",
        nonce
            ? `script-src 'self' 'nonce-${nonce}' ${bootstrapHash} https://static.cloudflareinsights.com`
            : "script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com",
        nonce && styleNonceSupported === true
            ? `style-src 'self' 'nonce-${nonce}'`
            : "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: https://onemg.gumlet.io https://img.youtube.com https://placehold.co https://github.com https://avatars.githubusercontent.com",
        "media-src 'self' https://github.com https://release-assets.githubusercontent.com",
        "frame-src https://www.youtube-nocookie.com",
        "font-src 'self' data:",
        "connect-src 'self' https://raw.githubusercontent.com https://cloudflareinsights.com",
        "object-src 'none'",
        ...noFallback.map((directive) => `${directive} 'self'`),
    ].join('; ')

export function setContentSecurityPolicy(res, bootstrapHash) {
    const { cspNonce, cspStyleNonceSupported } = res.locals
    res.setHeader(header, contentSecurityPolicy(cspNonce, bootstrapHash, cspStyleNonceSupported))

    // serve-static redirects and Express finalhandler replace CSP just before
    // sending their own HTML. Keep their deny-all policy and complete it.
    const writeHead = res.writeHead
    res.writeHead = function (...args) {
        if (this.getHeader(header) === "default-src 'none'") {
            this.setHeader(header, ["default-src 'none'", ...noFallback.map((name) => `${name} 'none'`)].join('; '))
        }
        return writeHead.apply(this, args)
    }
}
