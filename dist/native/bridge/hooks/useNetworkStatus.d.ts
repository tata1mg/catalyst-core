import type { HookEnvironment, WebFallbackOptions, WebFallbackState } from "../useBaseHook.js";
/**
 * What {@link useNetworkStatus} returns: connectivity spread at the top level,
 * plus the runtime-context keys.
 *
 * Read-only, so it has no action functions.
 */
export interface UseNetworkStatusResult extends HookEnvironment, WebFallbackState {
    /** True when the device reports a usable connection. */
    online: boolean;
    /** Connection type reported by native, or null when unknown. */
    type: string | null;
    /**
     * The failure message, or null.
     *
     * Note this is a plain string rather than a standard error object. That is
     * a known inconsistency with the rest of the hook contract, and it stays a
     * string until 2.0.
     */
    error: string | null;
}
export declare const useNetworkStatus: ({ webFallback }?: WebFallbackOptions) => UseNetworkStatusResult;
