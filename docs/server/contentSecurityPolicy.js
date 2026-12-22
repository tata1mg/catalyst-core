// Inline scripts run only with this request's nonce. With CSP_NONCE_ENABLE,
// catalyst-core puts res.locals.cspNonce on every inline <script> it renders,
// but not on its inline <style> (critical CSS, streamed route CSS), so
// style-src keeps 'unsafe-inline': a nonce-only style-src makes the browser
// drop all of the page's CSS. The theme bootstrap script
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
// Without a nonce (CSP_NONCE_ENABLE off, or a catalyst-core older than 1.3.3)
// the inline tags carry none, so the policy falls back to 'unsafe-inline'
// rather than blocking the page.
export const contentSecurityPolicy = (nonce, bootstrapHash) =>
    [
        "default-src 'self'",
        nonce
            ? `script-src 'self' 'nonce-${nonce}' ${bootstrapHash} https://static.cloudflareinsights.com`
            : "script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: https://onemg.gumlet.io https://img.youtube.com https://placehold.co https://github.com https://avatars.githubusercontent.com",
        "media-src 'self' https://github.com https://release-assets.githubusercontent.com",
        "frame-src https://www.youtube-nocookie.com",
        "font-src 'self' data:",
        "connect-src 'self' https://raw.githubusercontent.com https://cloudflareinsights.com",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'self'",
    ].join('; ')
