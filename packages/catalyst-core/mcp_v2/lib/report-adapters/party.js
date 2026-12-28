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

const COUNTRY_SECOND_LEVELS = new Set(["ac", "co", "com", "edu", "gov", "net", "org"])

/** Approximate the registrable domain, including common two-level country suffixes. */
function siteOf(host) {
    const labels = String(host || "").replace(/\.$/, "").split(".")
    const countrySuffix = /^[a-z]{2}$/.test(labels.at(-1)) && COUNTRY_SECOND_LEVELS.has(labels.at(-2))
    return labels.slice(countrySuffix ? -3 : -2).join(".")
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
