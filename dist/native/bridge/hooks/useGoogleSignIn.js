"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.useGoogleSignIn = void 0;
var _react = require("react");
var _NativeBridge = _interopRequireDefault(require("../utils/NativeBridge.js"));
var _NativeInterfaces = require("../constants/NativeInterfaces.js");
var _useBaseHook = require("../useBaseHook.js");
var _errors = require("../errors.js");
function _interopRequireDefault(e) { return e && e.__esModule ? e : { default: e }; }
/* eslint-disable react-compiler/react-compiler, react-hooks/exhaustive-deps */

const useGoogleSignIn = (defaultOptions = {}) => {
  const base = (0, _useBaseHook.useBaseHook)("useGoogleSignIn");
  if (typeof window === "undefined") {
    return {
      data: null,
      loading: false,
      error: null,
      progress: null,
      isWeb: true,
      isNative: false,
      signIn: () => {},
      execute: () => {},
      clear: () => {},
      clearError: () => {}
    };
  }
  if (!window.WebBridge) {
    throw new Error("WebBridge is not initialized. Call WebBridge.init() first.");
  }
  (0, _react.useEffect)(() => {
    const handleSuccess = payload => {
      try {
        const parsed = typeof payload === "string" ? JSON.parse(payload) : payload;
        base.setDataAndComplete(parsed);
      } catch (err) {
        base.handleNativeError(err);
      }
    };
    const handleError = nativeError => {
      base.handleNativeError(nativeError);
    };
    const handleCancelled = () => {
      const error = (0, _errors.createStandardError)(_errors.ERROR_CODES.OPERATION_CANCELLED, "Google sign-in cancelled", null, "User dismissed Google sign-in");
      base.handleNativeError(error);
    };
    window.WebBridge.register(_NativeInterfaces.NATIVE_CALLBACKS.ON_GOOGLE_SIGN_IN_SUCCESS, handleSuccess);
    window.WebBridge.register(_NativeInterfaces.NATIVE_CALLBACKS.ON_GOOGLE_SIGN_IN_ERROR, handleError);
    window.WebBridge.register(_NativeInterfaces.NATIVE_CALLBACKS.ON_GOOGLE_SIGN_IN_CANCELLED, handleCancelled);
    return () => {
      window.WebBridge.unregister(_NativeInterfaces.NATIVE_CALLBACKS.ON_GOOGLE_SIGN_IN_SUCCESS);
      window.WebBridge.unregister(_NativeInterfaces.NATIVE_CALLBACKS.ON_GOOGLE_SIGN_IN_ERROR);
      window.WebBridge.unregister(_NativeInterfaces.NATIVE_CALLBACKS.ON_GOOGLE_SIGN_IN_CANCELLED);
    };
  }, [base]);
  const signIn = (0, _react.useCallback)((options = {}) => {
    base.executeOperation(() => {
      const payload = {
        ...defaultOptions,
        ...options
      };
      _NativeBridge.default.auth.googleSignIn(payload);
    }, "google sign-in");
  }, [base, defaultOptions]);
  return {
    data: base.data,
    loading: base.loading,
    progress: base.progress,
    error: base.error,
    isWeb: base.isWeb,
    isNative: base.isNative,
    signIn,
    execute: signIn,
    clear: base.clear,
    clearError: base.clearError
  };
};
exports.useGoogleSignIn = useGoogleSignIn;