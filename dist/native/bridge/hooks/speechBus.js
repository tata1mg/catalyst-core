"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.cachedSupport = cachedSupport;
exports.inApp = void 0;
exports.requestSupport = requestSupport;
exports.resetSpeechBus = resetSpeechBus;
exports.startSession = startSession;
exports.stopSession = stopSession;
exports.subscribe = subscribe;
var _NativeBridge = _interopRequireDefault(require("../utils/NativeBridge.js"));
var _NativeInterfaces = require("../constants/NativeInterfaces.js");
function _interopRequireDefault(e) { return e && e.__esModule ? e : { default: e }; }
// One subscription to the shell's speech recognition events, shared by every hook that listens (useSpeechRecognition,
// and useTranscribe through it). WebBridge keeps ONE handler per event name, so each hook registering its own would
// overwrite the others, and unmounting one would unregister them all.
//
//  - SUPPORT replies go to every subscriber asking about that language.
//  - STATE, PARTIAL, FINAL and ERROR go only to the subscriber that started the session (there is one session at a time
//    in the shell), and that subscriber stays the owner until the session ends.
//  - The shell's callbacks are registered while anyone is subscribed and released when the last one leaves.
//  - A subscriber that leaves while it owns the session stops it; one that does not own it leaves the session alone.

const EVENTS = [_NativeInterfaces.NATIVE_CALLBACKS.SPEECH_RECOGNITION_SUPPORT, _NativeInterfaces.NATIVE_CALLBACKS.SPEECH_RECOGNITION_STATE, _NativeInterfaces.NATIVE_CALLBACKS.SPEECH_RECOGNITION_PARTIAL, _NativeInterfaces.NATIVE_CALLBACKS.SPEECH_RECOGNITION_FINAL, _NativeInterfaces.NATIVE_CALLBACKS.SPEECH_RECOGNITION_ERROR];
const listeners = new Set();
const supportCache = new Map();
const supportAsked = new Set();
let owner = null;
let registered = false;
const parse = data => {
  if (typeof data !== "string") return data ?? {};
  try {
    return JSON.parse(data);
  } catch {
    return {};
  }
};
const sameLanguage = (a, b) => a.toLowerCase() === b.toLowerCase();
const inApp = () => typeof window !== "undefined" && !!window.WebBridge && _NativeBridge.default.isAvailable();
exports.inApp = inApp;
function dispatch(event, data) {
  const payload = parse(data);
  switch (event) {
    case _NativeInterfaces.NATIVE_CALLBACKS.SPEECH_RECOGNITION_SUPPORT:
      {
        const reply = payload;
        if (typeof reply.language === "string") supportCache.set(reply.language.toLowerCase(), reply);
        for (const l of [...listeners]) if (typeof reply.language !== "string" || sameLanguage(l.language(), reply.language)) l.onSupport(reply);
        return;
      }
    case _NativeInterfaces.NATIVE_CALLBACKS.SPEECH_RECOGNITION_STATE:
      owner?.onState(String(payload.state ?? ""));
      // The session is over once the shell says idle: the next start may belong to someone else.
      if (payload.state === "idle") owner = null;
      return;
    case _NativeInterfaces.NATIVE_CALLBACKS.SPEECH_RECOGNITION_PARTIAL:
      owner?.onPartial(String(payload.text ?? ""));
      return;
    case _NativeInterfaces.NATIVE_CALLBACKS.SPEECH_RECOGNITION_FINAL:
      owner?.onFinal(String(payload.text ?? ""));
      return;
    case _NativeInterfaces.NATIVE_CALLBACKS.SPEECH_RECOGNITION_ERROR:
      {
        const target = owner;
        owner = null; // an error ends the session; the shell may not send idle after a failed start
        target?.onError(String(payload.code ?? "UNKNOWN"), String(payload.message ?? ""));
      }
  }
}
function register() {
  if (registered || !inApp()) return;
  const bridge = window.WebBridge;
  for (const name of EVENTS) bridge.register(name, data => dispatch(name, data));
  registered = true;
}
function release() {
  if (!registered) return;
  registered = false;
  const bridge = window.WebBridge;
  for (const name of EVENTS) bridge?.unregister?.(name);
  supportCache.clear();
  supportAsked.clear();
}

/** Starts listening to the shell. Returns the function that stops (the subscriber leaving ends its own session). */
function subscribe(listener) {
  listeners.add(listener);
  register();
  return () => {
    if (owner === listener) {
      owner = null;
      try {
        _NativeBridge.default.speech.stop();
      } catch {
        // the shell is gone with the page; nothing to stop
      }
    }
    listeners.delete(listener);
    if (listeners.size === 0) release();
  };
}

/**
 * Asks whether this language can be recognised on the device. A language already answered is replied to at once; one
 * already asked is not asked again (the reply reaches every subscriber). Returns false when the shell has no such command.
 */
function requestSupport(listener) {
  const language = listener.language();
  const cached = supportCache.get(language.toLowerCase());
  if (cached) {
    listener.onSupport(cached);
    return true;
  }
  if (supportAsked.has(language.toLowerCase())) return true;
  supportAsked.add(language.toLowerCase());
  try {
    _NativeBridge.default.speech.getSupport(JSON.stringify({
      language
    }));
    return true;
  } catch {
    supportAsked.delete(language.toLowerCase());
    return false;
  }
}

/** Starts a session owned by this subscriber. `false` = the shell has no such command; `"busy"` = another subscriber owns the session; `true` = started. */
function startSession(listener) {
  if (owner && owner !== listener) return "busy";
  owner = listener;
  let started;
  try {
    started = _NativeBridge.default.speech.start(JSON.stringify({
      language: listener.language()
    }));
  } catch (error) {
    // Ownership was claimed before the call: if it throws there is no session, and a leftover owner would answer BUSY to everyone else.
    owner = null;
    throw error;
  }
  if (started === false) {
    owner = null;
    return false;
  }
  return true;
}

/** Ends the session if this subscriber owns it; the final text still arrives. */
function stopSession(listener) {
  if (owner === listener) _NativeBridge.default.speech.stop();
}

/** The language replied to already, if any (a subscriber joining late). */
function cachedSupport(language) {
  return supportCache.get(language.toLowerCase());
}

/** For tests: drop every subscriber and the shell registration. */
function resetSpeechBus() {
  listeners.clear();
  owner = null;
  release();
}