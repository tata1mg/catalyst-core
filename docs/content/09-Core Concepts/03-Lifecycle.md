---
title: "Universal App Cache Layers Explained"
sidebar_label: "Universal App Cache Management"
description: "Overview of cache layers in Catalyst universal apps: route data, static assets, WebView storage, native asset cache, and offline.html."
slug: universal-app-cache-management
id: universal-app-cache-management
---

# Universal App Cache Management

Universal apps maintain distinct cache layers across JavaScript, browser WebViews, and native code. Understanding which layer owns each resource prevents stale UI and unintended network bypasses.

## Cache Layers

1. **Route Data Cache** (`RouterDataProvider`, `serverFetcher`/`clientFetcher` in memory).
2. **Bundled Static Assets** (`build/client/assets/`, served by Express with `maxAge: 1y` and `.br`/`.gz` compression).
3. **WebView Storage** (`localStorage`, `sessionStorage`, cookies, IndexedDB).
4. **Native Asset & Offline Caches** (`WebCacheManager` on Android, `CacheManager` on iOS, plus `OfflineCacheService`).

For exact iOS vs Android freshness windows, disk caps, `cachePattern` syntax, and conditional revalidation rules, see [Cache Management](/content/02-Guides%20and%20Tutorials/02-First%20Universal%20App/05-Cache-Management.md).

## Offline Fallback & Recovery

- Keep a self-contained `public/offline.html` with a `catalyst://retry` trigger (bundled directly into native assets during `catalyst buildApp`).
- When users sign out or reset app state, call `useDataProtection().clearWebData()` to clear WebView storage **together with** both Android/iOS native asset caches and offline route snapshots (`CustomWebview.kt`, `BridgeCommandHandler.swift`). Because in-flight background snapshot downloads are not cancelled (and iOS cache removal completes asynchronously on its barrier queue), avoid enabling `offline: true` on authenticated routes and invalidate server sessions separately on sign-out.

## Related Docs

- [Cache Management (Android & iOS Windows)](/content/02-Guides%20and%20Tutorials/02-First%20Universal%20App/05-Cache-Management.md)
- [Offline Support](/content/02-Guides%20and%20Tutorials/02-First%20Universal%20App/04-Offline-Support.md)
- [Universal App Configuration](/content/02-Guides%20and%20Tutorials/02-First%20Universal%20App/03-Configuration.mdx)
