import type { WebFallbackOptions } from "../useBaseHook.js";
/** Options accepted when starting the native or web video stream. */
export interface VideoStreamStartOptions {
    /** Which camera to open: `"back"` or `"front"`. */
    facing?: string;
    /** Detection filter: `"qr"`, `"barcode"` or `"all"`. */
    format?: string;
    /** Zoom behaviour, e.g. `{ auto: true, initial: 1.0 }`. */
    zoom?: any;
    /** Target frame rate. */
    fps?: number;
    [key: string]: any;
}
/** Options accepted by {@link useVideoStream}. */
export interface VideoStreamOptions extends WebFallbackOptions {
    /** Called with each detected QR/barcode payload. */
    onQRDetected?: (value: any) => void;
}
export declare const useVideoStream: ({ onQRDetected, webFallback }?: VideoStreamOptions) => {
    isStreaming: boolean;
    streamState: {
        zoom: any;
        minZoom: any;
        maxZoom: any;
        torchOn: boolean;
        fpsMin: any;
        fpsMax: any;
    };
    loading: boolean;
    error: any;
    isNative: boolean;
    isWeb: boolean;
    webFallbackActive: boolean;
    webFallbackDisabled: boolean;
    setWebFallback: import("react").Dispatch<import("react").SetStateAction<boolean>>;
    mediaStream: any;
    viewfinderRef: import("react").RefObject<any>;
    start: (options?: VideoStreamStartOptions) => Promise<void>;
    stop: () => void;
    sendCommand: (type: any, value: any) => Promise<void>;
    flip: () => Promise<void>;
    clearError: () => void;
} | {
    isStreaming: boolean;
    streamState: {
        zoom: any;
        minZoom: any;
        maxZoom: any;
        torchOn: boolean;
        fpsMin: any;
        fpsMax: any;
    };
    loading: boolean;
    error: any;
    isNative: boolean;
    isWeb: boolean;
    webFallbackActive: boolean;
    webFallbackDisabled: boolean;
    setWebFallback: import("react").Dispatch<import("react").SetStateAction<boolean>>;
    mediaStream: any;
    viewfinderRef: import("react").RefObject<any>;
    start: (options?: VideoStreamStartOptions) => void;
    stop: () => void;
    sendCommand: (type: any, value: any) => void;
    flip: () => void;
    clearError: () => void;
};
