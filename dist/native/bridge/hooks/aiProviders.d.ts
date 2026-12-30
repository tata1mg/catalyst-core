/**
 * Which on-device target this page runs on. A page inside a native app (a WebView build) is that app's platform and is
 * never "web", whatever its user agent says; a phone browser (Safari, Chrome) has no native module and is "web".
 */
export declare function resolvePlatform(shell: {
    android: boolean;
    ios: boolean;
}): "ios" | "android" | "web";
/** The routing targets: four on-device places a model can live. "web" in a config means both web ones. */
export type RoutingPlatform = "ios" | "android" | "web-desktop" | "web-mobile";
/**
 * Whether a plain browser is a phone/tablet. Client Hints first (`userAgentData.mobile`, Chromium), then the user
 * agent; iPadOS reports itself as a Mac, so a touch-capable "MacIntel" counts as mobile.
 */
export declare function isMobileWeb(env: {
    uaMobile?: boolean;
    userAgent?: string;
    platform?: string;
    maxTouchPoints?: number;
}): boolean;
/** resolvePlatform, with the browser split into desktop and mobile (they have different models to offer). */
export declare function resolveRoutingPlatform(shell: {
    android: boolean;
    ios: boolean;
}, mobileWeb: boolean): RoutingPlatform;
export declare function resolveMode(provider: string | undefined): "local" | "native" | "cloud";
/** Engine to pin for the native provider: an explicit option wins, then the provider alias, then config. */
export declare function resolveNativeEngine(provider: string | undefined, explicitEngine: string | undefined, config: {
    engine?: string;
} | null | undefined): string | undefined;
/**
 * Image/audio may go to a cloud provider only when the caller picked cloud explicitly. When native or web was
 * requested but is unavailable, useAI falls back to the cloud hook; that fallback must refuse media.
 */
export declare function allowCloudMedia(mode: "local" | "native" | "cloud", explicitProvider?: boolean): boolean;
