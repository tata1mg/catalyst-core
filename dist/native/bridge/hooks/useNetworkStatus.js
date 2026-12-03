"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.useNetworkStatus = void 0;
var _react = require("react");
var _NativeBridge = _interopRequireDefault(require("../utils/NativeBridge.js"));
var _NativeInterfaces = require("../constants/NativeInterfaces.js");
var _utils = require("./utils.js");
function _interopRequireDefault(e) { return e && e.__esModule ? e : { default: e }; }
/* eslint-disable react-compiler/react-compiler, react-hooks/exhaustive-deps */

/**
 * What {@link useNetworkStatus} returns: connectivity spread at the top level,
 * plus the runtime-context keys.
 *
 * Read-only, so it has no action functions.
 */

const useNetworkStatus = ({
  webFallback
} = {}) => {
  // navigator.onLine is unreliable in some dev/Electron environments — default true if undefined
  const initialOnline = typeof navigator !== "undefined" && typeof navigator.onLine === "boolean" ? navigator.onLine : true;
  const [status, setStatus] = (0, _react.useState)({
    online: initialOnline,
    type: null
  });
  const [error, setError] = (0, _react.useState)(null);
  const isNative = _NativeBridge.default.isAvailable();
  const [webFallbackState, setWebFallback] = (0, _react.useState)(true);
  const webFallbackResolved = webFallback !== undefined ? webFallback !== false : webFallbackState;
  const webFallbackActive = !isNative && webFallbackResolved;
  const webFallbackDisabled = !isNative && !webFallbackResolved;
  (0, _react.useEffect)(() => {
    if (typeof window === "undefined") return;
    if (!isNative) {
      if (webFallbackDisabled) return;

      // Web fallback: browser online/offline events
      const handleOnline = () => setStatus({
        online: true,
        type: null
      });
      const handleOffline = () => setStatus({
        online: false,
        type: null
      });
      window.addEventListener("online", handleOnline);
      window.addEventListener("offline", handleOffline);
      return () => {
        window.removeEventListener("online", handleOnline);
        window.removeEventListener("offline", handleOffline);
      };
    }
    if (!window.WebBridge) return;
    const handleStatus = payload => {
      try {
        const parsed = (0, _utils.parseNativePayload)(payload) || {};
        setStatus({
          online: Boolean(parsed.online),
          type: parsed.type || null
        });
        setError(null);
      } catch (e) {
        console.error("🌐 Error parsing network status:", e);
        setError(e.message);
      }
    };
    window.WebBridge.register(_NativeInterfaces.NATIVE_CALLBACKS.NETWORK_STATUS_CHANGED, handleStatus);
    try {
      _NativeBridge.default.network.getStatus();
    } catch (e) {
      setError(e.message || "Network status unavailable");
    }
    return () => {
      window.WebBridge.unregister(_NativeInterfaces.NATIVE_CALLBACKS.NETWORK_STATUS_CHANGED);
    };
  }, [isNative, webFallbackDisabled]);
  return {
    ...status,
    error,
    isNative,
    isWeb: !isNative,
    webFallbackActive,
    webFallbackDisabled,
    setWebFallback
  };
};
exports.useNetworkStatus = useNetworkStatus;