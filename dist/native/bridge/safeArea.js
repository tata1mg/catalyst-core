"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.setSafeAreaGlobal = exports.getSafeAreaFromGlobal = exports.getSafeArea = exports.DEFAULT_INSETS = void 0;
/** Device safe-area insets in CSS pixels. Every value is non-negative. */

const DEFAULT_INSETS = exports.DEFAULT_INSETS = {
  top: 0,
  right: 0,
  bottom: 0,
  left: 0
};
const coerceNumber = value => {
  const numeric = Number(value);
  // Ensure non-negative values
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : 0;
};
const normalizeInsets = input => {
  if (!input || typeof input !== "object") {
    return {
      ...DEFAULT_INSETS
    };
  }
  return {
    top: coerceNumber(input.top),
    right: coerceNumber(input.right),
    bottom: coerceNumber(input.bottom),
    left: coerceNumber(input.left)
  };
};
const getSafeAreaFromGlobal = () => {
  // Use window on client, globalThis on server (SSR)
  // eslint-disable-next-line no-undef
  const global = typeof window !== "undefined" ? window : globalThis;
  const value = global.__SAFE_AREA_INITIAL__;
  if (!value) {
    return null;
  }
  return normalizeInsets(value);
};
exports.getSafeAreaFromGlobal = getSafeAreaFromGlobal;
const setSafeAreaGlobal = insets => {
  // eslint-disable-next-line no-undef
  const global = typeof window !== "undefined" ? window : globalThis;
  const normalized = normalizeInsets(insets);
  global.__SAFE_AREA_INITIAL__ = normalized;
  return normalized;
};
exports.setSafeAreaGlobal = setSafeAreaGlobal;
const getSafeArea = () => getSafeAreaFromGlobal() || {
  ...DEFAULT_INSETS
};
exports.getSafeArea = getSafeArea;