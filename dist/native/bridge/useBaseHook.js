"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.useEnvironmentInfo = exports.useBaseHook = exports.PROGRESS_STATES = void 0;
var _react = require("react");
var _NativeBridge = _interopRequireDefault(require("./utils/NativeBridge.js"));
var _WebBridge = _interopRequireDefault(require("./WebBridge.js"));
var _errors = require("./errors");
function _interopRequireDefault(e) { return e && e.__esModule ? e : { default: e }; }
/**
 * Progress of a long-running native operation, as reported through the
 * `progress` key that every operation-carrying hook returns.
 */

/**
 * The runtime-context keys every native hook returns, whatever else it adds.
 *
 * `isNative` and `isWeb` are always complementary booleans, resolved live at
 * render time rather than cached from SSR.
 */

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

/** Options accepted by hooks that can fall back to a web implementation. */

/** The web-fallback control keys returned by hooks that declare a fallback. */

/** Configuration passed by a hook to {@link useBaseHook}. */

// Every native hook goes through this module, so loading any of them in a
// browser attaches the bridge. The app does not have to call WebBridge.init().
// Does nothing during a server render.
_WebBridge.default.ensureAttached();

/**
 * Base hook utility that provides standardized interface for all Catalyst hooks
 * Handles environment detection, error standardization, and common state management
 *
 * @param hookName - Name of the hook for debugging purposes
 * @returns Base hook interface with common functionality
 */
const useBaseHook = (hookName, {
  hasWebFallback = false,
  webFallback
} = {}) => {
  // Covers a bridge removed after this module loaded. A no-op otherwise.
  _WebBridge.default.ensureAttached();

  // Environment detection — live check at call time, never stale from SSR
  const isNative = (0, _react.useCallback)(() => {
    if (typeof window === "undefined") return false;
    return !!(window.WebBridge && _NativeBridge.default.isAvailable());
  }, []);
  const isWeb = (0, _react.useCallback)(() => {
    return !isNative();
  }, [isNative]);

  // Web fallback state — only meaningful when isWeb() and hook declared hasWebFallback:true
  // State tracks imperative setWebFallback() calls. The prop is the synchronous source of truth
  // when provided — prop wins so there is no async gap between prop change and disabled state.
  const [webFallbackState, setWebFallback] = (0, _react.useState)(true);

  // When prop is explicitly provided, use it directly (synchronous). When undefined, fall back to state.
  const webFallbackResolved = webFallback !== undefined ? !!webFallback : webFallbackState;
  const webFallbackActive = isWeb() && hasWebFallback && webFallbackResolved;
  const webFallbackDisabled = isWeb() && hasWebFallback && !webFallbackResolved;

  // Common state management
  const [data, setData] = (0, _react.useState)(null);
  const [loading, setLoading] = (0, _react.useState)(false);
  const [error, setError] = (0, _react.useState)(null);
  const [progress, setProgress] = (0, _react.useState)({
    state: "idle",
    // 'idle' | 'opening' | 'processing' | 'routing' | 'complete' | 'error'
    percentage: null,
    // 0-100 or null
    message: null,
    // Human readable message or null
    phase: null,
    // Operation specific phase or null
    transport: null,
    // Transport method being used
    bytesLoaded: null,
    // Bytes processed
    bytesTotal: null // Total bytes
  });

  // Progress management utilities
  const updateProgress = (0, _react.useCallback)(updates => {
    setProgress(prev => ({
      ...prev,
      ...updates
    }));
  }, []);
  const resetProgress = (0, _react.useCallback)(() => {
    setProgress({
      state: "idle",
      percentage: null,
      message: null,
      phase: null,
      transport: null,
      bytesLoaded: null,
      bytesTotal: null
    });
  }, []);
  const startProgress = (0, _react.useCallback)((phase = null, message = null) => {
    updateProgress({
      state: "active",
      phase,
      message,
      percentage: null
    });
  }, [updateProgress]);
  const completeProgress = (0, _react.useCallback)(() => {
    updateProgress({
      state: "complete",
      percentage: 100
    });
  }, [updateProgress]);
  const errorProgress = (0, _react.useCallback)(() => {
    updateProgress({
      state: "error"
    });
  }, [updateProgress]);

  // Error handling utilities
  const handleNativeError = (0, _react.useCallback)(nativeError => {
    const standardError = (0, _errors.translateError)(nativeError);
    setError(standardError);
    setLoading(false);
    errorProgress();

    // Development logging
    if ((0, _errors.isDevelopment)()) {
      console.group(`🚨 ${hookName} Error`);
      console.log("Standard Error:", standardError);
      console.log("Native Error:", nativeError);
      console.groupEnd();
    }
    return standardError;
  }, [hookName, errorProgress]);
  const clearError = (0, _react.useCallback)(() => {
    setError(null);
    if (progress.state === "error") {
      resetProgress();
    }
  }, [progress.state, resetProgress]);

  // Data management utilities
  const setDataAndComplete = (0, _react.useCallback)(newData => {
    setData(newData);
    setLoading(false);
    completeProgress();
    setError(null);
    if ((0, _errors.isDevelopment)()) {
      console.log("✅ Native hook success:", hookName, newData);
    }
  }, [hookName, completeProgress]);
  const clear = (0, _react.useCallback)(() => {
    setData(null);
    setError(null);
    resetProgress();
    if ((0, _errors.isDevelopment)()) {
      console.log(`🗑️ ${hookName} Cleared`);
    }
  }, [hookName, resetProgress]);

  // Fire-and-forget native call — no-ops silently on web, routes errors through handleNativeError on native
  const callNative = (0, _react.useCallback)(fn => {
    if (!isNative()) {
      if ((0, _errors.isDevelopment)()) {
        console.warn(`${hookName} callNative skipped — not in native environment`);
      }
      return;
    }
    try {
      fn();
    } catch (err) {
      if ((0, _errors.isDevelopment)()) {
        console.warn("Native hook call failed silently:", hookName, err);
      }
    }
  }, [hookName, isNative]);

  // Operation wrapper that handles common patterns
  const executeOperation = (0, _react.useCallback)((operationCallback, operationName = "operation") => {
    try {
      if (isWeb()) {
        console.warn(`${hookName} requires web fallback implementation (isWeb: true)`);
        return;
      }
      if (!isNative()) {
        console.error(`${hookName} executeOperation: Native bridge not available`);
        return;
      }
      setLoading(true);
      setError(null);
      startProgress("starting", `Starting ${operationName}...`);
      if ((0, _errors.isDevelopment)()) {
        console.log(`🚀 ${hookName} ${operationName} started`);
      }

      // Execute the actual operation
      operationCallback();
    } catch (err) {
      handleNativeError(err);
      console.error("❌ Native hook operation failed:", hookName, operationName, err);
    }
  }, [hookName, isWeb, isNative, startProgress, handleNativeError]);

  // Environment flags (computed values, not functions)
  const environmentFlags = {
    isWeb: isWeb(),
    isNative: isNative()
  };

  // Return standardized interface
  return {
    // Data state
    data,
    // Loading states
    loading,
    progress,
    // Error handling
    error,
    // Environment detection
    ...environmentFlags,
    // Web fallback control
    webFallbackActive,
    webFallbackDisabled,
    setWebFallback,
    // Actions
    clear,
    clearError,
    // Internal utilities for specific hooks
    setData,
    setLoading,
    setError,
    setProgress,
    updateProgress,
    resetProgress,
    startProgress,
    completeProgress,
    errorProgress,
    setDataAndComplete,
    handleNativeError,
    callNative,
    executeOperation
  };
};

/**
 * Hook for development debugging and testing
 * @param hookName
 * @returns Environment information and utilities
 */
exports.useBaseHook = useBaseHook;
const useEnvironmentInfo = hookName => {
  const isNativeAvailable = () => {
    if (typeof window === "undefined") return false;
    return !!(window.WebBridge && _NativeBridge.default.isAvailable());
  };
  const getEnvironmentDetails = () => {
    const details = {
      hasWindow: typeof window !== "undefined",
      hasWebBridge: typeof window !== "undefined" && !!window.WebBridge,
      nativeBridgeAvailable: false,
      userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "SSR",
      timestamp: new Date().toISOString()
    };
    if (details.hasWebBridge) {
      details.nativeBridgeAvailable = _NativeBridge.default.isAvailable();
    }
    return details;
  };
  if ((0, _errors.isDevelopment)()) {
    console.log("🔍 Native hook environment:", hookName, getEnvironmentDetails());
  }
  return {
    isNative: isNativeAvailable(),
    isWeb: !isNativeAvailable(),
    environmentDetails: getEnvironmentDetails()
  };
};

/**
 * Progress state constants for consistency across hooks
 */
exports.useEnvironmentInfo = useEnvironmentInfo;
const PROGRESS_STATES = exports.PROGRESS_STATES = {
  // Common states
  IDLE: "idle",
  STARTING: "starting",
  COMPLETE: "complete",
  ERROR: "error",
  // File Picker states
  OPENING: "opening",
  PROCESSING: "processing",
  ROUTING: "routing",
  // Camera states
  REQUESTING: "requesting",
  CAPTURING: "capturing",
  // Intent states
  DOWNLOADING: "downloading",
  OPENING_FILE: "opening_file",
  // Server states
  CONNECTING: "connecting",
  UPLOADING: "uploading",
  SERVING: "serving"
};