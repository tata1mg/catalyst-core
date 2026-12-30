"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.useDeviceInfo = void 0;
var _react = require("react");
var _NativeBridge = _interopRequireDefault(require("../utils/NativeBridge.js"));
function _interopRequireDefault(e) { return e && e.__esModule ? e : { default: e }; }
/* eslint-disable react-compiler/react-compiler, react-hooks/exhaustive-deps */

/** Device details reported by the native host, or derived from browser APIs on web. */

/** What {@link useDeviceInfo} returns. Read-only: no action functions. */

const useDeviceInfo = ({
  webFallback
} = {}) => {
  const [deviceInfo, setDeviceInfo] = (0, _react.useState)(null);
  const [loading, setLoading] = (0, _react.useState)(true);
  const [error, setError] = (0, _react.useState)(null);
  const isNative = _NativeBridge.default.isAvailable();
  const [webFallbackState, setWebFallback] = (0, _react.useState)(true);
  const webFallbackResolved = webFallback !== undefined ? webFallback !== false : webFallbackState;
  const webFallbackActive = !isNative && webFallbackResolved;
  const webFallbackDisabled = !isNative && !webFallbackResolved;
  (0, _react.useEffect)(() => {
    if (typeof window === "undefined") {
      setLoading(false);
      return;
    }
    if (!_NativeBridge.default.isAvailable()) {
      if (webFallbackDisabled) {
        setLoading(false);
        return;
      }
      // Web fallback: derive info from browser APIs
      const ua = navigator.userAgent || "";
      setDeviceInfo({
        model: ua,
        manufacturer: "browser",
        platform: "web",
        screenWidth: screen.width * (window.devicePixelRatio || 1),
        screenHeight: screen.height * (window.devicePixelRatio || 1),
        screenDensity: window.devicePixelRatio || 1,
        appInfo: null
      });
      setLoading(false);
      return;
    }
    if (!window.WebBridge) {
      setError("WebBridge not initialized");
      setLoading(false);
      return;
    }
    window.WebBridge.getDeviceInfo().then(info => {
      setDeviceInfo(info);
      setLoading(false);
    }).catch(err => {
      setError(err.message || "Failed to get device info");
      setLoading(false);
    });
  }, [webFallbackDisabled]);
  return {
    deviceInfo,
    data: deviceInfo,
    loading,
    error,
    isNative,
    isWeb: !isNative,
    webFallbackActive,
    webFallbackDisabled,
    setWebFallback
  };
};
exports.useDeviceInfo = useDeviceInfo;