/**
 * Live loader for the framework error catalog.
 *
 * The list of error codes is the generated `errors/index.json` at the repo
 * root — the same file `catalyst-core`'s `getDocUrl()` points developers at.
 * Rather than bundle a snapshot at docs build time, this fetches it from
 * GitHub whenever a visitor lands on (or navigates to) an `/errors` page, so a
 * code added upstream shows up here without a docs redeploy.
 *
 * The branch it reads from lives in errorsSource.js (currently `epic/329`; see
 * that file for why and when it flips to `main`).
 *
 * `loadErrorsCatalog` itself never throws: callers get `{ ok: true, data }` or
 * `{ ok: false, reason }`. A route's `serverFetcher` may turn an unsuccessful
 * result into a status-coded Error (404 for an unknown code, 503 when the
 * catalog is unreachable), which the router exposes on `routeData.error` and
 * the SSR handler uses as the response status. Client navigation keeps the plain
 * sentinel so it renders every state itself.
 *
 * One cache serves the pages and the sitemaps (server/sitemaps.js). It refreshes
 * at most once per TTL however many requests arrive (concurrent callers share
 * one fetch), backs off briefly after a failure, and keeps serving the last good
 * catalog (`stale: true`) while GitHub is unreachable, or the copy bundled at
 * build time when there has not been one yet.
 */

import { ERRORS_INDEX_RAW_URL, githubBlobUrlFor } from './errorsSource.js'
import { sanitizeCatalog } from './errorsRoute.js'
import bundledSnapshot from '../generated/errorsSnapshot.js'

export { githubBlobUrlFor }

const TTL_MS = 5 * 60 * 1000
const FETCH_TIMEOUT_MS = 6000
// After a failed refresh, do not hit GitHub again for this long.
const FAILURE_BACKOFF_MS = 30 * 1000

// Process-local (SSR) / tab-local (CSR) state. `cache.data` is kept after it
// expires so it can still be served when a refresh fails.
let cache = { data: null, at: 0 }
let inflight = null
let failure = null
// Build-time copy of the catalog: served (marked stale) only when GitHub fails
// and there is no earlier good catalog, so an outage never yields an empty page.
let snapshotData = sanitizeCatalog(bundledSnapshot).catalog

export function rawIndexUrl() {
    return ERRORS_INDEX_RAW_URL
}

/** Test hook: forget all cached state. */
export function resetErrorsCatalogCache({ snapshot = null } = {}) {
    snapshotData = snapshot
    cache = { data: null, at: 0 }
    inflight = null
    failure = null
}

async function fetchCatalog() {
    let res
    try {
        res = await fetch(ERRORS_INDEX_RAW_URL, {
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
            headers: { accept: 'application/json' },
        })
    } catch (err) {
        return {
            ok: false,
            reason:
                err?.name === 'TimeoutError'
                    ? 'the request to GitHub timed out'
                    : 'GitHub could not be reached',
        }
    }

    if (!res.ok) {
        return {
            ok: false,
            status: res.status,
            reason: `GitHub returned HTTP ${res.status}`,
        }
    }

    let data
    try {
        data = await res.json()
    } catch {
        return { ok: false, reason: 'the error index could not be parsed' }
    }

    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        return { ok: false, reason: 'the error index was not in the expected shape' }
    }

    const { catalog, dropped } = sanitizeCatalog(data)
    if (Object.keys(catalog).length === 0) {
        return { ok: false, reason: 'the error index had no valid entries' }
    }
    if (dropped > 0) {
        console.warn(`errorsCatalog: ignored ${dropped} malformed entries in the error index`)
    }
    return { ok: true, data: catalog }
}

/**
 * @returns {Promise<{ok: true, data: Record<string, ErrorEntry>, stale?: boolean} | {ok: false, reason: string, status?: number}>}
 */
export async function loadErrorsCatalog() {
    const now = Date.now()
    if (cache.data && now - cache.at < TTL_MS) {
        return { ok: true, data: cache.data }
    }

    // The last good catalog beats an error page whenever a refresh fails.
    const staleOr = (res) => {
        if (cache.data) return { ok: true, data: cache.data, stale: true }
        if (snapshotData && Object.keys(snapshotData).length > 0) {
            return { ok: true, data: snapshotData, stale: true }
        }
        return res
    }

    if (failure && now - failure.at < FAILURE_BACKOFF_MS) {
        return staleOr(failure.res)
    }

    // Concurrent callers (a crawler asking for the index and every category
    // sitemap at once) share a single upstream fetch.
    if (!inflight) {
        inflight = fetchCatalog()
            .then((res) => {
                if (res.ok) {
                    cache = { data: res.data, at: Date.now() }
                    failure = null
                } else {
                    failure = { res, at: Date.now() }
                }
                return res
            })
            .finally(() => {
                inflight = null
            })
    }
    const res = await inflight
    return res.ok ? res : staleOr(res)
}

/**
 * Group a flat `{ code: entry }` map into `[{ category, codes: [...] }]`,
 * categories and codes each sorted, ready for the sidebar.
 */
export function groupByCategory(data) {
    const byCategory = new Map()
    for (const [code, entry] of Object.entries(data)) {
        const category = entry.category || 'UNKNOWN'
        if (!byCategory.has(category)) byCategory.set(category, [])
        byCategory.get(category).push(code)
    }
    return [...byCategory.entries()]
        .map(([category, codes]) => ({
            category,
            codes: codes.sort((a, b) => a.localeCompare(b, 'en', { numeric: true })),
        }))
        .sort((a, b) => a.category.localeCompare(b.category))
}

/**
 * @typedef {Object} ErrorEntry
 * @property {string} category
 * @property {string} message
 * @property {string} details
 * @property {string} suggestedAction
 * @property {string} docUrl
 */
