"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.registerNativeHandlers = exports.parseNativePayload = exports.noop = exports.createSSRUnavailable = void 0;
/* eslint-disable react-compiler/react-compiler, react-hooks/exhaustive-deps */

const noop = () => {};
exports.noop = noop;
const createSSRUnavailable = methodName => async () => {
  throw new Error(`${methodName} is not available in SSR environment`);
};
exports.createSSRUnavailable = createSSRUnavailable;
const parseNativePayload = payload => {
  if (payload == null) return null;
  if (typeof payload !== "string") return payload;
  return JSON.parse(payload);
};
exports.parseNativePayload = parseNativePayload;
const registerNativeHandlers = handlers => {
  handlers.forEach(([event, handler]) => window.WebBridge.register(event, handler));
  return () => {
    handlers.forEach(([event]) => window.WebBridge.unregister(event));
  };
};
exports.registerNativeHandlers = registerNativeHandlers;