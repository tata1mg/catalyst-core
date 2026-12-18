---
title: "Serve Static Images and Assets"
sidebar_label: "Asset Loading"
description: "Serve static images in the Catalyst pet adoption tutorial via express.static in server/server.js or Vite source imports."
slug: asset-loading
id: asset-loading
sidebar_position: 8
---

# Asset Loading

Catalyst offers two ways to load images in components: importing assets directly from source (fingerprinted and bundled by Vite) or mounting a static directory via Express middleware for stable URLs. In this step, we configure Express static serving in `server/server.js`.

## 1. Create the Images Directory

Create `src/static/images/` and add your logo file (for example `dog-logo.png`).

## 2. Mount Static Serving in `server/server.js`

Update `addMiddlewares` in `server/server.js` using `__dirname` (Catalyst imports `server/server.js` directly from `<project>/server/` via its ESM loader, which injects `__dirname` for both dev and production; if your production deployment omits `src/` and ships only `build/`, `public/`, `server/`, and `config/`, place static images under `public/images/` and mount `path.join(__dirname, "../public/images")` instead, keeping `PUBLIC_STATIC_ASSET_PATH` separate from `"/images"`):

```javascript title="server/server.js"
import express from "express";
import path from "path";

export function addMiddlewares(app) {
  app.use("/images", express.static(path.join(__dirname, "../src/static/images")));
}
```

## 3. Render in Header Component

Reference the mounted path inside JSX:

```jsx title="src/js/containers/Header/Header.js"
export function BrandLogo() {
  return <img src="/images/dog-logo.png" alt="Pet Adoption Logo" width="48" height="48" />;
}
```

For production optimization tips (fingerprinted Vite `import logo from "./logo.png"` vs `public/` files vs CDN hosts), see [Assets Best Practices](/content/14-Best%20Practices/05-Assets.md). Next, let's configure custom typography.
