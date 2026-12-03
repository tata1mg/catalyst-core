"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.resolveMode = resolveMode;
exports.resolveNativeEngine = resolveNativeEngine;
// On-device providers. "native" lets the platform pick (iOS: LiteRT-LM if its model is downloaded, else
// Apple Foundation Models, else LiteRT-LM); "litert" and "foundation-models" pin an engine. They can be set
// per call (useAI({ provider })) or app-wide in AI_CONFIG.browser.provider, optionally with
// AI_CONFIG.browser.engine instead of an alias.
const NATIVE_ENGINE_BY_PROVIDER = {
  native: undefined,
  litert: "litert",
  "foundation-models": "foundation-models"
};
function resolveMode(provider) {
  if (provider === "transformers") return "local";
  if (provider !== undefined && Object.prototype.hasOwnProperty.call(NATIVE_ENGINE_BY_PROVIDER, provider)) return "native";
  return "cloud";
}

/** Engine to pin for the native provider: an explicit option wins, then the provider alias, then config. */
function resolveNativeEngine(provider, explicitEngine, config) {
  const aliasEngine = provider !== undefined && Object.prototype.hasOwnProperty.call(NATIVE_ENGINE_BY_PROVIDER, provider) ? NATIVE_ENGINE_BY_PROVIDER[provider] : undefined;
  return explicitEngine ?? aliasEngine ?? config?.engine;
}