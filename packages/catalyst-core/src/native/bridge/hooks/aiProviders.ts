// On-device providers. "native" lets the platform pick (iOS: LiteRT-LM if its model is downloaded, else
// Apple Foundation Models, else LiteRT-LM); "litert" and "foundation-models" pin an engine. They can be set
// per call (useAI({ provider })) or app-wide in AI_CONFIG.browser.provider, optionally with
// AI_CONFIG.browser.engine instead of an alias.
const NATIVE_ENGINE_BY_PROVIDER: Record<string, string | undefined> = {
    native: undefined,
    litert: "litert",
    "foundation-models": "foundation-models",
}

type Shell = { android: boolean; ios: boolean; mac?: boolean }

/**
 * Which on-device target this page runs on. A page inside a native app (a WebView build) is that app's platform and is
 * never "web", whatever its user agent says; a phone browser (Safari, Chrome) has no native module and is "web".
 */
export function resolvePlatform(shell: Shell): "ios" | "android" | "mac" | "web" {
    if (shell.android) return "android"
    if (shell.ios) return "ios"
    if (shell.mac) return "mac"
    return "web"
}

/** The routing targets: five on-device places a model can live. "web" in a config means both web ones. */
export type RoutingPlatform = "ios" | "android" | "mac" | "web-desktop" | "web-mobile"

/**
 * Whether a plain browser is a phone/tablet. Client Hints first (`userAgentData.mobile`, Chromium), then the user
 * agent; iPadOS reports itself as a Mac, so a touch-capable "MacIntel" counts as mobile.
 */
export function isMobileWeb(env: { uaMobile?: boolean; userAgent?: string; platform?: string; maxTouchPoints?: number }): boolean {
    if (typeof env.uaMobile === "boolean") return env.uaMobile
    if (/Android|iPhone|iPad|iPod|Mobile|Silk/i.test(env.userAgent || "")) return true
    return env.platform === "MacIntel" && (env.maxTouchPoints || 0) > 0
}

/** resolvePlatform, with the browser split into desktop and mobile (they have different models to offer). */
export function resolveRoutingPlatform(shell: Shell, mobileWeb: boolean): RoutingPlatform {
    const platform = resolvePlatform(shell)
    if (platform !== "web") return platform
    return mobileWeb ? "web-mobile" : "web-desktop"
}

export function resolveMode(provider: string | undefined): "local" | "native" | "cloud" {
    if (provider === "transformers" || provider === "prompt-api") return "local"
    if (provider !== undefined && Object.prototype.hasOwnProperty.call(NATIVE_ENGINE_BY_PROVIDER, provider))
        return "native"
    return "cloud"
}

/** Engine to pin for the native provider: an explicit option wins, then the provider alias, then config. */
export function resolveNativeEngine(
    provider: string | undefined,
    explicitEngine: string | undefined,
    config: { engine?: string } | null | undefined
): string | undefined {
    const aliasEngine =
        provider !== undefined && Object.prototype.hasOwnProperty.call(NATIVE_ENGINE_BY_PROVIDER, provider)
            ? NATIVE_ENGINE_BY_PROVIDER[provider]
            : undefined
    return explicitEngine ?? aliasEngine ?? config?.engine
}

/**
 * Image/audio may go to a cloud provider only when the caller picked cloud explicitly. When native or web was
 * requested but is unavailable, useAI falls back to the cloud hook; that fallback must refuse media.
 */
export function allowCloudMedia(mode: "local" | "native" | "cloud", explicitProvider = true): boolean {
    // resolveMode() answers "cloud" for no provider at all; that default is not a choice, so it must not enable media.
    return mode === "cloud" && explicitProvider
}

