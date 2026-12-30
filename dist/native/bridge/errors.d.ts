import type { CatalystError } from "../../errors/index.js";
export declare const ERROR_CODES: {
    PERMISSION_DENIED: any;
    PERMISSION_REQUIRED: any;
    NETWORK_UNAVAILABLE: any;
    DOWNLOAD_FAILED: any;
    FILE_NOT_FOUND: any;
    FILE_TOO_LARGE: any;
    STORAGE_FULL: any;
    FILE_CORRUPTED: any;
    OPERATION_CANCELLED: any;
    NO_FILE_SELECTED: any;
    INVALID_FILE_TYPE: any;
    INVALID_PARAMETERS: any;
    BRIDGE_UNAVAILABLE: any;
    FEATURE_UNSUPPORTED: any;
    INTERNAL_ERROR: any;
    CAMERA_UNAVAILABLE: any;
    CAMERA_IN_USE: any;
};
/** One of the {@link ERROR_CODES} values — a shared `RUNTIME-NATIVE-xxx` code. */
export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];
/**
 * Broad grouping an error code belongs to.
 *
 * Categories are owned by the shared registry (`../../errors/registry.js`) and
 * are the code's prefix — every code this module aliases is `"RUNTIME-NATIVE"`.
 * `"UNKNOWN"` is what the registry substitutes for a code it does not own.
 */
export type ErrorCategory = string;
/**
 * The error object every hook reports through its `error` key.
 *
 * Now an alias of the shared {@link CatalystError} (a real `Error` subclass)
 * rather than a plain object literal: the shared error system owns the shape.
 * Compared with the pre-merge local shape, `message`/`details`/`code` survive,
 * `category` is a registry category string, `action` is now `suggestedAction`,
 * `nativeError` is now the standard `cause`, and `recoverable`/`timestamp` are
 * gone — the registry does not track recoverability, and verbose/debug
 * formatting stamps its own timestamp at print time.
 *
 * Two hooks predate this contract and still report a plain string: `error` on
 * `useDeviceInfo` and `useNetworkStatus` stays a string until 2.0.
 */
export type StandardError = CatalystError;
/**
 * Create a standardized error object (CatalystError instance) for a
 * RUNTIME-NATIVE-xxx code, with the native error attached as `cause`.
 *
 * @param code - Error code from ERROR_CODES
 * @param userMessage - Custom user-friendly message (optional)
 * @param nativeError - Original native error for debugging
 * @param customDetails - Custom details (optional)
 * @returns Standardized error object
 */
export declare const createStandardError: (code: ErrorCode, userMessage?: string | null, nativeError?: any, customDetails?: string | null) => StandardError;
/**
 * Translate native error to standardized error
 * @param nativeError - Native error from Android/iOS
 * @returns Standardized error object
 */
export declare const translateError: (nativeError: any) => StandardError;
/**
 * Check if development mode is enabled
 * @returns True if in development mode
 */
export declare const isDevelopment: () => boolean;
