"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
Object.defineProperty(exports, "requestCameraPermission", {
  enumerable: true,
  get: function () {
    return _useCamera.requestCameraPermission;
  }
});
Object.defineProperty(exports, "requestHapticFeedback", {
  enumerable: true,
  get: function () {
    return _useHapticFeedback.requestHapticFeedback;
  }
});
Object.defineProperty(exports, "requestNotificationPermission", {
  enumerable: true,
  get: function () {
    return _useNotification.requestNotificationPermission;
  }
});
Object.defineProperty(exports, "useAI", {
  enumerable: true,
  get: function () {
    return _useAI.useAI;
  }
});
Object.defineProperty(exports, "useCamera", {
  enumerable: true,
  get: function () {
    return _useCamera.useCamera;
  }
});
Object.defineProperty(exports, "useCameraPermission", {
  enumerable: true,
  get: function () {
    return _useCamera.useCameraPermission;
  }
});
Object.defineProperty(exports, "useDataProtection", {
  enumerable: true,
  get: function () {
    return _useDataProtection.useDataProtection;
  }
});
Object.defineProperty(exports, "useDeviceInfo", {
  enumerable: true,
  get: function () {
    return _useDeviceInfo.useDeviceInfo;
  }
});
Object.defineProperty(exports, "useFilePicker", {
  enumerable: true,
  get: function () {
    return _useFilePicker.useFilePicker;
  }
});
Object.defineProperty(exports, "useGoogleSignIn", {
  enumerable: true,
  get: function () {
    return _useGoogleSignIn.useGoogleSignIn;
  }
});
Object.defineProperty(exports, "useHapticFeedback", {
  enumerable: true,
  get: function () {
    return _useHapticFeedback.useHapticFeedback;
  }
});
Object.defineProperty(exports, "useIntent", {
  enumerable: true,
  get: function () {
    return _useIntent.useIntent;
  }
});
Object.defineProperty(exports, "useNativeTransition", {
  enumerable: true,
  get: function () {
    return _useNativeTransition.useNativeTransition;
  }
});
Object.defineProperty(exports, "useNetworkStatus", {
  enumerable: true,
  get: function () {
    return _useNetworkStatus.useNetworkStatus;
  }
});
Object.defineProperty(exports, "useNotification", {
  enumerable: true,
  get: function () {
    return _useNotification.useNotification;
  }
});
Object.defineProperty(exports, "useNotificationPermission", {
  enumerable: true,
  get: function () {
    return _useNotification.useNotificationPermission;
  }
});
Object.defineProperty(exports, "useSafeArea", {
  enumerable: true,
  get: function () {
    return _useSafeArea.useSafeArea;
  }
});
Object.defineProperty(exports, "useVideoStream", {
  enumerable: true,
  get: function () {
    return _useVideoStream.useVideoStream;
  }
});
var _WebBridge = _interopRequireDefault(require("../WebBridge.js"));
var _useAI = require("./useAI.js");
var _useGoogleSignIn = require("./useGoogleSignIn.js");
var _useCamera = require("./useCamera.js");
var _useIntent = require("./useIntent.js");
var _useFilePicker = require("./useFilePicker.js");
var _useHapticFeedback = require("./useHapticFeedback.js");
var _useNotification = require("./useNotification.js");
var _useNetworkStatus = require("./useNetworkStatus.js");
var _useDeviceInfo = require("./useDeviceInfo.js");
var _useDataProtection = require("./useDataProtection.js");
var _useSafeArea = require("./useSafeArea.js");
var _useVideoStream = require("./useVideoStream.js");
var _useNativeTransition = require("./useNativeTransition.js");
function _interopRequireDefault(e) { return e && e.__esModule ? e : { default: e }; }
// Importing a hook starts the web half of the native bridge, so an app does
// not have to call WebBridge.init() before using one. Does nothing during a
// server render or when the bridge is already attached.
_WebBridge.default.ensureAttached();

/** @docs hook:catalyst-core/hooks:useAI */

/** @docs hook:catalyst-core/hooks:useGoogleSignIn */

/**
 * @docs hook:catalyst-core/hooks:useCamera
 * @docs hook:catalyst-core/hooks:requestCameraPermission
 * @docs hook:catalyst-core/hooks:useCameraPermission
 */

/** @docs hook:catalyst-core/hooks:useIntent */

/** @docs hook:catalyst-core/hooks:useFilePicker */

/**
 * @docs hook:catalyst-core/hooks:useHapticFeedback
 * @docs hook:catalyst-core/hooks:requestHapticFeedback
 */

/**
 * @docs hook:catalyst-core/hooks:useNotification
 * @docs hook:catalyst-core/hooks:useNotificationPermission
 * @docs hook:catalyst-core/hooks:requestNotificationPermission
 */

/** @docs hook:catalyst-core/hooks:useNetworkStatus */

/** @docs hook:catalyst-core/hooks:useDeviceInfo */

/** @docs hook:catalyst-core/hooks:useDataProtection */

/** @docs hook:catalyst-core/hooks:useSafeArea */

/** @docs hook:catalyst-core/hooks:useVideoStream */

/** @docs hook:catalyst-core/hooks:useNativeTransition */