import React, {
    cloneElement,
    createContext,
    useContext,
    use,
    Suspense,
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react"

/**
 * PPR render context, set by the server on PPR routes only (null on the classic path and client):
 *   - "prerender": building the shared shell; holes (PPRRouteBoundary / PPRDynamic) are postponed.
 *   - "resume": a real request; holes render with its data.
 */
export interface PPRRenderContextValue {
    phase: "prerender" | "resume"
    routeData?: Promise<any>
}

export const PPRRenderContext = createContext<PPRRenderContextValue | null>(null)

export function PPRRenderProvider({
    value,
    children,
}: {
    value: PPRRenderContextValue | null
    children?: any
}) {
    return <PPRRenderContext.Provider value={value}>{children}</PPRRenderContext.Provider>
}

// Never settles: use() suspends and the prerender's abort turns the boundary into a hole.
const NEVER: any = { then() {} }

/** "prerender" | "resume" | null (classic path or client) */
export const usePPRPhase = () => useContext(PPRRenderContext)?.phase ?? null

/** True only while the server builds the shared PPR shell. */
export const useIsPPRShell = () => usePPRPhase() === "prerender"

function DynamicGate({ children }: { children?: any }) {
    const ctx = useContext(PPRRenderContext)
    if (ctx?.phase === "prerender") use(NEVER)
    return children
}

/**
 * Per-request content (CSRF tokens, user scripts) kept out of the shared shell and rendered on
 * resume; elsewhere it renders inline. Use it outside the hydrated root (e.g. the Document) or
 * render a Suspense boundary at the same position on the client.
 */
export function PPRDynamic({ fallback = null, children }: { fallback?: any; children?: any }) {
    const ctx = useContext(PPRRenderContext)
    if (!ctx) return children
    return (
        <Suspense fallback={fallback}>
            <DynamicGate>{children}</DynamicGate>
        </Suspense>
    )
}

function RouteGate({ children }: { children: (routeData: any) => any }) {
    const ctx = useContext(PPRRenderContext)
    const routeData = use((ctx?.phase === "prerender" ? NEVER : ctx?.routeData) as Promise<any>)
    return children(routeData)
}

/** Server: the hole holding the whole app; the shell shows `fallback` (Component.pprFallback). */
export function PPRRouteBoundary({
    fallback = null,
    children,
}: {
    fallback?: any
    children: (routeData: any) => any
}) {
    return (
        <Suspense fallback={fallback}>
            <RouteGate>{children}</RouteGate>
        </Suspense>
    )
}

/** Client: wrap the hydrated root. On a PPR response it adds the Suspense boundary the server had. */
let hydrationBoundaryRendered = false

export function PPRHydrationBoundary({ children }: { children?: any }) {
    hydrationBoundaryRendered = true
    if (typeof window !== "undefined" && (window as any).__CATALYST_PPR__ === true) {
        return <PPRHydrationSuspense>{children}</PPRHydrationSuspense>
    }
    return children
}

/*
 * React hydrates a Suspense boundary found during hydration in a later pass at idle priority, split into
 * short tasks. On a PPR page that boundary holds the whole app, so scripts that start on window load
 * (analytics, tag managers) run between those tasks and the page's effects fire later than on a classic
 * page. An update that reaches a boundary not yet hydrated makes React hydrate it first, at the update's
 * priority. Re-rendering the boundary from an effect therefore hydrates the app soon after the root commits,
 * at normal priority. From a layout effect React would hydrate it in the root's own task and run the app's
 * effects, and the updates they cause, in that task too: one long task instead of several.
 *
 * The boundary changes for one render only. If the app suspends in that pass, for example because its layout
 * calls use(), React renders the update again, and a boundary that is still changed would lose its server HTML
 * to the fallback. With its first element back, it keeps the HTML and hydrates once the app is ready.
 */
function PPRHydrationSuspense({ children }: { children?: any }) {
    const [hydrateNow, setHydrateNow] = useState(false)
    const changed = useRef(false)
    useEffect(() => {
        setHydrateNow(true)
    }, [])
    const boundary = useMemo(() => <Suspense fallback={null}>{children}</Suspense>, [children])
    if (!hydrateNow || changed.current) return boundary
    changed.current = true
    return cloneElement(boundary)
}

/** Client: on a PPR response, logs once if the root never rendered <PPRHydrationBoundary>. */
export function warnIfPPRHydrationBoundaryMissing(delayMs = 3000) {
    if (typeof window === "undefined" || (window as any).__CATALYST_PPR__ !== true) return
    setTimeout(() => {
        if (hydrationBoundaryRendered) return
        console.error(
            "[PPR] This page was served with partial prerendering, but the hydrated root is not wrapped in <PPRHydrationBoundary> (from catalyst-core). Wrap the element passed to hydrateRoot in client/index.js, or hydration will fail and the page re-renders on the client."
        )
    }, delayMs)
}
