/**
 * constants.js
 *
 * Single source of truth for track names, thresholds, and color rules.
 * All collectors import from here — no magic strings scattered across files.
 */
export declare const TRACK_GROUP = "Catalyst";
export declare const TRACK: {
    NAVIGATION: string;
    SCROLL: string;
    INPUT: string;
    KEYBOARD: string;
    RENDER: string;
    MEMORY: string;
    CACHE: string;
    NETWORK: string;
    HOOK: string;
    INTERACTION: string;
    INSIGHTS: string;
    NATIVE_API: string;
};
export declare const PREFIX: {
    SESSION_NAV: string;
    SESSION_SCROLL: string;
    SESSION_INPUT: string;
    SESSION_KEYBOARD: string;
    LCP: string;
    FCP: string;
    LOAF: string;
    LAYOUT_SHIFT: string;
    VIEWPORT_RESIZE: string;
    ROUTE_TRANSITION: string;
    CACHE: string;
    CACHE_GROUP: string;
    NETWORK_TIMING: string;
    NATIVE_API: string;
    HOOK_MOUNT: string;
    HOOK_LAZY: string;
    INTERACTION: string;
    SESSION_INTERACTION: string;
    LONG_PRESS: string;
    INSIGHT: string;
    HW_ACCEL: string;
    PAGE_LOAD: string;
    COLD_START: string;
    FPS_DROP: string;
    LONG_TASK: string;
    MEMORY_JVM: string;
    MEMORY_NATIVE: string;
    MEMORY_TOTAL: string;
};
export declare const THRESHOLD: {
    LCP_BAD_MS: number;
    NAV_SESSION_BAD_MS: number;
    FETCH_SLOW_MS: number;
    SCROLL_IDLE_MS: number;
    VIEWPORT_MIN_DELTA: number;
    CACHE_GROUP_IDLE_MS: number;
    LOAF_WINDOW: number;
    LONG_PRESS_MS: number;
    INTERACTION_SLOW_MS: number;
    LAZY_LOAF_WINDOW_MS: number;
    CLS_BAD: number;
};
export declare const COLOR: {
    ERROR: string;
    PRIMARY: string;
    PRIMARY_LIGHT: string;
    PRIMARY_DARK: string;
    SECONDARY: string;
    SECONDARY_LIGHT: string;
    SECONDARY_DARK: string;
    TERTIARY: string;
    TERTIARY_LIGHT: string;
    TERTIARY_DARK: string;
};
