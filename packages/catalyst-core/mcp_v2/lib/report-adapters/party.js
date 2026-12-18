"use strict"

/**
 * First- vs third-party classification for report assets.
 *
 * Tag managers and analytics are often proxied through the site's own host (for example
 * /gtm.js on the first-party domain), so the host alone is not enough: known tag and
 * pixel vendors are matched by URL too.
 */

const TAG_VENDORS =
    /(gtm\.js|\/gtag\/|googletagmanager|google-analytics|googleadservices|doubleclick|facebook\.net|connect\.facebook|fbevents|clarity\.ms|hotjar|segment\.(io|com)|clevertap|moengage|appsflyer|branch\.io|newrelic|nr-data|sentry-cdn|cdn\.mxpnl|mixpanel|amplitude)/i

/** last two host labels, a rough registrable domain (good enough to tell sites apart). */
function siteOf(host) {
    return String(host || "").split(".").slice(-2).join(".")
}

function isThirdParty(assetUrl, pageUrl) {
    if (!assetUrl) return false
    if (TAG_VENDORS.test(assetUrl)) return true
    try {
        const a = new URL(assetUrl, pageUrl || undefined)
        const p = pageUrl ? new URL(pageUrl) : null
        return p ? siteOf(a.hostname) !== siteOf(p.hostname) : false
    } catch {
        return false
    }
}

module.exports = { isThirdParty }
