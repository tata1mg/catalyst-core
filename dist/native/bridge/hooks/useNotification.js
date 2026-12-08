"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.useNotificationPermission = exports.useNotification = exports.requestNotificationPermission = void 0;
var _react = require("react");
var _NativeBridge = _interopRequireDefault(require("../utils/NativeBridge.js"));
var _NativeInterfaces = require("../constants/NativeInterfaces.js");
var _errors = require("../errors.js");
var _useBaseHook = require("../useBaseHook.js");
function _interopRequireDefault(e) { return e && e.__esModule ? e : { default: e }; }
/* eslint-disable react-compiler/react-compiler, react-hooks/exhaustive-deps */

// Shared callback system — allows hook + requestNotificationPermission to share one WebBridge listener
const permissionStatusListeners = new Set();
let isPermissionCallbackRegistered = false;
const registerPermissionStatusListener = callback => {
  permissionStatusListeners.add(callback);
  if (!isPermissionCallbackRegistered && typeof window !== "undefined" && window.WebBridge) {
    isPermissionCallbackRegistered = true;
    window.WebBridge.register(_NativeInterfaces.NATIVE_CALLBACKS.NOTIFICATION_PERMISSION_STATUS, data => {
      permissionStatusListeners.forEach(listener => {
        try {
          listener(data);
        } catch (error) {
          console.error("Error in permission status listener:", error);
        }
      });
    });
  }
  return () => {
    permissionStatusListeners.delete(callback);
  };
};
const unregisterPermissionStatusListener = callback => {
  permissionStatusListeners.delete(callback);
};
const requestNotificationPermission = () => {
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
        unregisterPermissionStatusListener(handlePermissionStatus);
        if (data === _NativeInterfaces.PERMISSION_STATUS.GRANTED) {
          resolve(data);
        } else {
          reject(new Error(`Notification permission ${data.toLowerCase()}`));
        }
      };
      registerPermissionStatusListener(handlePermissionStatus);
      _NativeBridge.default.notification.requestPermission();
    } catch (error) {
      reject(error);
    }
  });
};

/**
 * What {@link useNotificationPermission} returns.
 *
 * Gained `loading`, `data`, `error`, `isNative` and `isWeb` when the hook
 * surface was made consistent, and it now reports permission failures as a
 * standard error object instead of only logging them.
 */
exports.requestNotificationPermission = requestNotificationPermission;
const useNotificationPermission = () => {
  const [permission, setPermission] = (0, _react.useState)(null);
  const [isLoading, setIsLoading] = (0, _react.useState)(true);
  const [error, setError] = (0, _react.useState)(null);
  const isWeb = typeof window === "undefined" ? true : !_NativeBridge.default.isAvailable();
  (0, _react.useEffect)(() => {
    const requestPermission = async () => {
      try {
        if (!_NativeBridge.default.isAvailable()) {
          setPermission(_NativeInterfaces.PERMISSION_STATUS.NOT_DETERMINED);
          setIsLoading(false);
          return;
        }
        window.WebBridge.register(_NativeInterfaces.NATIVE_CALLBACKS.NOTIFICATION_PERMISSION_STATUS, data => {
          setPermission(data);
          setIsLoading(false);
          console.log("🔔 Notification permission status updated:", data);
        });
        _NativeBridge.default.notification.requestPermission();
      } catch (err) {
        console.error("🔔 Error requesting notification permission:", err);
        setPermission(_NativeInterfaces.PERMISSION_STATUS.DENIED);
        setError((0, _errors.createStandardError)(_errors.ERROR_CODES.PERMISSION_DENIED, "Notification permission denied", err));
        setIsLoading(false);
      }
    };
    requestPermission();
    return () => {
      window.WebBridge.unregister(_NativeInterfaces.NATIVE_CALLBACKS.NOTIFICATION_PERMISSION_STATUS);
    };
  }, []);
  if (typeof window === "undefined") {
    return {
      permission: null,
      isLoading: false,
      loading: false,
      data: null,
      error: null,
      isNative: false,
      isWeb: true
    };
  }
  if (!window.WebBridge) {
    throw new Error("WebBridge is not initialized. Call WebBridge.init() first.");
  }
  return {
    permission,
    isLoading,
    loading: isLoading,
    data: permission,
    error,
    isNative: !isWeb,
    isWeb
  };
};

/**
 * What {@link useNotification} returns.
 *
 * This is the one multi-action hook that still carries `execute`. It and
 * `schedule` are frozen aliases of `scheduleLocal` kept for backward
 * compatibility, and neither should be read as the pattern for multi-action
 * hooks — those expose their named functions and no `execute` at all.
 */
exports.useNotificationPermission = useNotificationPermission;
const useNotification = () => {
  const base = (0, _useBaseHook.useBaseHook)("useNotification");
  const [permissionStatus, setPermissionStatus] = (0, _react.useState)(null);
  const [pushToken, setPushToken] = (0, _react.useState)(null);
  const [badges, setBadges] = (0, _react.useState)(0);
  const [lastNotification, setLastNotification] = (0, _react.useState)(null);
  const [subscribedTopics, setSubscribedTopics] = (0, _react.useState)([]);
  (0, _react.useEffect)(() => {
    const unregister = registerPermissionStatusListener(data => {
      setPermissionStatus(data);
    });
    if (_NativeBridge.default.isAvailable()) {
      try {
        if (_NativeBridge.default.isAndroid && window.NativeBridge?.checkNotificationPermissionStatus) {
          window.NativeBridge.checkNotificationPermissionStatus(null);
        } else if (_NativeBridge.default.isIOS && window.webkit?.messageHandlers?.NativeBridge) {
          window.webkit.messageHandlers.NativeBridge.postMessage({
            command: "checkNotificationPermissionStatus",
            data: null
          });
        }
      } catch (error) {
        console.error("🔔 Error checking notification permission status:", error);
      }
    }
    window.WebBridge.register(_NativeInterfaces.NATIVE_CALLBACKS.LOCAL_NOTIFICATION_SCHEDULED, data => {
      try {
        const result = typeof data === "string" ? JSON.parse(data) : data;
        if (result?.success === false || result?.error) {
          base.handleNativeError(result.error || result);
          return;
        }
        base.setDataAndComplete(result);
      } catch (error) {
        base.handleNativeError(error);
      }
    });
    window.WebBridge.register(_NativeInterfaces.NATIVE_CALLBACKS.LOCAL_NOTIFICATION_CANCELLED, data => {
      try {
        const result = typeof data === "string" ? JSON.parse(data) : data;
        if (result?.success === false || result?.error) {
          base.handleNativeError(result.error || result);
          return;
        }
        base.setDataAndComplete(result);
      } catch (error) {
        base.handleNativeError(error);
      }
    });
    window.WebBridge.register(_NativeInterfaces.NATIVE_CALLBACKS.PUSH_NOTIFICATION_TOKEN, data => {
      try {
        const result = typeof data === "string" ? JSON.parse(data) : data;
        if (result?.error) {
          base.handleNativeError(result.error);
          return;
        }
        setPushToken(result.token);
        base.setDataAndComplete(result);
      } catch (error) {
        base.handleNativeError(error);
      }
    });
    window.WebBridge.register(_NativeInterfaces.NATIVE_CALLBACKS.NOTIFICATION_RECEIVED, data => {
      const notification = typeof data === "string" ? JSON.parse(data) : data;
      setLastNotification(notification);
    });
    window.WebBridge.register(_NativeInterfaces.NATIVE_CALLBACKS.NOTIFICATION_TAPPED, data => {
      try {
        const result = typeof data === "string" ? JSON.parse(data) : data;
        base.setDataAndComplete(result);
      } catch (error) {
        base.handleNativeError(error);
      }
    });
    window.WebBridge.register(_NativeInterfaces.NATIVE_CALLBACKS.NOTIFICATION_ACTION_PERFORMED, data => {
      const action = typeof data === "string" ? JSON.parse(data) : data;
      base.setDataAndComplete(action);
    });
    window.WebBridge.register(_NativeInterfaces.NATIVE_CALLBACKS.TOPIC_SUBSCRIPTION_RESULT, data => {
      try {
        const result = typeof data === "string" ? JSON.parse(data) : data;
        if (result?.error) {
          base.handleNativeError(result.error);
          return;
        }
        if (result?.success === false) {
          base.handleNativeError(result);
          return;
        }
        base.setDataAndComplete(result);
      } catch (error) {
        base.handleNativeError(error);
      }
    });
    window.WebBridge.register(_NativeInterfaces.NATIVE_CALLBACKS.SUBSCRIBED_TOPICS_RESULT, data => {
      try {
        const result = typeof data === "string" ? JSON.parse(data) : data;
        if (result?.error) {
          base.handleNativeError(result.error);
          return;
        }
        if (result?.success === false) {
          base.handleNativeError(result);
          return;
        }
        setSubscribedTopics(result.topics || []);
        base.setDataAndComplete(result);
      } catch (error) {
        base.handleNativeError(error);
      }
    });
    return () => {
      unregister();
      window.WebBridge.unregister(_NativeInterfaces.NATIVE_CALLBACKS.LOCAL_NOTIFICATION_SCHEDULED);
      window.WebBridge.unregister(_NativeInterfaces.NATIVE_CALLBACKS.LOCAL_NOTIFICATION_CANCELLED);
      window.WebBridge.unregister(_NativeInterfaces.NATIVE_CALLBACKS.PUSH_NOTIFICATION_TOKEN);
      window.WebBridge.unregister(_NativeInterfaces.NATIVE_CALLBACKS.NOTIFICATION_RECEIVED);
      window.WebBridge.unregister(_NativeInterfaces.NATIVE_CALLBACKS.NOTIFICATION_TAPPED);
      window.WebBridge.unregister(_NativeInterfaces.NATIVE_CALLBACKS.NOTIFICATION_ACTION_PERFORMED);
      window.WebBridge.unregister(_NativeInterfaces.NATIVE_CALLBACKS.TOPIC_SUBSCRIPTION_RESULT);
      window.WebBridge.unregister(_NativeInterfaces.NATIVE_CALLBACKS.SUBSCRIBED_TOPICS_RESULT);
    };
  }, []);
  if (typeof window === "undefined") {
    return {
      data: null,
      loading: false,
      progress: {
        state: "idle",
        percentage: null,
        message: null,
        phase: null,
        transport: null,
        bytesLoaded: null,
        bytesTotal: null
      },
      error: null,
      execute: () => {},
      clear: () => {},
      clearError: () => {},
      isNative: false,
      isWeb: true,
      permissionStatus: null,
      pushToken: null,
      badges: 0,
      lastNotification: null,
      subscribedTopics: [],
      scheduleLocal: () => {},
      cancelLocal: () => {},
      registerForPush: () => {},
      updateBadge: () => {},
      subscribeToTopic: () => {},
      unsubscribeFromTopic: () => {},
      getSubscribedTopics: () => {},
      schedule: () => {},
      requestPermission: () => {}
    };
  }
  if (!window.WebBridge) {
    throw new Error("WebBridge is not initialized. Call WebBridge.init() first.");
  }
  const requestPermission = () => {
    requestNotificationPermission().catch(err => base.handleNativeError(err));
  };
  const scheduleLocal = config => {
    base.executeOperation(() => {
      _NativeBridge.default.notification.scheduleLocal(config);
    }, "schedule local notification");
  };
  const cancelLocal = notificationId => {
    base.executeOperation(() => {
      _NativeBridge.default.notification.cancelLocal(notificationId);
    }, "cancel notification");
  };
  const registerForPush = () => {
    base.executeOperation(() => {
      _NativeBridge.default.notification.registerForPush();
    }, "register for push");
  };
  const updateBadge = count => {
    base.callNative(() => _NativeBridge.default.notification.updateBadge(count));
    setBadges(count);
  };
  const subscribeToTopic = topic => {
    base.executeOperation(() => {
      _NativeBridge.default.notification.subscribeToTopic(topic);
    }, "subscribe to topic");
  };
  const unsubscribeFromTopic = topic => {
    base.executeOperation(() => {
      _NativeBridge.default.notification.unsubscribeFromTopic(topic);
    }, "unsubscribe from topic");
  };
  const getSubscribedTopics = () => {
    base.executeOperation(() => {
      _NativeBridge.default.notification.getSubscribedTopics();
    }, "get subscribed topics");
  };
  return {
    data: base.data,
    loading: base.loading,
    progress: base.progress,
    error: base.error,
    execute: scheduleLocal,
    clear: base.clear,
    clearError: base.clearError,
    isNative: base.isNative,
    isWeb: base.isWeb,
    permissionStatus,
    pushToken,
    badges,
    lastNotification,
    subscribedTopics,
    scheduleLocal,
    cancelLocal,
    registerForPush,
    updateBadge,
    subscribeToTopic,
    unsubscribeFromTopic,
    getSubscribedTopics,
    schedule: scheduleLocal,
    requestPermission
  };
};
exports.useNotification = useNotification;