---
title: "Catalyst Device & Platform Hooks"
sidebar_label: "Device & Platform Hooks"
description: "Reference for Catalyst device hooks: useDeviceInfo, getDeviceInfo, useNetworkStatus, useSafeArea, useHapticFeedback, useNativeTransition and useDataProtection."
slug: device-and-platform-hooks
id: device-and-platform-hooks
---

# Device and Platform Hooks

Import device and platform hooks from `"catalyst-core/hooks"`, and the direct bridge helper from `"catalyst-core/WebBridge"`.

## `useDeviceInfo`

Read-only hook (no action functions) that fetches device, screen, and `WEBVIEW_CONFIG.appInfo` metadata on mount. Accepts `{ webFallback?: boolean }` (`true` by default, deriving browser UA, screen resolution, and `devicePixelRatio` with `manufacturer: "browser"` and `platform: "web"`).

| Property | Type | Description |
|----------|------|-------------|
| `data` | `DeviceInfo \| null` | `{ model, manufacturer, platform, screenWidth, screenHeight, screenDensity, appInfo }` (`deviceInfo` deprecated alias) |
| `loading` | `boolean` | `true` until resolved |
| `error` | `string \| null` | Failure message (**plain string**, not `CatalystError`, until `2.0`) |
| `isWeb` / `isNative` | `boolean` | Runtime environment flags |
| `webFallbackActive` / `webFallbackDisabled` / `setWebFallback` | `boolean / fn` | Web fallback control |

```javascript
import { useDeviceInfo } from "catalyst-core/hooks";

function DeviceBadge() {
  const { data, loading, error } = useDeviceInfo();

  if (loading) return <span>Detecting device...</span>;
  if (error) return <span>Device info unavailable: {error}</span>;
  return <span>{data?.platform} - {data?.model}</span>;
}
```

## `getDeviceInfo`

One-shot promise method on `WebBridge.init()` (and `window.WebBridge`) exported from `"catalyst-core/WebBridge"`. Not a React hook. On web, resolves with browser/screen info instead of throwing; on Android, may also include `security` status when available.

`WebBridge.init()` returns `{ bridge, platform, getDeviceInfo }` the first time the app calls it, even when a hook attached the bridge earlier. Later calls log a warning and return the bridge itself, which has the same `getDeviceInfo` method.

```javascript
import WebBridge from "catalyst-core/WebBridge";

async function readNativeDeviceInfo() {
  const { getDeviceInfo } = WebBridge.init();
  return getDeviceInfo();
}
```

## `useNetworkStatus`

Read-only connectivity hook (`online`, `type`) that listens to native connectivity callbacks or browser `online`/`offline` events (`Web = Yes`, accepts `{ webFallback?: boolean }`).

| Property | Type | Description |
|----------|------|-------------|
| `online` | `boolean` | Current connectivity status |
| `type` | `string \| null` | Connection type (`"wifi"`, `"cellular"`, etc. on native; `null` on web) |
| `error` | `string \| null` | Failure message (**plain string**, not `CatalystError`, until `2.0`) |
| `isWeb` / `isNative` / `webFallback*` | `boolean / fn` | Environment and web fallback control |

```javascript
import { useNetworkStatus } from "catalyst-core/hooks";

function OfflineBanner() {
  const { online, type } = useNetworkStatus();
  if (online) return null;
  return <div>Offline{type ? ` (${type})` : ""}</div>;
}
```

## `useSafeArea`

Read-only hook returning `{ top, right, bottom, left }` safe-area insets in CSS pixels. Values are `0` when `WEBVIEW_CONFIG.edgeToEdge.enabled` is off or during SSR. On web, reads CSS custom properties `--sat`/`--sar`/`--sab`/`--sal` and `env(safe-area-inset-*)` (`Web = Yes`, accepts `{ webFallback?: boolean }`). Omit `error` entirely (`useSafeArea` has no `error` key).

```javascript
import { useSafeArea } from "catalyst-core/hooks";

function SafeContainer({ children }) {
  const { top, bottom } = useSafeArea();
  return <main style={{ paddingTop: top, paddingBottom: bottom }}>{children}</main>;
}
```

## `useHapticFeedback`

Single-action hook (`execute` / aliases `trigger`, `triggerHaptic`) with semantic shortcuts (`light`, `medium`, `heavy`, `success`, `warning`, `errorHaptic`, `selection`, `impact`). Accepts `{ webFallback?: boolean }`.

- **Platform support**: `iOS = Yes`, `Android = Yes`, **`Web = Partial`** — falls back to `navigator.vibrate(...)` with pattern arrays when available (`isSupported` is `false` in browsers without `navigator.vibrate`).
- **Promise exception**: When `isSupported` is `true`, `execute()` returns a `Promise` resolving to the native status string (on native) or `boolean` (on web); when unsupported, it sets `FEATURE_UNSUPPORTED` on `error` and returns `undefined`.

| Property | Type | Description |
|----------|------|-------------|
| `execute` / `trigger` / `triggerHaptic` | `(type?, options?) => Promise \| undefined` | Trigger haptic feedback (`"light"` default) |
| `light` / `medium` / `heavy` / `success` / `warning` / `errorHaptic` / `selection` / `impact` | `() => Promise \| undefined` | Preset feedback shortcuts |
| `isSupported` / `isAvailable` | `boolean` | Whether haptics/vibration are supported on this device/browser |
| `capabilities` / `availableTypes` / `HAPTIC_TYPES` | `object / string[]` | Platform capability metadata |
| `data` / `loading` / `progress` / `error` / `clear` / `clearError` | `HookState` | Standard single-action state keys |
| `isWeb` / `isNative` / `webFallback*` | `boolean / fn` | Environment and web fallback control |

```javascript
import { useHapticFeedback } from "catalyst-core/hooks";

function HapticButton() {
  const { medium, isSupported } = useHapticFeedback();
  return <button onClick={() => medium()} disabled={!isSupported}>Tap</button>;
}
```

## `requestHapticFeedback`

Standalone SSR-safe imperative helper exported from `"catalyst-core/hooks"`. Defaults to `"light"`, returns `Promise<string | null>` (`null` during SSR), rejects if native bridge is unavailable, and attaches the bridge itself if it is not attached yet, so `WebBridge.init()` is not required. (Differs from `WebBridge.requestHapticFeedback`, which defaults to `"VIRTUAL_KEY"` and resolves a parsed object.)

```javascript
import { requestHapticFeedback } from "catalyst-core/hooks";

async function vibrateOnce() {
  await requestHapticFeedback("success");
}
```

## `useNativeTransition`

Multi-action navigation transition hook (`navigate`, `cancelTransition`, no `execute`, no `error`). Snapshots the viewport natively (or renders a CSS overlay on `document.body` on web) before transitioning routes. Failures self-heal to plain navigation.

| Property | Type | Description |
|----------|------|-------------|
| `navigate` | `(to, options?) => void` | Navigate with `type` (`"slide" \| "fade"`), `direction` (`"left" \| "right" \| "up" \| "down"`), `duration` (`300`), `timeout` (`max(duration * 3, 800)`), `replace`, `state` |
| `cancelTransition` | `() => void` | Best-effort cancel of an active transition |
| `loading` | `boolean` | Transition currently running (`transitioning` deprecated alias) |
| `isNative` / `isWeb` | `boolean` | Runtime environment flags |

```javascript
import { useNativeTransition } from "catalyst-core/hooks";

function ProductLink({ id }) {
  const { navigate, loading } = useNativeTransition({ type: "slide", direction: "left" });
  return <button onClick={() => navigate(`/product/${id}`)} disabled={loading}>Open</button>;
}
```

## `useDataProtection`

Multi-action hook (`setScreenSecure`, `clearWebData`, no `execute`) that accepts `{ webFallback?: boolean }`.

- **Platform support**: `iOS = Yes`, `Android = Yes`, **`Web = Partial`**:
  - On native: `setScreenSecure(true)` blocks screenshots/app-switcher previews natively; `clearWebData()` clears native WebView cookies/storage, native HTTP asset cache, and offline route snapshots.
  - On web fallback: `setScreenSecure(true)` toggles a blackout overlay when `document.hidden` fires on `visibilitychange` (cannot stop OS screenshots); `clearWebData()` clears `localStorage`, `sessionStorage`, script-accessible document cookies (not `HttpOnly` session cookies), and IndexedDB databases without calling any backend logout endpoint.

| Property | Type | Description |
|----------|------|-------------|
| `screenSecure` | `boolean` | Current screen-protection state |
| `setScreenSecure` | `(enable: boolean) => void` | Toggle screen protection |
| `clearWebData` | `() => void \| Promise<void>` | Wipe stored web data (and native asset + offline caches on native) |
| `data` / `loading` / `progress` / `error` / `clear` / `clearError` | `HookState` | Standard state and reset helpers |
| `isWeb` / `isNative` / `webFallback*` | `boolean / fn` | Environment and web fallback control |

```javascript
import { useDataProtection } from "catalyst-core/hooks";

function PrivacyControls() {
  const { screenSecure, setScreenSecure, clearWebData } = useDataProtection();
  const handleSignOut = async () => {
    await fetch("/api/logout", { method: "POST" });
    await clearWebData();
  };
  return (
    <div>
      <button onClick={() => setScreenSecure(!screenSecure)}>
        {screenSecure ? "Disable Screen Shield" : "Enable Screen Shield"}
      </button>
      <button onClick={handleSignOut}>Sign Out &amp; Wipe Data</button>
    </div>
  );
}
```

## `useContacts` (`catalyst-contacts`)

Reads the phone's contacts. It lives in its own package, so that only apps that need contacts ask for the permission:

```bash
npm install catalyst-contacts
```

```json title="config/config.json"
{
  "WEBVIEW_CONFIG": {
    "plugins": { "contacts": true },
    "contacts": { "usageDescription": "We use your contacts to show who your meetings are with" }
  }
}
```

`pick()` opens the system contact picker and needs no permission. `readAll()` asks for the permission and returns every contact. Rebuild the native apps after enabling it. See the [package README](https://github.com/tata1mg/catalyst-core/blob/main/packages/catalyst-contacts/README.md) for the contact shape and the permission states.

## Plugin Bridge

`catalyst-core/PluginBridge` is the web side of the native plugins. App code normally uses a hook; a package that ships its own plugin uses the bridge to reach it.

| Method | Description |
|--------|-------------|
| `init()` | Attaches the bridge in the browser. Call it before `emit` or `register`; safe to repeat. |
| `hasCommand({ pluginId, command })` | Whether the installed app contains the plugin and command. `false` in a browser and during a server render. |
| `emit({ pluginId, command, data })` | Sends a command and returns its request id. |
| `register({ pluginId, eventName, command, handler })` | Calls `handler(payload, meta)` for each callback and returns a function that removes it. `meta.requestId` is the id `emit` returned. |

A package ships plugins by naming their directory in its `package.json` with `"catalyst": { "plugins": "plugins" }`. Each subdirectory holds a `manifest.json` and the `android` and `ios` sources. The app lists the package in `dependencies` and turns each plugin on in `WEBVIEW_CONFIG.plugins`.
