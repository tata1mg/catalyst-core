"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
Object.defineProperty(exports, "TranscribeError", {
  enumerable: true,
  get: function () {
    return _useTranscribe.TranscribeError;
  }
});
Object.defineProperty(exports, "VisionError", {
  enumerable: true,
  get: function () {
    return _useVision.VisionError;
  }
});
Object.defineProperty(exports, "codeStage", {
  enumerable: true,
  get: function () {
    return _usePipeline.codeStage;
  }
});
Object.defineProperty(exports, "deviceImageSupport", {
  enumerable: true,
  get: function () {
    return _aiGeneration.deviceImageSupport;
  }
});
Object.defineProperty(exports, "imageStage", {
  enumerable: true,
  get: function () {
    return _usePipeline.imageStage;
  }
});
Object.defineProperty(exports, "jsonStage", {
  enumerable: true,
  get: function () {
    return _usePipeline.jsonStage;
  }
});
Object.defineProperty(exports, "registerDeviceImageEngine", {
  enumerable: true,
  get: function () {
    return _aiGeneration.registerDeviceImageEngine;
  }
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
Object.defineProperty(exports, "requestImage", {
  enumerable: true,
  get: function () {
    return _aiGeneration.requestImage;
  }
});
Object.defineProperty(exports, "requestMicrophonePermission", {
  enumerable: true,
  get: function () {
    return _microphonePermission.requestMicrophonePermission;
  }
});
Object.defineProperty(exports, "requestNotificationPermission", {
  enumerable: true,
  get: function () {
    return _useNotification.requestNotificationPermission;
  }
});
Object.defineProperty(exports, "requestSpeech", {
  enumerable: true,
  get: function () {
    return _aiGeneration.requestSpeech;
  }
});
Object.defineProperty(exports, "runPipeline", {
  enumerable: true,
  get: function () {
    return _usePipeline.runPipeline;
  }
});
Object.defineProperty(exports, "speechStage", {
  enumerable: true,
  get: function () {
    return _usePipeline.speechStage;
  }
});
Object.defineProperty(exports, "transcribeStage", {
  enumerable: true,
  get: function () {
    return _usePipeline.transcribeStage;
  }
});
Object.defineProperty(exports, "unloadDeviceImage", {
  enumerable: true,
  get: function () {
    return _aiGeneration.unloadDeviceImage;
  }
});
Object.defineProperty(exports, "useAI", {
  enumerable: true,
  get: function () {
    return _useAI.useAI;
  }
});
Object.defineProperty(exports, "useAgent", {
  enumerable: true,
  get: function () {
    return _useAgent.useAgent;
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
Object.defineProperty(exports, "useImageGen", {
  enumerable: true,
  get: function () {
    return _aiGeneration.useImageGen;
  }
});
Object.defineProperty(exports, "useIntent", {
  enumerable: true,
  get: function () {
    return _useIntent.useIntent;
  }
});
Object.defineProperty(exports, "useLiveTranscribe", {
  enumerable: true,
  get: function () {
    return _aiGeneration.useLiveTranscribe;
  }
});
Object.defineProperty(exports, "useMicrophone", {
  enumerable: true,
  get: function () {
    return _useMicrophone.useMicrophone;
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
Object.defineProperty(exports, "usePipeline", {
  enumerable: true,
  get: function () {
    return _usePipeline.usePipeline;
  }
});
Object.defineProperty(exports, "useSafeArea", {
  enumerable: true,
  get: function () {
    return _useSafeArea.useSafeArea;
  }
});
Object.defineProperty(exports, "useSpeech", {
  enumerable: true,
  get: function () {
    return _aiGeneration.useSpeech;
  }
});
Object.defineProperty(exports, "useSpeechRecognition", {
  enumerable: true,
  get: function () {
    return _useSpeechRecognition.useSpeechRecognition;
  }
});
Object.defineProperty(exports, "useTranscribe", {
  enumerable: true,
  get: function () {
    return _useTranscribe.useTranscribe;
  }
});
Object.defineProperty(exports, "useVideoStream", {
  enumerable: true,
  get: function () {
    return _useVideoStream.useVideoStream;
  }
});
Object.defineProperty(exports, "useVision", {
  enumerable: true,
  get: function () {
    return _useVision.useVision;
  }
});
var _WebBridge = _interopRequireDefault(require("../WebBridge.js"));
var _useAI = require("./useAI.js");
var _useVision = require("./useVision.js");
var _useTranscribe = require("./useTranscribe.js");
var _useMicrophone = require("./useMicrophone.js");
var _microphonePermission = require("./microphonePermission.js");
var _useSpeechRecognition = require("./useSpeechRecognition.js");
var _useAgent = require("./useAgent.js");
var _aiGeneration = require("./aiGeneration.js");
var _usePipeline = require("./usePipeline.js");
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

/**
 * @docs hook:catalyst-core/hooks:useVision
 * @docs hook:catalyst-core/hooks:VisionError
 */

/**
 * @docs hook:catalyst-core/hooks:useTranscribe
 * @docs hook:catalyst-core/hooks:TranscribeError
 */

/** @docs hook:catalyst-core/hooks:useMicrophone */

/** @docs hook:catalyst-core/hooks:requestMicrophonePermission */

/** @docs hook:catalyst-core/hooks:useSpeechRecognition */

/** @docs hook:catalyst-core/hooks:useAgent */

/**
 * @docs hook:catalyst-core/hooks:requestImage
 * @docs hook:catalyst-core/hooks:requestSpeech
 * @docs hook:catalyst-core/hooks:useImageGen
 * @docs hook:catalyst-core/hooks:useSpeech
 * @docs hook:catalyst-core/hooks:useLiveTranscribe
 * @docs hook:catalyst-core/hooks:registerDeviceImageEngine
 * @docs hook:catalyst-core/hooks:deviceImageSupport
 * @docs hook:catalyst-core/hooks:unloadDeviceImage
 */

/**
 * @docs hook:catalyst-core/hooks:usePipeline
 * @docs hook:catalyst-core/hooks:runPipeline
 * @docs hook:catalyst-core/hooks:transcribeStage
 * @docs hook:catalyst-core/hooks:jsonStage
 * @docs hook:catalyst-core/hooks:imageStage
 * @docs hook:catalyst-core/hooks:speechStage
 * @docs hook:catalyst-core/hooks:codeStage
 */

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