import type { WebFallbackOptions } from "../useBaseHook.js";
export declare const useDataProtection: ({ webFallback }?: WebFallbackOptions) => {
    data: any;
    loading: boolean;
    progress: import("../useBaseHook.js").HookProgress;
    error: any;
    isWeb: boolean;
    isNative: boolean;
    webFallbackActive: boolean;
    webFallbackDisabled: boolean;
    setWebFallback: import("react").Dispatch<import("react").SetStateAction<boolean>>;
    clear: () => void;
    clearError: () => void;
    screenSecure: boolean;
    setScreenSecure: (enable: any) => void;
    clearWebData: () => void;
};
