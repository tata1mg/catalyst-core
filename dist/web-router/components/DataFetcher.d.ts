import React from "react";
interface RequestCache {
    promises: Map<string, any>;
    data: Map<string, any>;
}
interface PPRDataContextValue {
    phase?: "prerender" | "resume";
    cacheKey?: string;
    cache?: RequestCache;
}
/**
 * usePPRRouteData(fetcher): read route data with use(). On the server results are cached per
 * request (never in module state) and the shell prerender suspends without fetching. On the
 * client window.cachedData seeds a cache keyed by path and query, so hydration doesn't refetch
 * and a navigation to another query fetches again.
 */
export declare const PPRDataContext: React.Context<PPRDataContextValue>;
/** Cache key for a URL's route data: the path and the sorted query (the server writes window.cachedData under it). */
export declare const getRouteDataKey: (url: {
    pathname: string;
    searchParams: URLSearchParams;
}) => string;
declare const createRequestCache: () => RequestCache;
/** Server: one cache per request. The handler creates it so it can read the results afterwards. */
export declare const createPPRRequestCache: typeof createRequestCache;
export declare function PPRDataProvider({ phase, cacheKey, cache, children, }: {
    phase?: "prerender" | "resume";
    cacheKey?: string;
    cache?: RequestCache;
    children?: any;
}): React.JSX.Element;
export declare function usePPRRouteData<T = any>(fetcher: () => T | Promise<T>): T;
/** Server: data this request's usePPRRouteData calls resolved, for window.cachedData. */
export declare function getRequestCachedData(requestCache: RequestCache | undefined, cacheKey: string): any;
/** Client: drop cached route data (e.g. after a mutation). */
export declare function clearPPRCache(): void;
export {};
