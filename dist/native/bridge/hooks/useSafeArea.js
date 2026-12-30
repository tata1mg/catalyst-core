"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.useSafeArea = void 0;
var _react = require("react");
var _NativeBridge = _interopRequireDefault(require("../utils/NativeBridge.js"));
var _safeArea = require("../safeArea.js");
function _interopRequireDefault(e) { return e && e.__esModule ? e : { default: e }; }
/* eslint-disable react-compiler/react-compiler, react-hooks/exhaustive-deps */

/**
 * What {@link useSafeArea} returns: the four insets spread at the top level,
 * plus the runtime-context keys.
 *
 * Read-only, so it has no action functions, and it returns no `error` key —
 * insets always resolve to numeric defaults, so there is nothing to report.
 */

const useSafeArea = ({
  webFallback
} = {}) => {
  const fromGlobal = (0, _safeArea.getSafeAreaFromGlobal)();
  const initialValue = fromGlobal || {
    ..._safeArea.DEFAULT_INSETS
  };
  const [insets, setInsets] = (0, _react.useState)(() => initialValue);
  const isNative = _NativeBridge.default.isAvailable();
  const [webFallbackState, setWebFallback] = (0, _react.useState)(true);
  const webFallbackResolved = webFallback !== undefined ? webFallback !== false : webFallbackState;
  const webFallbackActive = !isNative && webFallbackResolved;
  const webFallbackDisabled = !isNative && !webFallbackResolved;
  (0, _react.useEffect)(() => {
    if (typeof window === "undefined") return;
    if (!_NativeBridge.default.isAvailable()) {
      if (webFallbackDisabled) return;

      // Web fallback: read CSS env() safe area insets (Safari notch support)
      const readCSSInsets = () => {
        const style = getComputedStyle(document.documentElement);
        const read = prop => {
          const val = style.getPropertyValue(prop).trim();
          return val ? parseFloat(val) || 0 : 0;
        };
        const webInsets = {
          top: read("--sat") || read("env(safe-area-inset-top)"),
          right: read("--sar") || read("env(safe-area-inset-right)"),
          bottom: read("--sab") || read("env(safe-area-inset-bottom)"),
          left: read("--sal") || read("env(safe-area-inset-left)")
        };
        setInsets(webInsets);
        (0, _safeArea.setSafeAreaGlobal)(webInsets);
      };
      const id = setTimeout(readCSSInsets, 0);
      return () => clearTimeout(id);
    }
    if (!window.WebBridge) return;
    const handleInsetsUpdate = data => {
      try {
        const parsed = typeof data === "string" ? JSON.parse(data) : data;
        const normalized = {
          top: Number(parsed.top) || 0,
          right: Number(parsed.right) || 0,
          bottom: Number(parsed.bottom) || 0,
          left: Number(parsed.left) || 0
        };
        setInsets(normalized);
        (0, _safeArea.setSafeAreaGlobal)(normalized);
      } catch (error) {
        console.error("Error parsing safe area insets:", error);
        setInsets({
          ..._safeArea.DEFAULT_INSETS
        });
      }
    };
    window.WebBridge.register("ON_SAFE_AREA_INSETS_UPDATED", handleInsetsUpdate);
    _NativeBridge.default.safeArea.get();
    return () => {
      window.WebBridge.unregister("ON_SAFE_AREA_INSETS_UPDATED");
    };
  }, [webFallbackDisabled]);
  return {
    ...insets,
    isNative,
    isWeb: !isNative,
    webFallbackActive,
    webFallbackDisabled,
    setWebFallback
  };
};
exports.useSafeArea = useSafeArea;