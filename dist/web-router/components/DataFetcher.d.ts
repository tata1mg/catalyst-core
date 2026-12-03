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
 * usePPRRouteData(fetcher): read route data inside a PPR hole with React's use().
 *
 * Server: the promise and its result are stored per request (in the PPRDataProvider value
 * the handler creates for each render), never in module state, so concurrent requests to
 * the same route cannot read each other's data. While the shell is prerendered the hook
 * suspends without calling the fetcher, so no request data reaches the cached shell.
 *
 * Client: results the server sent in window.cachedData seed a module cache keyed by
 * pathname, so hydration reads the same data the server rendered without refetching.
 */
export declare const PPRDataContext: React.Context<PPRDataContextValue>;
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
