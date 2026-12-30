"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.requestMicrophonePermission = void 0;
var _NativeBridge = _interopRequireDefault(require("../utils/NativeBridge.js"));
var _NativeInterfaces = require("../constants/NativeInterfaces.js");
function _interopRequireDefault(e) { return e && e.__esModule ? e : { default: e }; }
// The same wait the native shells apply to any bridge command (COMMAND_TIMEOUT_SECONDS / commandTimeout).
const NO_ANSWER_MS = 30_000;

/**
 * Asks the native shell (Android or iOS) for microphone permission, so the page can record with getUserMedia({ audio }).
 *
 * Resolves "GRANTED" once the app holds it, and rejects when the user refuses. Resolves null when there is nothing to ask
 * or nobody answers: a plain browser (it prompts by itself), a page where WebBridge is not set up, or a shell built before
 * the command existed (Android reports that at once; an iOS shell announces its commands in `window.CatalystShell.capabilities`, and one without the entry is not waited for). In those cases
 * getUserMedia decides.
 */
const requestMicrophonePermission = () => {
  // WebBridge keeps one handler per event, so two overlapping requests would replace and unregister each other's
  // callback and leave one of them waiting for the timeout. Callers share the one request that is in flight.
  if (!inFlight) inFlight = requestOnce().finally(() => {
    inFlight = null;
  });
  return inFlight;
};
exports.requestMicrophonePermission = requestMicrophonePermission;
let inFlight = null;
const requestOnce = () => {
  if (typeof window === "undefined" || !window.WebBridge) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const bridge = window.WebBridge;
    let timer;
    const finish = settle => {
      if (timer) clearTimeout(timer);
      bridge.unregister?.(_NativeInterfaces.NATIVE_CALLBACKS.MICROPHONE_PERMISSION_STATUS);
      settle();
    };
    try {
      if (!_NativeBridge.default.isAvailable()) {
        resolve(null);
        return;
      }

      // An iOS shell cannot say that it does not know a command: the message is dropped and nothing answers. Shells that have
      // the command announce it before the page runs; one that does not is recognised here instead of after the 30 s wait.
      if (_NativeBridge.default.isIOS && !window.CatalystShell?.capabilities?.microphonePermission) {
        resolve(null);
        return;
      }
      bridge.register(_NativeInterfaces.NATIVE_CALLBACKS.MICROPHONE_PERMISSION_STATUS, status => {
        finish(() => status === _NativeInterfaces.PERMISSION_STATUS.GRANTED ? resolve(status) : reject(Object.assign(new Error(`Microphone permission ${String(status).toLowerCase()}`), {
          code: "PERMISSION_DENIED"
        })));
      });
      // false = the shell has no such method; nothing will answer, so do not wait for it.
      if (_NativeBridge.default.microphone.requestPermission() === false) {
        finish(() => resolve(null));
        return;
      }
      timer = setTimeout(() => finish(() => resolve(null)), NO_ANSWER_MS);
    } catch (error) {
      // Not the user's answer: the request could not be delivered. Callers must not tell the person they refused.
      finish(() => reject(Object.assign(error instanceof Error ? error : new Error(String(error)), {
        code: "BRIDGE_ERROR"
      })));
    }
  });
};