"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.useCameraPermission = exports.useCamera = exports.requestCameraPermission = void 0;
var _react = require("react");
var _NativeBridge = _interopRequireDefault(require("../utils/NativeBridge.js"));
var _NativeInterfaces = require("../constants/NativeInterfaces.js");
var _errors = require("../errors.js");
var _useBaseHook = require("../useBaseHook.js");
function _interopRequireDefault(e) { return e && e.__esModule ? e : { default: e }; }
/* eslint-disable react-compiler/react-compiler, react-hooks/exhaustive-deps */

/** A captured photo, however it reached the web layer. */

/** What {@link useCamera} returns. Wraps one operation: capturing a photo. */

const useCamera = ({
  webFallback
} = {}) => {
  const base = (0, _useBaseHook.useBaseHook)("useCamera", {
    hasWebFallback: true,
    webFallback
  });
  const [permission, setPermission] = (0, _react.useState)(null);
  if (typeof window === "undefined") {
    return {
      data: null,
      loading: false,
      progress: null,
      error: null,
      isWeb: true,
      isNative: false,
      webFallbackActive: false,
      webFallbackDisabled: false,
      setWebFallback: () => {},
      execute: () => {},
      clear: () => {},
      clearError: () => {},
      permission: null,
      photo: null,
      takePhoto: () => {},
      isLoading: false,
      clearPhoto: () => {}
    };
  }
  if (base.webFallbackDisabled) {
    return {
      data: null,
      loading: false,
      progress: null,
      error: null,
      isWeb: true,
      isNative: false,
      webFallbackActive: false,
      webFallbackDisabled: true,
      setWebFallback: base.setWebFallback,
      execute: () => {},
      clear: () => {},
      clearError: () => {},
      permission: null,
      photo: null,
      takePhoto: () => {},
      isLoading: false,
      clearPhoto: () => {}
    };
  }

  // Web fallback callback — always declared (Rules of Hooks)
  const webTakePhoto = (0, _react.useCallback)(() => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.capture = "environment";
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      const fileSrc = URL.createObjectURL(file);
      base.setDataAndComplete({
        fileSrc,
        fileName: file.name,
        size: file.size,
        mimeType: file.type,
        transport: "OBJECT_URL",
        source: "camera"
      });
    };
    input.click();
  }, [base]);
  if (base.webFallbackActive) {
    return {
      data: base.data,
      loading: base.loading,
      progress: base.progress,
      error: base.error,
      isWeb: true,
      isNative: false,
      webFallbackActive: true,
      webFallbackDisabled: false,
      setWebFallback: base.setWebFallback,
      execute: webTakePhoto,
      clear: base.clear,
      clearError: base.clearError,
      permission: null,
      photo: base.data,
      takePhoto: webTakePhoto,
      isLoading: base.loading,
      clearPhoto: base.clear
    };
  }
  (0, _react.useEffect)(() => {
    window.WebBridge.register(_NativeInterfaces.NATIVE_CALLBACKS.ON_CAMERA_CAPTURE, data => {
      try {
        const result = typeof data === "string" ? JSON.parse(data) : data;
        console.log("📷 Camera capture result:", result);
        const photoData = result.fileSrc ? {
          fileSrc: result.fileSrc,
          fileName: result.fileName,
          size: result.size,
          mimeType: result.mimeType,
          transport: result.transport,
          source: result.source
        } : {
          fileSrc: result.imageUrl,
          fileName: "camera_photo.jpg",
          size: 0,
          mimeType: "image/jpeg",
          transport: "LEGACY",
          source: "camera"
        };
        base.setDataAndComplete(photoData);
        if (photoData.transport) {
          base.updateProgress({
            transport: photoData.transport,
            bytesTotal: photoData.size || null
          });
        }
        console.log("📷 Photo captured successfully via transport:", photoData.transport);
      } catch (parseError) {
        console.error("📷 Error parsing camera capture data:", parseError);
        base.handleNativeError("Failed to process captured photo");
      }
    });
    window.WebBridge.register(_NativeInterfaces.NATIVE_CALLBACKS.CAMERA_PERMISSION_STATUS, data => {
      setPermission(data);
      console.log("📷 Camera permission status:", data);
    });
    window.WebBridge.register(_NativeInterfaces.NATIVE_CALLBACKS.ON_CAMERA_ERROR, data => {
      console.error("📷 Camera error:", data);
      base.handleNativeError(data);
    });
    return () => {
      window.WebBridge.unregister(_NativeInterfaces.NATIVE_CALLBACKS.CAMERA_PERMISSION_STATUS);
      window.WebBridge.unregister(_NativeInterfaces.NATIVE_CALLBACKS.ON_CAMERA_CAPTURE);
      window.WebBridge.unregister(_NativeInterfaces.NATIVE_CALLBACKS.ON_CAMERA_ERROR);
    };
  }, [base.setDataAndComplete, base.handleNativeError, base.updateProgress]);
  const takePhoto = () => {
    console.log("📷 Camera open requested");
    base.executeOperation(() => {
      base.updateProgress({
        state: "capturing",
        phase: "requesting",
        message: "Opening camera..."
      });
      _NativeBridge.default.camera.open();
    }, "camera capture");
  };
  return {
    data: base.data,
    loading: base.loading,
    progress: base.progress,
    error: base.error,
    isWeb: base.isWeb,
    isNative: base.isNative,
    webFallbackActive: false,
    webFallbackDisabled: false,
    setWebFallback: base.setWebFallback,
    execute: takePhoto,
    clear: base.clear,
    clearError: base.clearError,
    permission,
    photo: base.data,
    takePhoto,
    isLoading: base.loading,
    clearPhoto: base.clear
  };
};
exports.useCamera = useCamera;
const requestCameraPermission = () => {
  if (typeof window === "undefined") {
    return Promise.resolve(null);
  }
  if (!window.WebBridge) {
    throw new Error("WebBridge is not initialized. Call WebBridge.init() first.");
  }
  return new Promise((resolve, reject) => {
    try {
      if (!_NativeBridge.default.isAvailable()) {
        reject(new Error("Native bridge not available"));
        return;
      }
      const handlePermissionStatus = data => {
        window.WebBridge.unregister(_NativeInterfaces.NATIVE_CALLBACKS.CAMERA_PERMISSION_STATUS);
        if (data === _NativeInterfaces.PERMISSION_STATUS.GRANTED) {
          resolve(data);
        } else {
          reject(new Error(`Camera permission ${data.toLowerCase()}`));
        }
      };
      window.WebBridge.register(_NativeInterfaces.NATIVE_CALLBACKS.CAMERA_PERMISSION_STATUS, handlePermissionStatus);
      _NativeBridge.default.camera.requestPermission();
      console.log("📷 Camera permission requested");
    } catch (error) {
      reject(error);
    }
  });
};

/**
 * What {@link useCameraPermission} returns.
 *
 * Gained `loading`, `data`, `error`, `execute`, `isNative` and `isWeb` when the
 * hook surface was made consistent; the older key for each is kept as an alias.
 */
exports.requestCameraPermission = requestCameraPermission;
const useCameraPermission = ({
  webFallback
} = {}) => {
  const isWeb = typeof window === "undefined" ? true : !_NativeBridge.default.isAvailable();

  // All hooks unconditionally at top level (Rules of Hooks)
  const [webFallbackState, setWebFallback] = (0, _react.useState)(true);
  const webFallbackResolved = webFallback !== undefined ? webFallback !== false : webFallbackState;
  const webFallbackActive = isWeb && webFallbackResolved;
  const webFallbackDisabled = isWeb && !webFallbackResolved;
  const [permission, setPermission] = (0, _react.useState)(null);
  const [isLoading, setIsLoading] = (0, _react.useState)(true);
  const [error, setError] = (0, _react.useState)(null);
  const permResultRef = (0, _react.useRef)(null);
  (0, _react.useEffect)(() => {
    if (typeof window === "undefined") {
      setIsLoading(false);
      return;
    }
    if (webFallbackDisabled) {
      setIsLoading(false);
      return;
    }
    if (!window.WebBridge) {
      // Web fallback: navigator.permissions API (query only — never prompts)
      if (typeof navigator === "undefined" || !navigator.permissions) {
        setPermission(_NativeInterfaces.PERMISSION_STATUS.NOT_DETERMINED);
        setIsLoading(false);
        return;
      }
      const PERM_MAP = {
        granted: _NativeInterfaces.PERMISSION_STATUS.GRANTED,
        denied: _NativeInterfaces.PERMISSION_STATUS.DENIED,
        prompt: _NativeInterfaces.PERMISSION_STATUS.NOT_DETERMINED
      };
      navigator.permissions.query({
        name: "camera"
      }).then(result => {
        permResultRef.current = result;
        setPermission(PERM_MAP[result.state] ?? _NativeInterfaces.PERMISSION_STATUS.NOT_DETERMINED);
        setIsLoading(false);
        result.onchange = () => {
          setPermission(PERM_MAP[result.state] ?? _NativeInterfaces.PERMISSION_STATUS.NOT_DETERMINED);
        };
      }).catch(() => {
        setPermission(_NativeInterfaces.PERMISSION_STATUS.NOT_DETERMINED);
        setIsLoading(false);
      });
      return;
    }

    // Native path
    const requestPermission = async () => {
      try {
        if (!_NativeBridge.default.isAvailable()) {
          setPermission(_NativeInterfaces.PERMISSION_STATUS.NOT_DETERMINED);
          setIsLoading(false);
          return;
        }
        window.WebBridge.register(_NativeInterfaces.NATIVE_CALLBACKS.CAMERA_PERMISSION_STATUS, data => {
          setPermission(data);
          setIsLoading(false);
          console.log("📷 Camera permission status updated:", data);
        });
        _NativeBridge.default.camera.requestPermission();
      } catch (err) {
        console.error("📷 Error requesting camera permission:", err);
        setPermission(_NativeInterfaces.PERMISSION_STATUS.DENIED);
        setError((0, _errors.createStandardError)(_errors.ERROR_CODES.PERMISSION_DENIED, "Camera permission denied", err));
        setIsLoading(false);
      }
    };
    requestPermission();
    return () => {
      if (window.WebBridge && _NativeBridge.default.isAvailable()) {
        window.WebBridge.unregister(_NativeInterfaces.NATIVE_CALLBACKS.CAMERA_PERMISSION_STATUS);
      }
    };
  }, [webFallbackDisabled]);

  // Web: navigator.permissions.query() never prompts. request() triggers getUserMedia
  // which causes the browser to show the permission dialog, then re-reads permission state.
  const request = (0, _react.useCallback)(async () => {
    if (!isWeb || typeof window === "undefined") return;
    if (!navigator.mediaDevices?.getUserMedia) return;
    try {
      setIsLoading(true);
      setError(null);
      const stream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: false
      });
      stream.getTracks().forEach(t => t.stop());
    } catch (err) {
      // Permission state change still fires via permResultRef.current.onchange;
      // surface the rejection as a standard error for callers reading `error`.
      setError((0, _errors.createStandardError)(_errors.ERROR_CODES.PERMISSION_DENIED, "Camera access denied", err));
    }

    // Re-query to get the authoritative state after the prompt
    if (navigator.permissions) {
      try {
        const result = await navigator.permissions.query({
          name: "camera"
        });
        const PERM_MAP = {
          granted: _NativeInterfaces.PERMISSION_STATUS.GRANTED,
          denied: _NativeInterfaces.PERMISSION_STATUS.DENIED,
          prompt: _NativeInterfaces.PERMISSION_STATUS.NOT_DETERMINED
        };
        setPermission(PERM_MAP[result.state] ?? _NativeInterfaces.PERMISSION_STATUS.NOT_DETERMINED);
      } catch (_) {
        /* permission query not supported */
      }
    }
    setIsLoading(false);
  }, [isWeb]);
  if (typeof window === "undefined") {
    return {
      permission: null,
      isLoading: false,
      webFallbackActive: false,
      webFallbackDisabled: false,
      setWebFallback: () => {},
      request: () => {},
      loading: false,
      data: null,
      error: null,
      execute: () => {},
      isNative: false,
      isWeb: true
    };
  }
  return {
    permission,
    isLoading,
    webFallbackActive,
    webFallbackDisabled,
    setWebFallback,
    request,
    loading: isLoading,
    data: permission,
    error,
    execute: request,
    isNative: !isWeb,
    isWeb
  };
};
exports.useCameraPermission = useCameraPermission;