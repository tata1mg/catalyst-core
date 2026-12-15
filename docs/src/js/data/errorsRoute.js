/**
 * Pure decisions for the /errors/:category/:code pages, kept free of React and
 * network code so they can be unit-tested.
 *
 * The catalog is the live `{ CODE: { category, message, details,
 * suggestedAction } }` map from errors/index.json.
 */

/**
 * The catalog entry for a code, own keys only: `constructor` or `__proto__`
 * must not resolve to something inherited from Object.prototype.
 */
export function lookupEntry(catalog, code) {
    return catalog && code && Object.hasOwn(catalog, code) ? catalog[code] : null
}

/**
 * Keeps only well-formed catalog entries: a string category and message, and
 * string (or absent) details and suggestedAction. A single malformed entry
 * from the remote file must not break the other pages or the sitemaps.
 */
export function sanitizeCatalog(data) {
    const catalog = {}
    let dropped = 0
    for (const [code, entry] of Object.entries(data ?? {})) {
        const ok =
            entry &&
            typeof entry === 'object' &&
            !Array.isArray(entry) &&
            typeof entry.category === 'string' &&
            entry.category !== '' &&
            typeof entry.message === 'string' &&
            entry.message !== ''
        if (!ok) {
            dropped++
            continue
        }
        catalog[code] = {
            ...entry,
            details: typeof entry.details === 'string' ? entry.details : '',
            suggestedAction:
                typeof entry.suggestedAction === 'string' ? entry.suggestedAction : '',
        }
    }
    return { catalog, dropped }
}

/**
 * What to do with a request for /errors/<category>/<code>:
 *   ok        the exact category and code exist
 *   redirect  the code exists but the URL has the wrong case or category, so
 *             send a permanent redirect to the canonical URL (otherwise every
 *             case variant is its own indexable duplicate)
 *   notFound  no such code (answer 404, not a 200 "not found" page)
 */
export function resolveErrorRequest(catalog, { category, code } = {}) {
    if (!catalog || !code) return { kind: 'notFound' }
    const key =
        Object.hasOwn(catalog, code)
            ? code
            : Object.keys(catalog).find(
                  (k) => k.toLowerCase() === String(code).toLowerCase()
              )
    if (!key) return { kind: 'notFound' }
    const entry = catalog[key]
    if (key === code && entry.category === category) {
        return { kind: 'ok', code: key, entry }
    }
    return {
        kind: 'redirect',
        to: `/errors/${encodeURIComponent(entry.category)}/${encodeURIComponent(key)}`,
    }
}

const clip = (text, max) =>
    text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`

/**
 * Title and description for search results. People search for the error's own
 * wording, so the catalog message leads.
 */
export function errorPageMeta(code, entry) {
    if (!entry) {
        return {
            title: `${code || 'Error'} | Catalyst Errors`,
            description: `Reference for Catalyst framework error ${code || ''}.`.trim(),
        }
    }
    // The message leads: it is the wording people search for.
    const description = [entry.message, entry.details, entry.suggestedAction]
        .filter(Boolean)
        .join(' ')
    return {
        title: `${code}: ${clip(entry.message || 'Catalyst error', 45)} | Catalyst`,
        description: clip(
            description || `${entry.message || 'Catalyst framework error'} (${code}).`,
            155
        ),
    }
}

/**
 * Search-engine and link-preview crawlers. They get a different page than
 * people when the live catalog is unreachable (see ErrorPage), so the check is
 * kept narrow: only well-known crawler tokens.
 */
export function isCrawler(userAgent) {
    return /googlebot|bingbot|duckduckbot|baiduspider|yandexbot|applebot|slurp|facebookexternalhit|twitterbot|linkedinbot|slackbot|google-inspectiontool|storebot-google|googleother|gptbot|claudebot|perplexitybot|ccbot/i.test(
        String(userAgent ?? '')
    )
}

/** Error codes and categories look like `NATIVE-005` / `RUNTIME-NATIVE`. */
export function looksLikeErrorCode(category, code) {
    const shape = /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/
    return shape.test(String(category ?? '')) && shape.test(String(code ?? ''))
}
