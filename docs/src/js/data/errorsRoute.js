/**
 * Pure decisions for the /errors/:category/:code pages, kept free of React and
 * network code so they can be unit-tested.
 *
 * The catalog is the generated `{ CODE: { category, message, details,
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
 * from the source file must not break the other pages or the sitemaps.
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

const CATEGORY_CONTEXT = {
    AI: {
        summary:
            'AI errors come from the Catalyst AI server route, browser WebGPU workers, or on-device native model bridges when a provider, key, package, or capability is missing.',
        guideLabel: 'Catalyst AI errors guide',
        guideUrl: '/content/Catalyst AI/errors',
    },
    ANDROID: {
        summary:
            'Android errors happen while checking the Android SDK, emulators, Gradle toolchains, signing keys, or device builds during CLI commands.',
        guideLabel: 'Android emulator setup guide',
        guideUrl: '/content/Guides and Tutorials/android-emulator-setup',
    },
    BUNDLE: {
        summary:
            'Bundle errors are raised while Vite compiles or optimizes client and server builds for a Catalyst project.',
        guideLabel: 'Vite customization guide',
        guideUrl: '/content/Guides and Tutorials/vite-customization',
    },
    CCA: {
        summary:
            'CCA errors are emitted by create-catalyst-app when scaffolding a new Catalyst workspace or installing starter dependencies.',
        guideLabel: 'Getting started guide',
        guideUrl: '/content/Introduction/getting-started',
    },
    IOS: {
        summary:
            'iOS errors happen when Xcode, Command Line Tools, CocoaPods, simulators, or signing settings are missing or misconfigured during iOS commands.',
        guideLabel: 'iOS simulator setup guide',
        guideUrl: '/content/Guides and Tutorials/ios-emulator-setup',
    },
    NATIVE: {
        summary:
            'Native errors cover universal app configuration, WebBridge setup, and native shell integration shared across Android and iOS builds.',
        guideLabel: 'Universal app overview',
        guideUrl: '/content/Introduction/universal-app',
    },
    PREFLIGHT: {
        summary:
            'Preflight errors come from Catalyst CLI environment checks that run before starting dev servers or native builds.',
        guideLabel: 'CLI reference',
        guideUrl: '/content/cli-reference',
    },
    PROCESS: {
        summary:
            'Process errors indicate a CLI subprocess, dev server, or native build command exited unexpectedly or could not be spawned.',
        guideLabel: 'CLI reference',
        guideUrl: '/content/cli-reference',
    },
    'RUNTIME-NATIVE': {
        summary:
            'Native runtime errors occur inside the iOS or Android WebView shell when a bridge action, permission prompt, or device API fails.',
        guideLabel: 'Error API reference',
        guideUrl: '/content/API Reference/error-api',
    },
    'RUNTIME-WEB': {
        summary:
            'Web runtime errors occur during SSR, streaming, PPR, hydration, or client navigation in a Catalyst app.',
        guideLabel: 'Rendering modes guide',
        guideUrl: '/content/Core Concepts/rendering-modes',
    },
}

const DEFAULT_CATEGORY_CONTEXT = {
    summary:
        'This error is part of the Catalyst framework error catalog. Check the details and suggested action above to resolve it.',
    guideLabel: 'Error API reference',
    guideUrl: '/content/API Reference/error-api',
}

/** Category description and related guide link for an error reference page. */
export function categoryContext(category) {
    return (
        (category && Object.hasOwn(CATEGORY_CONTEXT, category)
            ? CATEGORY_CONTEXT[category]
            : null) || DEFAULT_CATEGORY_CONTEXT
    )
}

/** Up to `limit` sibling error codes in the same category, excluding `currentCode`. */
export function relatedCodes(catalog, category, currentCode, limit = 6) {
    if (!catalog || !category || limit <= 0) return []
    return Object.entries(catalog)
        .filter(([code, entry]) => entry?.category === category && code !== currentCode)
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(0, limit)
        .map(([code, entry]) => ({ code, message: entry.message }))
}

/** schema.org TechArticle + BreadcrumbList JSON-LD for a valid error code page. */
export function errorStructuredData(
    code,
    entry,
    siteUrl = 'https://catalyst.1mg.com'
) {
    const origin = siteUrl.replace(/\/$/, '')
    const { title, description } = errorPageMeta(code, entry)
    const category = entry.category
    const url = `${origin}/errors/${encodeURIComponent(category)}/${encodeURIComponent(code)}`
    return [
        {
            '@context': 'https://schema.org',
            '@type': 'TechArticle',
            headline: title.replace(/ \| Catalyst$/, ''),
            description,
            url,
            inLanguage: 'en',
            isPartOf: { '@type': 'WebSite', name: 'Catalyst', url: origin },
        },
        {
            '@context': 'https://schema.org',
            '@type': 'BreadcrumbList',
            itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'Catalyst', item: origin },
                { '@type': 'ListItem', position: 2, name: 'Errors', item: `${origin}/errors` },
                {
                    '@type': 'ListItem',
                    position: 3,
                    name: category,
                    item: `${origin}/errors#${encodeURIComponent(category)}`,
                },
                { '@type': 'ListItem', position: 4, name: code, item: url },
            ],
        },
    ]
}
