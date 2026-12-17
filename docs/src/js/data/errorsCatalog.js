import catalog from '../generated/errorsCatalog.js'

export { githubBlobUrlFor } from './errorsSource.js'

export function loadErrorsCatalog() {
    return { ok: true, data: catalog }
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
