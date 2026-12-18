---
title: "Offline Support for Universal Apps"
sidebar_label: "Offline Support"
description: "Configure offline support in Catalyst universal and web apps: public/offline.html, catalyst://retry, useNetworkStatus, OFFLINE_SNAPSHOTS_ENABLE, clearWebData."
---

# Offline Support

Catalyst supports offline resilience at two levels: **native shell fallback (`public/offline.html`)** plus route-level native offline snapshots (`offline: true`), and **web service worker snapshots (`catalyst-sw.js`)**.

## Native Offline Fallback (`public/offline.html`)

- Add a lightweight, self-contained `public/offline.html` (avoid external network requests).
- Include a Retry link pointing to `catalyst://retry`: both Android and iOS intercept `catalyst://retry`, check connectivity, and reload the last intended URL once online.
- During `catalyst buildApp`, Catalyst copies `public/offline.html` into Android/iOS assets and displays it automatically if launch connectivity is unavailable.

## Route Offline Snapshots (`offline: true` & `OFFLINE_SNAPSHOTS_ENABLE`)

- On native shells, marking routes with `offline: true` caches rendered route HTML and same-origin GET subresources natively so previously visited offline routes stay readable (`OfflineCacheService`).
- On the web, `catalyst build` generates `catalyst-sw.js` and `catalyst-offline-manifest.json` (`OFFLINE_SNAPSHOTS_ENABLE` is `true` by default). Service workers do not run under `catalyst start`; verify with `catalyst build && catalyst serve`.
- Set `"OFFLINE_SNAPSHOTS_ENABLE": false` in `config/config.json` if your app ships its own service worker at `/` scope.

## Clearing Cached Offline Data (`clearWebData`)

When users sign out or reset app state, call `useDataProtection().clearWebData()` (`catalyst-core/hooks`). On both Android (`CustomWebview.kt`) and iOS (`BridgeCommandHandler.swift`), `clearWebData` clears WebView cookies/storage along with the native HTTP asset cache and stored offline route snapshots. Note that `OfflineCacheService.clearAll()` wipes stored files on disk without cancelling in-flight background snapshot downloads started before sign-out, so avoid marking authenticated or user-specific routes with `offline: true`.

## Live Connectivity Hook (`useNetworkStatus`)

Use `useNetworkStatus()` from `"catalyst-core/hooks"` to display in-app offline banners or pause live requests while offline:

```jsx
import { useNetworkStatus } from "catalyst-core/hooks";

export function ConnectivityBanner() {
  const { online, type } = useNetworkStatus();
  if (online) return null;
  return <div>Offline{type ? ` (${type})` : ""}. Reconnect and tap Retry.</div>;
}
```

## Quick Verification

1. With `public/offline.html` present, launch a universal app in airplane mode: the bundled offline screen appears immediately.
2. Restore connectivity and trigger `catalyst://retry`: the last requested route loads cleanly.
3. Log `useNetworkStatus()` while toggling network state to verify `online` and `type` updates.
