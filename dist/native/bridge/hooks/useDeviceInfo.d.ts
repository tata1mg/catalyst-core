import type { HookEnvironment, WebFallbackOptions, WebFallbackState } from "../useBaseHook.js";
/** Device details reported by the native host, or derived from browser APIs on web. */
export interface DeviceInfo {
    model: string;
    manufacturer: string;
    platform: string;
    screenWidth: number;
    screenHeight: number;
    screenDensity: number;
    appInfo: any;
}
/** What {@link useDeviceInfo} returns. Read-only: no action functions. */
export interface UseDeviceInfoResult extends HookEnvironment, WebFallbackState {
    /** The device details, or null until they resolve. */
    data: DeviceInfo | null;
    /**
     * The device details.
     *
     * @deprecated Use `data` instead. `deviceInfo` is a deprecated alias kept
     * for backward compatibility and will be removed at 2.0.
     */
    deviceInfo: DeviceInfo | null;
    /** True while the device details are being fetched. */
    loading: boolean;
    /**
     * The failure message, or null.
     *
     * Note this is a plain string rather than a standard error object. That is
     * a known inconsistency with the rest of the hook contract, and it stays a
     * string until 2.0.
     */
    error: string | null;
}
export declare const useDeviceInfo: ({ webFallback }?: WebFallbackOptions) => UseDeviceInfoResult;
