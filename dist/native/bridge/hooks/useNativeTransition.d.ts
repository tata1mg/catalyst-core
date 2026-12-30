import type { HookEnvironment } from "../useBaseHook.js";
/** Transition options, accepted as hook defaults and per-navigate overrides. */
export interface NativeTransitionOptions {
    /** Animation style. Defaults to `"slide"`. */
    type?: "slide" | "fade";
    /** Slide direction. Slide only. Defaults to `"left"`. */
    direction?: "left" | "right" | "up" | "down";
    /** Animation length in ms. Defaults to 300. */
    duration?: number;
    /** Safety timer in ms. Defaults to `max(duration * 3, 800)`. */
    timeout?: number;
    /** Replace the current history entry instead of pushing. */
    replace?: boolean;
    /** Router state to carry through the navigation. */
    state?: any;
}
/**
 * What {@link useNativeTransition} returns.
 *
 * A multi-action hook: its named functions are the API, so it has no `execute`.
 * It also returns no `error` key — a failed transition self-heals into a plain
 * navigation, so there is nothing for a caller to handle.
 */
export interface UseNativeTransitionResult extends HookEnvironment {
    /** Navigate with a native transition. */
    navigate: (to: any, options?: NativeTransitionOptions) => void;
    /** Cancel an in-flight transition. Best-effort. */
    cancelTransition: () => void;
    /** True while a transition is running. */
    loading: boolean;
    /**
     * True while a transition is running.
     *
     * @deprecated Use `loading` instead. `transitioning` is a deprecated alias
     * kept for backward compatibility and will be removed at 2.0.
     */
    transitioning: boolean;
}
/**
 * Wraps useNavigate with native slide/fade transitions using a snapshot overlay pattern.
 *
 * Native path:
 *   navigate(to, opts) → startTransition → native snapshots screen → router.navigate(to) →
 *   commitTransition → native animates overlay out revealing new page.
 *
 * Safety net: native-side timer (configurable via opts.timeout, default max(duration*3, 800ms))
 *   force-fades the overlay if commitTransition is never called.
 *
 * Web fallback: CSS overlay on document.body, driven by the same state machine.
 *
 * @param defaults - Default transition options applied to every navigate call
 */
export declare const useNativeTransition: (defaults?: NativeTransitionOptions) => UseNativeTransitionResult;
