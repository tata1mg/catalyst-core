---
title: "Asset Best Practices: Public, Bundled, Native"
sidebar_label: "Assets"
description: "Choose where assets live in Catalyst: public files served as-is, bundled app assets, and native-only assets, to avoid broken URLs and bloat."
slug: Assets
id: Assets
---

# Assets

Asset handling in Catalyst works best when you separate three concerns clearly: public files, bundled app assets, and native-only assets. Mixing them leads to broken URLs, unnecessary bundle weight, and release-time surprises.

## Use The Right Asset Location

### `public/`

Use `public/` for files that must be served as-is:

- `favicon.ico`
- `manifest.json`
- `robots.txt`
- static share images
- `offline.html` for native offline fallback

```text
public/
├── favicon.ico
├── manifest.json
├── robots.txt
└── images/
    └── logo.png
```

In development, `public/` is served at the root path. In production, Catalyst serves built client assets under `build/client/assets` and offline files by default, so extra `public/` folders need an `express.static` mount in `addMiddlewares` (`server/server.js`):

```javascript title="server/server.js"
import express from "express";
import path from "path";

export function addMiddlewares(app) {
  app.use("/images", express.static(path.join(__dirname, "../public/images")));
}
```

Once mounted, reference them from JSX or your document shell:

```jsx
function BrandAssets() {
  return (
    <>
      <img src="/images/logo.png" alt="Logo" />
      <link rel="icon" href="/favicon.ico" />
    </>
  );
}
```

### Imported assets in app code

Import assets from source when they are part of the application UI so Vite fingerprints and bundles them:

```jsx title="src/js/containers/Header/Header.js"
import logo from "./logo.png";

function Header() {
  return <img src={logo} alt="Logo" />;
}
```

A fresh app defines only the aliases `@api`, `@containers`, `@server`, `@config`, `@css` and `@routes` (plus `@store` in Redux templates). Add custom aliases to `_moduleAliases` in `package.json`.

### Native assets

Universal app assets discovered from the filesystem during native builds (no extra config keys needed):

- app icons in `public/android/appIcons/` and `public/ios/appIcons/` (use the single 1024x1024 `public/icon.png` if targeting iPad via `WEBVIEW_CONFIG.ios.deviceFamily`)
- splash images in `public/android/splashscreen.*` and `public/ios/splashscreen.*`, and optional `public/splashscreen.html`
- notification icons in `public/notification-icon.*` and `public/notification-large.*`
- offline fallback page at `public/offline.html`

## Configure Asset Delivery Correctly

```json title="config/config.json"
{
  "PUBLIC_STATIC_ASSET_URL": "https://cdn.example.com",
  "PUBLIC_STATIC_ASSET_PATH": "/assets/"
}
```

If `PUBLIC_STATIC_ASSET_URL` is wrong, SSR HTML loads while scripts, CSS, and hashed images fail to resolve.

## Caching Guidance

- Fingerprinted bundled assets can use long-lived immutable CDN caching (`max-age=31536000, immutable`).
- For universal apps, configure `WEBVIEW_CONFIG.android.cachePattern` / `WEBVIEW_CONFIG.ios.cachePattern` intentionally rather than wildcarding API endpoints.
- Test `public/offline.html` natively without connectivity.
