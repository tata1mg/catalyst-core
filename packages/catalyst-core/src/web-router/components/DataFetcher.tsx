import React, { createContext, useContext, use, useMemo } from "react"
import { PPRRenderContext } from "./PPR.jsx"

interface RequestCache {
    promises: Map<string, any> | null
    data: Map<string, any> | null
}

interface PPRDataContextValue {
    phase?: "prerender" | "resume"
    cacheKey?: string | (() => string)
    cache?: RequestCache
}

/**
 * usePPRRouteData(fetcher): read route data with use(). On the server results are cached per
 * request (never in module state) and the shell prerender suspends without fetching. On the
 * client window.cachedData seeds a cache keyed by path and query, so hydration doesn't refetch
 * and a navigation to another query fetches again.
 */
export const PPRDataContext = createContext<PPRDataContextValue | null>(null)

const NEVER: any = { then() {} }

/** Cache key for a URL's route data: the path and the sorted query (the server writes window.cachedData under it). */
export const getRouteDataKey = (url: { pathname: string; searchParams: URLSearchParams }) => {
    const params = new URLSearchParams(url.searchParams)
    params.sort()
    const query = params.toString()
    return query ? `${url.pathname}?${query}` : url.pathname
}

const createRequestCache = (): RequestCache => ({ promises: new Map(), data: new Map() })
const createLazyRequestCache = (): RequestCache => ({ promises: null, data: null })

function ensureCacheMaps(cache: RequestCache): { promises: Map<string, any>; data: Map<string, any> } {
    if (!cache.promises) cache.promises = new Map()
    if (!cache.data) cache.data = new Map()
    return cache as { promises: Map<string, any>; data: Map<string, any> }
}

// Client-side cache only (one user per page). Bounded so long sessions don't grow it.
const CLIENT_CACHE_MAX = 100
const clientCache = createRequestCache()
// How long a failed client fetch keeps being returned before the next render retries it.
const FAILED_FETCH_KEEP_MS = 2000
const remember = (map: Map<string, any>, key: string, value: any) => {
    map.delete(key)
    map.set(key, value)
    if (map.size > CLIENT_CACHE_MAX) map.delete(map.keys().next().value)
}

function getSuspensePromise(cache: RequestCache, fetcher: () => any, cacheKey: string) {
    const maps = ensureCacheMaps(cache)
    const existing = maps.promises.get(cacheKey)
    if (existing) {
        // A failure is kept briefly (dropping it at once would refetch on every retry render), then
        // dropped so a later render fetches again.
        if (existing.status !== "rejected" || Date.now() - existing.failedAt < FAILED_FETCH_KEEP_MS) {
            return existing
        }
        maps.promises.delete(cacheKey)
    }

    const w: any = typeof window !== "undefined" ? window : null
    if (w && w.cachedData && w.cachedData[cacheKey] !== undefined) {
        const value = w.cachedData[cacheKey]
        delete w.cachedData[cacheKey]
        const resolved: any = Promise.resolve(value)
        // React reads these to return synchronously during hydration.
        resolved.status = "fulfilled"
        resolved.value = value
        remember(maps.promises, cacheKey, resolved)
        remember(maps.data, cacheKey, value)
        return resolved
    }

    const promise: any = Promise.resolve()
        .then(fetcher)
        .then(
            (value) => {
                remember(maps.data, cacheKey, value)
                return value
            },
            (error) => {
                // Same fields React sets on a thenable it tracks, so use() throws at once.
                promise.status = "rejected"
                promise.reason = error
                promise.failedAt = Date.now()
                throw error
            }
        )
    remember(maps.promises, cacheKey, promise)
    return promise
}

/** Server: one cache per request. The handler creates it so it can read the results afterwards. */
export const createPPRRequestCache = createRequestCache

/** Internal server fast path: lazy cache whose maps are allocated only when usePPRRouteData runs. */
export const createLazyPPRRequestCache = createLazyRequestCache

export function PPRDataProvider({
    phase,
    cacheKey,
    cache,
    children,
}: {
    phase?: "prerender" | "resume"
    cacheKey?: string | (() => string)
    cache?: RequestCache
    children?: any
}) {
    if (typeof window === "undefined") {
        const value = { phase, cacheKey, cache: cache || createLazyRequestCache() }
        return <PPRDataContext.Provider value={value}>{children}</PPRDataContext.Provider>
    }
    const ownCache = useMemo(() => (cache ? null : createLazyRequestCache()), [cache])
    const value = useMemo(
        () => ({ phase, cacheKey, cache: cache || (ownCache as RequestCache) }),
        [phase, cacheKey, cache, ownCache]
    )
    return <PPRDataContext.Provider value={value}>{children}</PPRDataContext.Provider>
}

export function usePPRRouteData<T = any>(fetcher: () => T | Promise<T>): T {
    const ctx = useContext(PPRDataContext)
    const renderPhase = useContext(PPRRenderContext)?.phase ?? ctx?.phase
    const isServer = typeof window === "undefined"
    const rawKey = ctx?.cacheKey
    const cacheKey =
        typeof rawKey === "function"
            ? rawKey()
            : (rawKey ?? (isServer ? "/" : getRouteDataKey(new URL(window.location.href))))
    const cache = isServer ? ctx?.cache : clientCache

    const promise = useMemo((): Promise<T> => {
        if (renderPhase === "prerender") return NEVER
        if (!cache) {
            // Server render without a provider: no shared cache, fetch for this render only.
            return Promise.resolve().then(fetcher)
        }
        return getSuspensePromise(cache, fetcher, cacheKey)
    }, [fetcher, cacheKey, cache, renderPhase])

    return use(promise)
}

/** Server: data this request's usePPRRouteData calls resolved, for window.cachedData. */
export function getRequestCachedData(requestCache: RequestCache | undefined, cacheKey: string) {
    return requestCache?.data?.get(cacheKey)
}

/** Client: drop cached route data (e.g. after a mutation). */
export function clearPPRCache() {
    clientCache.promises?.clear()
    clientCache.data?.clear()
}
