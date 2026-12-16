---
title: "Asset Caching in Catalyst Web and Native Apps"
sidebar_label: "Caching of Assets in Catalyst"
description: "How Catalyst caches web and native assets: build/client/assets/ CDN headers on web and opt-in cachePattern rules in universal apps."
slug: caching-of-assets-in-catalyst
id: caching-of-assets-in-catalyst
---

# Caching of Assets in Catalyst

Catalyst separates web HTTP asset caching from native WebView interception so both environments stay fast without stale releases.

## Web Build Layer

`catalyst build` emits hashed client bundles under `build/client/assets/` (with pre-compressed `.br` and `.gz` variants served in production with a 1-year `maxAge`, `etag`, and `lastModified` by `expressServer.ts`) and compiles the SSR renderer under `build/server/`:

- Set `PUBLIC_STATIC_ASSET_URL` to your CDN or public origin in `config/config.json`.
- Set `PUBLIC_STATIC_ASSET_PATH` (default `"/assets/"`) to control the Express asset mount prefix.
- Avoid `max-age` caching on SSR HTML responses or `catalyst-offline-manifest.json` (`no-store`).

## Native Opt-In Layer (`cachePattern` & `offline: true`)

```json title="config/config.json"
{
  "WEBVIEW_CONFIG": {
    "android": {
      "cachePattern": "*.css,*.js,*.png"
    },
    "ios": {
      "cachePattern": ["*.css", "*.js", "*.png"]
    }
  }
}
```

- **Global asset pattern (`cachePattern`)**: Android reads a comma-separated string; iOS reads a string array (a single string on iOS is treated as one literal pattern, not comma-split).
- **Per-route offline caching (`offline: true`)**: Automatically caches eligible same-origin `GET` document subresources while excluding dynamic API and HTML calls where native can identify them (via `apiBaseUrl`, `Sec-Fetch-Dest`, `Accept`/`Content-Type`, or non-asset URL extensions).
- **Full platform specs**: See [Cache Management](/content/02-Guides%20and%20Tutorials/02-First%20Universal%20App/05-Cache-Management.md) for Android `WEBVIEW_CONFIG.cache.*` tuning, iOS 60s/300s `URLCache` windows, and `buildOptimisation` rules.

## Related Docs

- [Cache Management](/content/02-Guides%20and%20Tutorials/02-First%20Universal%20App/05-Cache-Management.md)
- [Universal App Cache Management](/content/09-Core%20Concepts/03-Lifecycle.md)
- [Assets Best Practices](/content/14-Best%20Practices/05-Assets.md)
