/* eslint-disable no-restricted-globals */
// generateOfflineManifest.js writes `self.__CATALYST_OFFLINE__ = {...}` above
// this source at build time. The routes ride in the worker file itself, so a
// new build changes its bytes and the browser's own update check delivers them.
const { buildId, routes, assetBase } = self.__CATALYST_OFFLINE__

const OFFLINE_URL = "/offline.html"
const CACHE_PREFIX = "catalyst-offline"
const FALLBACK_CACHE = `${CACHE_PREFIX}-fallback`
const ROUTE_CACHE = `${CACHE_PREFIX}-routes-${buildId}`
const ASSET_CACHE = `${CACHE_PREFIX}-assets-${buildId}`
// Only the build's own assets are cached. Anything else (analytics tags,
// third-party images) goes straight to the network.
// Ends in a slash, as Vite's `base` does, so "/assets" does not match "/assets2/".
const ASSET_PREFIX = new URL(assetBase, self.location.origin).href.replace(/\/?$/, "/")

const routeRegexes = routes.flatMap((route) => {
    try {
        // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp - route.regex is generated at build time by generateOfflineManifest.js's routeRegex(), which escapes every regex metacharacter in literal path segments and only ever emits flat (non-nested, non-repeating) patterns for :param and * segments — it cannot produce a catastrophic-backtracking shape. The manifest itself is same-origin build output, not user-submitted at runtime.
        return [new RegExp(route.regex)]
    } catch (_) {
        return []
    }
})

self.addEventListener("install", (event) => {
    event.waitUntil(
        (async () => {
            await cacheOfflineFallback()
            await self.skipWaiting()
        })()
    )
})

self.addEventListener("activate", (event) => {
    event.waitUntil(
        (async () => {
            const keep = new Set([FALLBACK_CACHE, ROUTE_CACHE, ASSET_CACHE])
            const cacheNames = await caches.keys()
            await Promise.all(
                cacheNames
                    .filter((name) => name.startsWith(CACHE_PREFIX) && !keep.has(name))
                    .map((name) => caches.delete(name))
            )
            await self.clients.claim()
        })()
    )
})

self.addEventListener("fetch", (event) => {
    const { request } = event
    if (request.method !== "GET") return

    if (request.mode === "navigate" || request.destination === "document") {
        const { pathname } = new URL(request.url)
        if (routeRegexes.some((regex) => regex.test(pathname))) event.respondWith(handleNavigation(event))
        return
    }

    if (
        ["script", "style", "font", "image"].includes(request.destination) &&
        request.url.startsWith(ASSET_PREFIX)
    ) {
        event.respondWith(handleAsset(event))
    }
})

async function cacheOfflineFallback() {
    try {
        const cache = await caches.open(FALLBACK_CACHE)
        const response = await fetch(OFFLINE_URL, { cache: "no-store" })
        if (response.ok) await cache.put(OFFLINE_URL, response)
    } catch (_) {
        // The offline fallback remains unavailable until a later successful install.
    }
}

// Not awaited: a full storage quota must never fail or delay the response.
function store(event, cacheName, key, response) {
    event.waitUntil(
        caches
            .open(cacheName)
            .then((cache) => cache.put(key, response))
            .catch(() => {})
    )
}

async function handleNavigation(event) {
    const { request } = event
    try {
        const response = await fetch(request)
        const contentType = response.headers.get("content-type") || ""
        if (response.ok && contentType.includes("text/html")) {
            store(event, ROUTE_CACHE, request.url, response.clone())
        }
        return response
    } catch (_) {
        const cached = await caches.match(request.url, { cacheName: ROUTE_CACHE })
        return cached || (await caches.match(OFFLINE_URL)) || fetch(OFFLINE_URL)
    }
}

async function handleAsset(event) {
    const { request } = event
    const cached = await caches.match(request, { cacheName: ASSET_CACHE })
    if (cached) return cached

    const response = await fetch(request)
    // Opaque covers build assets on a CDN loaded without `crossorigin`.
    if (response.ok || response.type === "opaque") store(event, ASSET_CACHE, request, response.clone())
    return response
}
