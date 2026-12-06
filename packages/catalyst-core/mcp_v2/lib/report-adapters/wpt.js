"use strict"

/**
 * WebPageTest JSON → normalized report.
 *
 * Not implemented yet: WebPageTest field names are unverified, so this adapter is
 * built only once the team shares a real exported WebPageTest JSON. Until then it
 * returns a clear "not supported yet" error instead of guessing field names.
 *
 * TODO: implement against a real export (median first view, kind: lab).
 */

function fromWpt() {
    return {
        error:
            "WebPageTest reports are not supported yet. Share a real exported WebPageTest JSON so the adapter can be built against verified field names, or use a Lighthouse / PageSpeed Insights report.",
    }
}

module.exports = { fromWpt }
