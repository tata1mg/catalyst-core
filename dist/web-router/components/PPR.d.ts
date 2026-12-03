import React from "react";
/**
 * Partial prerendering (PPR) render context.
 *
 * Set by the server handler only on a PPR route:
 *   - phase "prerender": building the cached shell. Anything inside a PPR hole
 *     (PPRRouteBoundary / PPRDynamic) suspends forever and is postponed, so no
 *     request data can end up in the shell that is replayed to other users.
 *   - phase "resume": a real request. Holes render with this request's data.
 * On the classic streaming path and on the client the context is null.
 */
export interface PPRRenderContextValue {
    phase: "prerender" | "resume";
    routeData?: Promise<any>;
}
export declare const PPRRenderContext: React.Context<PPRRenderContextValue>;
export declare function PPRRenderProvider({ value, children, }: {
    value: PPRRenderContextValue | null;
    children?: any;
}): React.JSX.Element;
/** "prerender" | "resume" | null (classic path or client) */
export declare const usePPRPhase: () => "prerender" | "resume";
/** True only while the server builds the shared PPR shell. */
export declare const useIsPPRShell: () => boolean;
/**
 * Marks per-request content (CSRF tokens, user cookies, personalised scripts) so it is
 * never written into the shared shell. On a PPR request it is rendered per request
 * when the shell resumes; anywhere else it renders inline with no extra markup.
 * Use it outside the hydrated root (e.g. in the custom Document), or make sure the
 * client renders a Suspense boundary at the same position.
 */
export declare function PPRDynamic({ fallback, children }: {
    fallback?: any;
    children?: any;
}): any;
/**
 * Server-only: the hole that holds the whole app on a PPR route. The fallback is the
 * route's static skeleton (Component.pprFallback) and is what the shell shows; the app
 * renders when this request's App.serverSideFunction + serverFetcher data is ready.
 */
export declare function PPRRouteBoundary({ fallback, children, }: {
    fallback?: any;
    children: (routeData: any) => any;
}): React.JSX.Element;
export declare function PPRHydrationBoundary({ children }: {
    children?: any;
}): any;
/**
 * Client: on a PPR response, logs one error if the hydrated root never rendered
 * <PPRHydrationBoundary>. Without it the client tree has no Suspense boundary where the
 * server put one, so hydration fails and React re-renders the whole page on the client.
 * Called by clientRouter(); the check runs after hydrateRoot has had time to render the root.
 */
export declare function warnIfPPRHydrationBoundaryMissing(delayMs?: number): void;
