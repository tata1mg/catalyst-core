"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.useIntent = void 0;
var _react = require("react");
var _NativeBridge = _interopRequireDefault(require("../utils/NativeBridge.js"));
var _NativeInterfaces = require("../constants/NativeInterfaces.js");
var _useBaseHook = require("../useBaseHook.js");
function _interopRequireDefault(e) { return e && e.__esModule ? e : { default: e }; }
/* eslint-disable react-compiler/react-compiler, react-hooks/exhaustive-deps */

/** What {@link useIntent} returns. Wraps one operation: opening a file externally. */

const useIntent = () => {
  const base = (0, _useBaseHook.useBaseHook)("useIntent");
  if (typeof window === "undefined") {
    return {
      data: null,
      loading: false,
      progress: null,
      error: null,
      isWeb: true,
      isNative: false,
      execute: () => {},
      clear: () => {},
      clearError: () => {},
      isLoading: false,
      processingState: null,
      openFile: () => {},
      openInBrowser: () => {},
      success: null,
      reset: () => {}
    };
  }
  if (!window.WebBridge) {
    throw new Error("WebBridge is not initialized. Call WebBridge.init() first.");
  }
  (0, _react.useEffect)(() => {
    window.WebBridge.register(_NativeInterfaces.NATIVE_CALLBACKS.ON_INTENT_SUCCESS, data => {
      console.log("📄 Intent completed successfully:", data);
      base.setDataAndComplete({
        result: data,
        success: true
      });
    });
    window.WebBridge.register(_NativeInterfaces.NATIVE_CALLBACKS.ON_INTENT_ERROR, data => {
      console.error("📄 Intent error:", data);
      base.handleNativeError(data);
    });
    window.WebBridge.register(_NativeInterfaces.NATIVE_CALLBACKS.ON_INTENT_CANCELLED, data => {
      console.log("📄 Intent cancelled:", data);
      base.setLoading(false);
      base.resetProgress();
    });
    return () => {
      window.WebBridge.unregister(_NativeInterfaces.NATIVE_CALLBACKS.ON_INTENT_SUCCESS);
      window.WebBridge.unregister(_NativeInterfaces.NATIVE_CALLBACKS.ON_INTENT_ERROR);
      window.WebBridge.unregister(_NativeInterfaces.NATIVE_CALLBACKS.ON_INTENT_CANCELLED);
    };
  }, [base.setDataAndComplete, base.handleNativeError, base.setLoading, base.resetProgress]);
  const openFile = (fileUrl, mimeType = null) => {
    if (!fileUrl) {
      base.handleNativeError("File URL is required");
      return;
    }
    console.log("📄 File open with intent requested:", {
      fileUrl,
      mimeType
    });
    base.executeOperation(() => {
      base.updateProgress({
        state: "opening_file",
        phase: "processing",
        message: "Opening file with external app..."
      });
      _NativeBridge.default.file.openWithIntent(fileUrl, mimeType);
    }, "intent file open");
  };
  const openInBrowser = url => {
    if (!url) {
      base.handleNativeError("URL is required");
      return;
    }
    console.log("🌐 Open in browser requested:", url);
    base.executeOperation(() => {
      _NativeBridge.default.file.openInBrowser(url);
    }, "open in browser");
  };
  return {
    data: base.data,
    loading: base.loading,
    progress: base.progress,
    error: base.error,
    isWeb: base.isWeb,
    isNative: base.isNative,
    execute: openFile,
    clear: base.clear,
    clearError: base.clearError,
    isLoading: base.loading,
    processingState: base.progress?.phase || null,
    openFile,
    openInBrowser,
    success: base.data?.success || null,
    reset: base.clear
  };
};
exports.useIntent = useIntent;