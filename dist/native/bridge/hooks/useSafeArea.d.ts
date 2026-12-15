import type { SafeAreaInsets } from "../safeArea.js";
import type { HookEnvironment, WebFallbackOptions, WebFallbackState } from "../useBaseHook.js";
/**
 * What {@link useSafeArea} returns: the four insets spread at the top level,
 * plus the runtime-context keys.
 *
 * Read-only, so it has no action functions, and it returns no `error` key —
 * insets always resolve to numeric defaults, so there is nothing to report.
 */
export interface UseSafeAreaResult extends SafeAreaInsets, HookEnvironment, WebFallbackState {
}
export declare const useSafeArea: ({ webFallback }?: WebFallbackOptions) => UseSafeAreaResult;
