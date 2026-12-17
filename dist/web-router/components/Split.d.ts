import type { SetMetaData } from "../utils/metaDataUtils.jsx";
/**
 * A dynamic import of a module whose default export is the component to split.
 * Matches the argument React's `lazy` accepts.
 */
export type SplitImportFn = () => Promise<any>;
/**
 * Options accepted by {@link split}.
 */
export interface SplitOptions {
    /** Render the component on the server. Defaults to true. Forced on for known crawlers. */
    ssr?: boolean;
    /** Element shown while the chunk loads. Defaults to null. */
    fallback?: any;
    /** IntersectionObserver options for in-view loading (documented; consumed positionally). */
    rootOptions?: any;
    /** Callback fired when the component becomes visible (documented; consumed via props). */
    onVisible?: any;
}
/**
 * The component returned by {@link split}. It renders the lazily imported
 * component and additionally carries the route statics copied off the loaded
 * module, plus `load()` for the fetcher contract RouterDataProvider relies on.
 */
export interface SplitComponent {
    (props: any): any;
    /** Resolves the underlying module, reusing the in-flight or cached import. */
    load: () => Promise<any>;
    /** Resolved path recorded for SSR asset tracking. */
    __cacheKey?: string;
    clientFetcher?: any;
    serverFetcher?: any;
    setMetaData?: SetMetaData;
    /** Dev HMR: bumped each time a hot update changes this page's clientFetcher. */
    __fetcherVersion?: number;
    /** Server rendering mode for the route; mirror it onto the wrapper (the server reads it synchronously). */
    renderMode?: "ppr" | "static";
    /** Static skeleton prerendered into the PPR shell in place of the route. */
    pprFallback?: any;
    /** PPR: preload the route's priority image from the shell's head. Only for an image that is the same for every visitor. */
    pprLearnPreloads?: boolean;
}
/**
 * Returns a promise that resolves once every SSR-rendered split component
 * has been prefetched and stored in moduleCache.  Call this before
 * hydrateRoot so the first render has all modules available synchronously
 * and no Suspense fallback is shown.
 *
 * @example
 * hydrationReady().then(() => {
 *   hydrateRoot(document.getElementById("root"), <App />)
 * })
 */
export declare const hydrationReady: () => Promise<any[]>;
/**
 * Props for the internal Split wrapper. `split()` is the public entry point;
 * this component is an implementation detail of it.
 */
interface SplitProps {
    /** Whether to render the component on the server */
    ssr?: boolean;
    /** Fallback component for loading state */
    fallback?: any;
    /** Resolved path for better asset tracking */
    cacheKey?: string;
    rootOptions?: any;
    onVisible?: () => void;
    skipVisibility?: boolean;
    children?: any;
}
/**
 * Split component that wraps React's lazy and Suspense for SSR compatibility
 */
declare const Split: ({ ssr, fallback, cacheKey, rootOptions, onVisible, skipVisibility, children, }: SplitProps) => any;
/**
 * Like {@link split}, but forces SSR when the request is a known Google crawler (same UA rules as Head).
 * Use for widgets that are `ssr: false` for humans but must be fully rendered for bots.
 *
 * Prefetch follows `window.__SSR_RENDERED_COMPONENTS__` only (not the `ssr` option) so bot-forced SSR
 * still hydrates without a Suspense flash.
 */
export declare const split: (importFn: SplitImportFn, options?: SplitOptions, thirdArg?: any, fourthArg?: any) => SplitComponent;
export default Split;
