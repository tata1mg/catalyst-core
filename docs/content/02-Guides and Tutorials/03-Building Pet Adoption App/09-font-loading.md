---
title: "Load Google Fonts in Catalyst"
sidebar_label: "Font Loading"
description: "Load custom Google Fonts in the Catalyst pet adoption tutorial via preconnect links and stylesheet tags in server/document.js and CSS."
slug: font-loading
id: font-loading
sidebar_position: 9
---

# Font Loading

Adding web fonts in `server/document.js` ensures the browser discovers `preconnect` hints and font stylesheets immediately in the initial SSR `<head>`.

## 1. Add Font Links to `server/document.js`

Keep `<Head {...props} />` and `<Body {...props} />` from `"catalyst-core"`, and place custom `<link>` elements inside `<Head>`:

```jsx title="server/document.js"
import React from "react";
import { Head, Body } from "catalyst-core";

function Document(props) {
  return (
    <html lang="en">
      <Head {...props}>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;700&display=swap"
          rel="stylesheet"
        />
      </Head>
      <Body {...props} />
    </html>
  );
}

export default Document;
```

## 2. Apply the Font in Global Styles

Include `Poppins` in your stylesheet (`src/static/css/base/pet-styles.css`) with clean system fallbacks while the font swaps in (`display=swap`):

```css title="src/static/css/base/pet-styles.css"
body {
  font-family: "Poppins", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
}
```

Next, we'll add route-based code splitting with `split()`.
