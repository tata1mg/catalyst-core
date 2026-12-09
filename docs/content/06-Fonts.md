---
title: "Local and Google Fonts with SSR"
sidebar_label: "Fonts"
slug: fonts
id: fonts
description: "Load local fonts and Google Fonts in a Catalyst SSR app: define @font-face, serve font files, and add font tags in server/document.js."
---

# Fonts

Catalyst supports both local fonts and Google Fonts.

---

## Local Fonts

The simplest approach, and the one the scaffold uses, is to keep font files next to the stylesheet that declares them and reference them with a relative `url()`. Vite bundles and fingerprints them, and serves them from the built assets in production, so no server route is needed.

### 1. Add Font Files

```
src/js/containers/Home/
├── Home.scss
└── fonts/
    ├── inter.woff2
    └── jetbrains-mono.woff2
```

### 2. Define @font-face

```scss title="src/js/containers/Home/Home.scss"
@font-face {
  font-family: "Inter Catalyst";
  src: url("./fonts/inter.woff2") format("woff2");
  font-weight: 100 900;
  font-display: swap;
}
```

### 3. Use in CSS

```css
body {
  font-family: "Inter Catalyst", sans-serif;
}
```

### Alternative: serve fonts from a static route

If you prefer to keep fonts outside the bundle (for example to share them with non-Catalyst pages), place them in `src/static/fonts`, reference them by absolute URL, and serve them yourself from `addMiddlewares`. This is a hand-rolled setup; Catalyst does not serve `src/static/fonts` by default.

Every SCSS file also gets two variables built from `config/config.json`: `$font_url` is `PUBLIC_STATIC_ASSET_URL` + `PUBLIC_STATIC_ASSET_PATH` + `fonts/`, and `$url_for` is the same with `images/`. You can use them to build absolute font and image URLs, as in `url("#{$font_url}Poppins-Regular.woff2")`, when those files are served at that address.

```scss title="src/static/css/base/index.scss"
@font-face {
  font-family: "Poppins";
  font-style: normal;
  font-weight: 400;
  font-display: swap;
  src: url("/assets/fonts/Poppins-Regular.woff2") format("woff2");
}
```

```javascript title="server/server.js"
import express from "express";
import path from "path";

export function addMiddlewares(app) {
  app.use("/assets/fonts", express.static(path.join(__dirname, "../src/static/fonts")));
}
```

---

## Third-Party Fonts

Third-party hosted fonts such as Google Fonts, Adobe Fonts, or any CDN-hosted font should be added in `server/document.js` so they are included in the HTML document for every page.

### 1. Add Font Tags in the Document

For Google Fonts, add `preconnect` and the stylesheet link inside `Head`:

```jsx title="server/document.js"
import { Head, Body } from "catalyst-core";

function Document(props) {
  return (
    <html lang="en">
      <Head {...props}>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </Head>
      <Body {...props} />
    </html>
  );
}

export default Document;
```

For other providers, add their recommended `<link>` or `<script>` tags in the same place inside `Head`.

### 2. Use the Font in CSS

```css
body {
  font-family: "Inter", sans-serif;
}
```

### 3. Notes

- Use `preconnect` when the provider recommends it to reduce font loading latency.
- Prefer provider-hosted CSS links over `@import` inside your stylesheet.
- Keep a fallback stack such as `sans-serif` or `serif` in case the remote font fails to load.

---

## Performance Tips

1. **Use `font-display: swap`** — Prevents invisible text during font loading
2. **Subset fonts** — Include only characters you need
3. **Preconnect** — Add `rel="preconnect"` for external font hosts
4. **Prefer WOFF2** — Smallest file size with wide browser support
