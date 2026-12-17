import React from "react"
import path from "path"
import fs from "fs"

// Caches this module parks on the `process` object so they survive across
// requests. Declared here purely so TypeScript knows about them; no runtime
// effect.
declare global {
    namespace NodeJS {
        interface Process {
            cssFileCache?: Record<string, string>
            deferredAssetsByRoute?: Map<any, { css: Set<any>; js: Set<any> }>
        }
    }
}

// ── CSS: read from disk and inline as <style> ──────────────────────────

// Process-level cache — survives across requests, reset on deploy.
if (!process.cssFileCache) process.cssFileCache = {}

// Per-route deferred asset paths/URLs learned from past SSRs — inlined in <head> on later visits
// so late <style> after </body> does not re-layout already-painted content. CSS file bodies use
// process.cssFileCache inside readCssFromDisk (no repeat disk read).
if (!process.deferredAssetsByRoute) process.deferredAssetsByRoute = new Map()

const routeRecord = (routeKey: any) => {
    let rec = process.deferredAssetsByRoute!.get(routeKey)
    if (!rec) {
        rec = { css: new Set(), js: new Set() }
        process.deferredAssetsByRoute!.set(routeKey, rec)
    }
    return rec
}

/** Stable key for caching deferred chunks — uses the matched route pattern (e.g. "/product/:name/:id")
 *  so all pages on the same route share one entry regardless of their actual URL parameters. */
export const getDeferredRouteKey = (req: any, allMatches: any = []) => {
    return allMatches?.length ? (allMatches[allMatches.length - 1]?.route?.path ?? null) : null
}

/** CSS paths (manifest-relative) previously deferred on this route — for <head> inlining. */
export const getCachedDeferredCssPathsForRoute = (routeKey: any) => {
    if (!routeKey) return []
    const rec = process.deferredAssetsByRoute!.get(routeKey)
    return rec ? [...rec.css] : []
}

/**
 * Record deferred asset paths/URLs for this route. Returns CSS paths not yet on the route so they
 * can be inlined after </body> only once; on later visits those paths are inlined in <head> instead.
 * JS URLs are always emitted in HTML on every navigation — skipping "cached" scripts would omit modules.
 * @returns {{ newCssPaths: string[] }}
 */
export const registerDeferredAssetsForRoute = (
    routeKey: any,
    { css = [], js = [] }: any = {},
    isBot = false
) => {
    if (!routeKey) return { newCssPaths: [] }
    const rec = routeRecord(routeKey)
    const newCssPaths: any[] = []
    for (const p of css) {
        if (!p) continue
        if (!rec.css.has(p)) newCssPaths.push(p)
        rec.css.add(p)
    }
    if (!isBot) {
        for (const url of js) {
            if (url) rec.js.add(url)
        }
    }
    return { newCssPaths }
}

/**
 * Cached deferred script URLs for this route, excluding URLs already loaded as critical scripts.
 * @param {string|null} routeKey - Matched route pattern.
 * @param {Iterable<string>} excludeUrls - Critical / head script src URLs.
 * @returns {string[]}
 */
export const getDeferredPreloadScriptUrls = (routeKey: any, excludeUrls: any = []) => {
    if (!routeKey) return []
    const rec = process.deferredAssetsByRoute!.get(routeKey)
    if (!rec) return []
    const exclude = new Set(excludeUrls)
    return [...rec.js].filter((url: any) => url && !exclude.has(url))
}

const INTEGRITY_VALUE = /^sha(256|384|512)-[A-Za-z0-9+/]+={0,2}( sha(256|384|512)-[A-Za-z0-9+/]+={0,2})*$/

/**
 * Subresource Integrity attributes for a URL, from the integrity manifest
 * ({ [url]: "sha384-..." }). Returns null when the URL has no valid entry.
 */
const getIntegrityAttributes = (url: any, integrityManifest: any) => {
    const integrity = integrityManifest?.[url]
    if (typeof integrity !== "string" || !INTEGRITY_VALUE.test(integrity)) return null
    return { integrity, crossOrigin: "anonymous" }
}

/**
 * React <link rel="modulepreload"> elements (deduped). Use before matching <script type="module">.
 * @param {string[]} jsUrls
 * @param {string} [keyPrefix] - Unique prefix for React keys when rendering multiple lists.
 * @param {string} [nonce] - CSP nonce, applied when nonce-based CSP is enabled (see CSP_NONCE_ENABLE).
 * @param {object} [integrityManifest] - SRI hashes keyed by URL, set when SCRIPT_INTEGRITY_ENABLE is on.
 */
export const generateModulePreloadLinkElements = (
    jsUrls: any = [],
    keyPrefix = "modulepreload",
    nonce?: string,
    integrityManifest: any = {}
) =>
    [...new Set<any>(jsUrls)].map((url: any, i: number) =>
        React.createElement("link", {
            key: `${keyPrefix}-${i}`,
            rel: "modulepreload",
            href: url,
            fetchPriority: "high",
            ...(nonce ? { nonce } : {}),
            ...getIntegrityAttributes(url, integrityManifest),
        })
    )

/**
 * `Link` header values preloading JS, for a CDN to replay as a 103 Early Hint. `crossorigin` matches
 * the module scripts' CORS mode so the response is reused; Chrome ignores `modulepreload` in a 103.
 * With SCRIPT_INTEGRITY_ENABLE the script tags carry `integrity`, and the browser only uses a preload
 * whose integrity matches, so each entry carries the same hash.
 * @param {object} [integrityManifest] - SRI hashes keyed by URL, set when SCRIPT_INTEGRITY_ENABLE is on.
 */
export const generateLinkHeader = (
    jsUrls: string[] = [],
    fetchPriority?: "high" | "low",
    integrityManifest: any = {}
) =>
    [...new Set(jsUrls)].map((url) => {
        const parts = [`<${url}>`, "rel=preload", "as=script", "crossorigin"]
        if (fetchPriority) parts.push(`fetchpriority=${fetchPriority}`)
        const sri = getIntegrityAttributes(url, integrityManifest)
        if (sri) parts.push(`integrity="${sri.integrity}"`)
        return parts.join("; ")
    })

export type EarlyHintLink = {
    url: string
    rel: "preconnect" | "preload"
    as?: string
    type?: string
    crossorigin?: boolean
    fetchPriority?: "high" | "low"
}

// App-supplied entries must be visible ASCII without <, > or ": Node throws ERR_INVALID_CHAR on other
// header values, which would fail the render. Others are dropped with one warning per URL.
const HEADER_SAFE = /^[\x21-\x7e]+$/
const isHeaderSafe = (value: unknown) =>
    value === undefined || (typeof value === "string" && HEADER_SAFE.test(value) && !/[<>"]/.test(value))
const warnedUnsafeLinks = new Set<string>()
const isSafeEarlyHintLink = (link: EarlyHintLink) => {
    if (isHeaderSafe(link.url) && isHeaderSafe(link.as) && isHeaderSafe(link.type)) return true
    const key = String(link.url)
    if (!warnedUnsafeLinks.has(key) && warnedUnsafeLinks.size < 100) {
        warnedUnsafeLinks.add(key)
        console.warn(
            `[catalyst] Early Hints: skipped ${JSON.stringify(key)}. url, as and type must be visible ASCII ` +
                'without <, > or ", so percent-encode non-ASCII paths.'
        )
    }
    return false
}

/** `Link` header values for the app's preconnect/preload entries (EARLY_HINTS_LINKS, getEarlyHintLinks). */
export const generateCustomLinkHeader = (links: EarlyHintLink[] = []) =>
    links
        .filter((link) => link?.url && (link.rel === "preload" || link.rel === "preconnect"))
        .filter(isSafeEarlyHintLink)
        .map((link) => {
            const parts = [`<${link.url}>`, `rel=${link.rel}`]
            if (link.as) parts.push(`as=${link.as}`)
            if (link.type) parts.push(`type="${link.type}"`)
            if (link.crossorigin) parts.push("crossorigin")
            if (link.fetchPriority) parts.push(`fetchpriority=${link.fetchPriority}`)
            return parts.join("; ")
        })

/**
 * Read CSS files from disk and return concatenated CSS string for inlining.
 * @param {string[]} cssPaths - Relative CSS paths (from manifest).
 * @param {string} basePath  - Build output directory on disk.
 * @param {string[]} [inlinedPaths] - If given, receives each path whose content was inlined.
 * @returns {string} Concatenated CSS content.
 */
export const readCssFromDisk = (cssPaths: any = [], basePath?: string, inlinedPaths?: string[]) => {
    if (!cssPaths.length) return ""

    const seen = new Set()
    const chunks: any[] = []

    for (const asset of cssPaths) {
        if (!asset || seen.has(asset)) continue
        seen.add(asset)
        if (asset.startsWith("http")) continue

        // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - asset paths come from the Vite build manifest generated at build time, never from a request, so there is no user-controlled input here.
        const filePath = path.isAbsolute(asset) ? asset : path.join(basePath!, asset.replace(/^\/+/, ""))

        try {
            if (!process.cssFileCache![filePath]) {
                process.cssFileCache![filePath] = fs.readFileSync(filePath, "utf8")
            }
            if (process.cssFileCache![filePath]) {
                chunks.push(process.cssFileCache![filePath])
                inlinedPaths?.push(asset)
            }
        } catch {
            // Silently skip unreadable assets in production
        }
    }

    return chunks.join("\n")
}

// ── React elements (for SSR rendering inside <Head>) ───────────────────

// Unsupported stylesheet type: not fetched by the preload scanner of older Chromium, which ignores `disabled`.
const INLINED_CSS_MARKER_TYPE = "text/x-inlined"

const escapeHtmlAttr = (value: any) =>
    String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

/**
 * <link rel="stylesheet"> markers for CSS that is already inlined as <style>.
 * Vite's preload helper skips a CSS dependency when `link[href=url][rel=stylesheet]` exists,
 * so these stop the client from downloading inlined CSS again. The unsupported type and
 * `disabled` together keep every browser from fetching or applying them.
 * @param {string[]} cssUrls
 */
export const generateInlinedCssMarkerElements = (cssUrls: any = []) =>
    [...new Set<any>(cssUrls)].map((url: any, i: number) =>
        React.createElement("link", {
            key: `inlined-css-${i}`,
            rel: "stylesheet",
            type: INLINED_CSS_MARKER_TYPE,
            href: url,
            disabled: true,
            "data-inlined": "",
        })
    )

/**
 * <script type="module"> React elements for JS assets.
 * @param {string[]} jsUrls
 * @param {string} [nonce] - CSP nonce, applied when nonce-based CSP is enabled (see CSP_NONCE_ENABLE).
 * @param {object} [integrityManifest] - SRI hashes keyed by URL, set when SCRIPT_INTEGRITY_ENABLE is on.
 */
export const generateScriptElements = (jsUrls: any = [], nonce?: string, integrityManifest: any = {}) =>
    [...new Set<any>(jsUrls)].map((url: any, i: number) =>
        React.createElement("script", {
            key: `js-${i}`,
            type: "module",
            src: url,
            ...(nonce ? { nonce } : {}),
            ...getIntegrityAttributes(url, integrityManifest),
        })
    )

// ── HTML strings (for streaming injection after body via res.write) ────

/**
 * <link rel="stylesheet"> HTML strings for deferred CSS (non-blocking, after body).
 */
export const generateCssLinkStrings = (cssUrls: any = []) =>
    [...new Set<any>(cssUrls)].map((url: any) => `<link rel="stylesheet" href="${url}">`).join("")

/**
 * HTML-string version of generateInlinedCssMarkerElements, for CSS inlined after body.
 */
export const generateInlinedCssMarkerStrings = (cssUrls: any = []) =>
    [...new Set<any>(cssUrls)]
        .map(
            (url: any) =>
                `<link rel="stylesheet" type="${INLINED_CSS_MARKER_TYPE}" href="${escapeHtmlAttr(url)}" disabled data-inlined>`
        )
        .join("")

/**
 * <link rel="modulepreload"> + <script type="module"> HTML strings.
 * @param {string[]} jsUrls
 * @param {string} [nonce] - CSP nonce, applied when nonce-based CSP is enabled (see CSP_NONCE_ENABLE).
 * @param {object} [integrityManifest] - SRI hashes keyed by URL, set when SCRIPT_INTEGRITY_ENABLE is on.
 */
export const generateScriptStrings = (jsUrls: any = [], nonce?: string, integrityManifest: any = {}) => {
    const nonceAttr = nonce ? ` nonce="${nonce}"` : ""
    return [...new Set<any>(jsUrls)]
        .map((url: any) => {
            const sri = getIntegrityAttributes(url, integrityManifest)
            const sriAttr = sri ? ` integrity="${sri.integrity}" crossorigin="${sri.crossOrigin}"` : ""
            return `<script type="module"${nonceAttr}${sriAttr} src="${url}"></script>`
        })
        .join("")
}
