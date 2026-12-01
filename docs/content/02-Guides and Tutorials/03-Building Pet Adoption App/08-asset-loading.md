---
title: "Serve Static Images and Assets"
sidebar_label: "Asset Loading"
description: "Serve static images in a Catalyst app by adding an assets directory and configuring static file serving in server/server.js."
slug: asset-loading
id: asset-loading
sidebar_position: 8
---

# Asset Loading

Serve static images and assets from your application.

---

## Create the Assets Directory

Create a directory for images:

```
src/static/images/
```

Add your logo image (e.g., `dog-logo.png`) to this directory.

---

## Configure Static Asset Serving

Update `server/server.js` to serve static files:

```javascript title="server/server.js"
import express from "express";
import path from "path";

export function addMiddlewares(app) {
  // ...keep the middlewares the template already registers, then add:
  app.use("/assets", express.static(path.join(__dirname, "../src/static/images")));
}
```

---

## Usage

Reference assets using the `/assets/` path:

```jsx
<img src="/assets/dog-logo.png" alt="Logo" />
```

The logo now displays in the header component.

Next, we'll add custom fonts.