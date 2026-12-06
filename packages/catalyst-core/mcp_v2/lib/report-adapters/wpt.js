"use strict"

/**
 * RFC(devtools-mcp): WebPageTest JSON → normalized report.
 *
 * SCAFFOLD: intentionally not implemented. WebPageTest field names are unverified;
 * the RFC (3.13) says this adapter is built only after the team shares a real
 * exported WebPageTest JSON. Until then it returns a clear "not supported yet"
 * error instead of guessing field names.
 *
 * TODO(devtools-mcp): implement against a real export (median first view, kind: lab)
 * and add test/fixtures/wpt.json.
 *
 * New file.
 */

function fromWpt() {
    return {
        error:
            "WebPageTest reports are not supported yet. Share a real exported WebPageTest JSON so the adapter can be built against verified field names, or use a Lighthouse / PageSpeed Insights report.",
    }
}

module.exports = { fromWpt }
