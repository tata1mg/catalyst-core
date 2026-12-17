import React from "react";
/**
 * PPR render context, set by the server on PPR routes only (null on the classic path and client):
 *   - "prerender": building the shared shell; holes (PPRRouteBoundary / PPRDynamic) are postponed.
 *   - "resume": a real request; holes render with its data.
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
 * Per-request content (CSRF tokens, user scripts) kept out of the shared shell and rendered on
 * resume; elsewhere it renders inline. Use it outside the hydrated root (e.g. the Document) or
 * render a Suspense boundary at the same position on the client.
 */
export declare function PPRDynamic({ fallback, children }: {
    fallback?: any;
    children?: any;
}): any;
/** Server: the hole holding the whole app; the shell shows `fallback` (Component.pprFallback). */
export declare function PPRRouteBoundary({ fallback, children, }: {
    fallback?: any;
    children: (routeData: any) => any;
}): React.JSX.Element;
export declare function PPRHydrationBoundary({ children }: {
    children?: any;
}): any;
/** Client: on a PPR response, logs once if the root never rendered <PPRHydrationBoundary>. */
export declare function warnIfPPRHydrationBoundaryMissing(delayMs?: number): void;
