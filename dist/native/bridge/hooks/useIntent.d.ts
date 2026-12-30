import type { HookProgress, HookState } from "../useBaseHook.js";
/** What {@link useIntent} returns. Wraps one operation: opening a file externally. */
export interface UseIntentResult extends HookState {
    /** Progress of the in-flight intent, or null under SSR. */
    progress: HookProgress | null;
    /** Open a file with an external app. The canonical action. */
    openFile: (fileUrl: string, mimeType?: string | null) => void;
    /** Alias of `openFile`, named to match the shared hook contract. */
    execute: (fileUrl: string, mimeType?: string | null) => void;
    /** Open a URL in the device's default browser, outside the WebView. */
    openInBrowser: (url: string) => void;
    /** Drop the current result and error. */
    clear: () => void;
    /** Drop the current error, keeping any data. */
    clearError: () => void;
    /** The current phase of the intent, or null when idle. */
    processingState: string | null;
    /** True once the intent completed successfully, else null. */
    success: boolean | null;
    /**
     * True while the intent is in flight.
     *
     * @deprecated Use `loading` instead. `isLoading` is a deprecated alias kept
     * for backward compatibility and will be removed at 2.0.
     */
    isLoading: boolean;
    /**
     * Drop the current result and error.
     *
     * @deprecated Use `clear` instead. `reset` is a deprecated alias kept for
     * backward compatibility and will be removed at 2.0.
     */
    reset: () => void;
}
export declare const useIntent: () => UseIntentResult;
