export declare const useGoogleSignIn: (defaultOptions?: {}) => {
    data: any;
    loading: boolean;
    progress: import("../useBaseHook.js").HookProgress;
    error: any;
    isWeb: boolean;
    isNative: boolean;
    signIn: (options?: {}) => void;
    execute: (options?: {}) => void;
    clear: () => void;
    clearError: () => void;
};
