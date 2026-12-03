import type { StandardError } from "./errors";
/**
 * Progress of a long-running native operation, as reported through the
 * `progress` key that every operation-carrying hook returns.
 */
export interface HookProgress {
    /** Coarse lifecycle state — see {@link PROGRESS_STATES}. */
    state: string;
    /** Completion from 0-100, or null when the operation cannot report it. */
    percentage: number | null;
    /** Human-readable status message, or null. */
    message: string | null;
    /** Operation-specific phase, or null. */
    phase: string | null;
    /** Transport the native side chose for the payload, or null. */
    transport: string | null;
    /** Bytes transferred so far, or null. */
    bytesLoaded: number | null;
    /** Total bytes expected, or null. */
    bytesTotal: number | null;
}
/**
 * The runtime-context keys every native hook returns, whatever else it adds.
 *
 * `isNative` and `isWeb` are always complementary booleans, resolved live at
 * render time rather than cached from SSR.
 */
export interface HookEnvironment {
    /** True when running inside a native WebView with the bridge available. */
    isNative: boolean;
    /** True when running on the plain web. Always `!isNative`. */
    isWeb: boolean;
}
/**
 * The state contract shared by every native hook: the data/loading/error triple
 * plus the runtime-context keys.
 *
 * Two hooks are exempt from the `error` half — `useNativeTransition` and
 * `useSafeArea` return no `error` key at all — and two carry it with the wrong
 * type: `error` on `useDeviceInfo` and `useNetworkStatus` is a plain string
 * rather than a {@link StandardError}, and stays a string until 2.0.
 *
 * @typeParam TData - what the hook's `data` key holds.
 */
export interface HookState<TData = any> extends HookEnvironment {
    /** The hook's payload, or null before it has one. */
    data: TData | null;
    /** True while a native operation is in flight. */
    loading: boolean;
    /** The last error, or null. */
    error: StandardError | null;
}
/** Options accepted by hooks that can fall back to a web implementation. */
export interface WebFallbackOptions {
    /**
     * Opt out of the hook's web fallback by passing `false`. When omitted, the
     * fallback is controlled imperatively through `setWebFallback` instead.
     */
    webFallback?: boolean;
}
/** The web-fallback control keys returned by hooks that declare a fallback. */
export interface WebFallbackState {
    /** True when the hook is serving its web fallback implementation. */
    webFallbackActive: boolean;
    /** True when on web and the fallback has been turned off. */
    webFallbackDisabled: boolean;
    /** Imperatively enable or disable the web fallback. */
    setWebFallback: (enabled: boolean) => void;
}
/** Configuration passed by a hook to {@link useBaseHook}. */
interface UseBaseHookOptions extends WebFallbackOptions {
    /** Whether this hook implements a web fallback at all. */
    hasWebFallback?: boolean;
}
/**
 * Base hook utility that provides standardized interface for all Catalyst hooks
 * Handles environment detection, error standardization, and common state management
 *
 * @param hookName - Name of the hook for debugging purposes
 * @returns Base hook interface with common functionality
 */
export declare const useBaseHook: (hookName: string, { hasWebFallback, webFallback }?: UseBaseHookOptions) => {
    isWeb: boolean;
    isNative: boolean;
    data: any;
    loading: boolean;
    progress: HookProgress;
    error: any;
    webFallbackActive: boolean;
    webFallbackDisabled: boolean;
    setWebFallback: import("react").Dispatch<import("react").SetStateAction<boolean>>;
    clear: () => void;
    clearError: () => void;
    setData: import("react").Dispatch<any>;
    setLoading: import("react").Dispatch<import("react").SetStateAction<boolean>>;
    setError: import("react").Dispatch<any>;
    setProgress: import("react").Dispatch<import("react").SetStateAction<HookProgress>>;
    updateProgress: (updates: Partial<HookProgress>) => void;
    resetProgress: () => void;
    startProgress: (phase?: string | null, message?: string | null) => void;
    completeProgress: () => void;
    errorProgress: () => void;
    setDataAndComplete: (newData: any) => void;
    handleNativeError: (nativeError: any) => StandardError;
    callNative: (fn: () => void) => void;
    executeOperation: (operationCallback: () => void, operationName?: string) => void;
};
/**
 * Hook for development debugging and testing
 * @param hookName
 * @returns Environment information and utilities
 */
export declare const useEnvironmentInfo: (hookName: string) => {
    isNative: boolean;
    isWeb: boolean;
    environmentDetails: any;
};
/**
 * Progress state constants for consistency across hooks
 */
export declare const PROGRESS_STATES: {
    IDLE: string;
    STARTING: string;
    COMPLETE: string;
    ERROR: string;
    OPENING: string;
    PROCESSING: string;
    ROUTING: string;
    REQUESTING: string;
    CAPTURING: string;
    DOWNLOADING: string;
    OPENING_FILE: string;
    CONNECTING: string;
    UPLOADING: string;
    SERVING: string;
};
export {};
