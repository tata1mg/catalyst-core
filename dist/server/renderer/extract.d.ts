import React from "react";
declare global {
    namespace NodeJS {
        interface Process {
            cssFileCache?: Record<string, string>;
            deferredAssetsByRoute?: Map<any, {
                css: Set<any>;
                js: Set<any>;
            }>;
        }
    }
}
/** Stable key for caching deferred chunks — uses the matched route pattern (e.g. "/product/:name/:id")
 *  so all pages on the same route share one entry regardless of their actual URL parameters. */
export declare const getDeferredRouteKey: (req: any, allMatches?: any) => any;
/** CSS paths (manifest-relative) previously deferred on this route — for <head> inlining. */
export declare const getCachedDeferredCssPathsForRoute: (routeKey: any) => any[];
/**
 * Record deferred asset paths/URLs for this route. Returns CSS paths not yet on the route so they
 * can be inlined after </body> only once; on later visits those paths are inlined in <head> instead.
 * JS URLs are always emitted in HTML on every navigation — skipping "cached" scripts would omit modules.
 * @returns {{ newCssPaths: string[] }}
 */
export declare const registerDeferredAssetsForRoute: (routeKey: any, { css, js }?: any, isBot?: boolean) => {
    newCssPaths: any[];
};
/**
 * Cached deferred script URLs for this route, excluding URLs already loaded as critical scripts.
 * @param {string|null} routeKey - Matched route pattern.
 * @param {Iterable<string>} excludeUrls - Critical / head script src URLs.
 * @returns {string[]}
 */
export declare const getDeferredPreloadScriptUrls: (routeKey: any, excludeUrls?: any) => any[];
/**
 * React <link rel="modulepreload"> elements (deduped). Use before matching <script type="module">.
 * @param {string[]} jsUrls
 * @param {string} [keyPrefix] - Unique prefix for React keys when rendering multiple lists.
 * @param {string} [nonce] - CSP nonce, applied when nonce-based CSP is enabled (see CSP_NONCE_ENABLE).
 * @param {object} [integrityManifest] - SRI hashes keyed by URL, set when SCRIPT_INTEGRITY_ENABLE is on.
 */
export declare const generateModulePreloadLinkElements: (jsUrls?: any, keyPrefix?: string, nonce?: string, integrityManifest?: any) => React.DetailedReactHTMLElement<{
    integrity: string;
    crossOrigin: string;
    key: string;
    rel: string;
    href: any;
    fetchPriority: string;
    nonce?: string;
}, HTMLElement>[];
/**
 * `Link` header values (one per URL) preloading JS, sent on the 200 for a CDN's Early Hints (e.g.
 * Cloudflare) to learn and replay as a 103. `as=script` + `crossorigin` matches the CORS mode of the
 * `<script type="module">` and `modulepreload` tags, so the hinted response is reused instead of
 * downloaded twice. Chrome only honours `preload`/`preconnect` in a 103, hence not `modulepreload`.
 */
export declare const generateLinkHeader: (jsUrls?: string[], fetchPriority?: "high" | "low") => string[];
export type EarlyHintLink = {
    url: string;
    rel: "preconnect" | "preload";
    as?: string;
    type?: string;
    crossorigin?: boolean;
    fetchPriority?: "high" | "low";
};
/**
 * `Link` header values for app-supplied preconnect/preload entries: third-party origins, fonts,
 * a static LCP image. Never hardcoded here: the app declares them via EARLY_HINTS_LINKS or the
 * getEarlyHintLinks hook (see handler.tsx), and this only formats them.
 */
export declare const generateCustomLinkHeader: (links?: EarlyHintLink[]) => string[];
/**
 * Read CSS files from disk and return concatenated CSS string for inlining.
 * @param {string[]} cssPaths - Relative CSS paths (from manifest).
 * @param {string} basePath  - Build output directory on disk.
 * @returns {string} Concatenated CSS content.
 */
export declare const readCssFromDisk: (cssPaths?: any, basePath?: string) => string;
/**
 * <script type="module"> React elements for JS assets.
 * @param {string[]} jsUrls
 * @param {string} [nonce] - CSP nonce, applied when nonce-based CSP is enabled (see CSP_NONCE_ENABLE).
 * @param {object} [integrityManifest] - SRI hashes keyed by URL, set when SCRIPT_INTEGRITY_ENABLE is on.
 */
export declare const generateScriptElements: (jsUrls?: any, nonce?: string, integrityManifest?: any) => React.DetailedReactHTMLElement<{
    integrity: string;
    crossOrigin: string;
    key: string;
    type: string;
    src: any;
    nonce?: string;
}, HTMLElement>[];
/**
 * <link rel="stylesheet"> HTML strings for deferred CSS (non-blocking, after body).
 */
export declare const generateCssLinkStrings: (cssUrls?: any) => string;
/**
 * <link rel="modulepreload"> + <script type="module"> HTML strings.
 * @param {string[]} jsUrls
 * @param {string} [nonce] - CSP nonce, applied when nonce-based CSP is enabled (see CSP_NONCE_ENABLE).
 * @param {object} [integrityManifest] - SRI hashes keyed by URL, set when SCRIPT_INTEGRITY_ENABLE is on.
 */
export declare const generateScriptStrings: (jsUrls?: any, nonce?: string, integrityManifest?: any) => string;
