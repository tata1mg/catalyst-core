---
title: "Add Express Middleware to Catalyst"
sidebar_label: "Adding Express Middlewares"
description: "Add custom Express middleware to a Catalyst server in server/server.js, with examples for static files, headers, request logging and authentication."
slug: adding-express-middlewares
id: adding-express-middlewares
---

# Adding Express Middlewares

Catalyst uses Express.js under the hood, allowing you to add custom middlewares in `server/server.js`.

The examples below use the ESM server contract in current Catalyst versions. Legacy `0.2.x` applications may
retain CommonJS imports until they upgrade.

## Basic Setup

Export an `addMiddlewares` function that receives the Express app instance:

```javascript title="server/server.js"
import express from "express";
import path from "path";
import expressStaticGzip from "express-static-gzip";

export function addMiddlewares(app) {
  if (process.env.NODE_ENV === "production") {
    app.use(
      `${process.env.PUBLIC_STATIC_ASSET_PATH}/client`,
      expressStaticGzip(
        path.join(__dirname, `../${process.env.BUILD_OUTPUT_PATH}/client`),
        {
          enableBrotli: true,
          orderPreference: ["br", "gz"],
          serveStatic: { maxAge: "1y", etag: true },
        }
      )
    );
  }

  app.use("/favicon.ico", express.static(path.join(__dirname, "../public/favicon.ico")));
}
```

## Examples

### Serving Static Files

```javascript title="server/server.js"
import express from "express";
import path from "path";

export function addMiddlewares(app) {
  app.use("/assets", express.static(path.join(__dirname, "../src/static")));
  app.use("/favicon.ico", express.static(path.join(__dirname, "../public/favicon.ico")));
}
```

### Adding Custom Headers

```javascript title="server/server.js"
export function addMiddlewares(app) {
  app.use((req, res, next) => {
    res.setHeader("X-Custom-Header", "value");
    next();
  });
}
```

### Request Logging

```javascript title="server/server.js"
import morgan from "morgan";

export function addMiddlewares(app) {
  app.use(morgan("combined"));
}
```

### Authentication Middleware

```javascript title="server/server.js"
export function addMiddlewares(app) {
  app.use((req, res, next) => {
    const token = req.headers.authorization;
    if (token) {
      req.user = verifyToken(token);
    }
    next();
  });
}
```

## Middleware Order and CSP Nonces

Middlewares execute in the order they are added. Because `catalyst start` and `catalyst serve` run with the process working directory set inside `node_modules/catalyst-core`, resolve app-relative folders with `path.join(__dirname, "../...")` rather than `"./public"`. Catalyst injects `__dirname` and `__filename` into your server files, so you can use them even though the project is ESM:

```javascript title="server/server.js"
import express from "express";
import path from "path";
import morgan from "morgan";

export function addMiddlewares(app) {
  // 1. Logging (runs first)
  app.use(morgan("combined"));

  // 2. Static files (resolve from project root, not process.cwd())
  app.use("/assets", express.static(path.join(__dirname, "../public")));

  // 3. CSP header reading Catalyst's per-request nonce when CSP_NONCE_ENABLE is true
  app.use((req, res, next) => {
    if (res.locals.cspNonce) {
      res.setHeader(
        "Content-Security-Policy",
        `script-src 'self' 'nonce-${res.locals.cspNonce}'`
      );
    }
    next();
  });
}
```

When `CSP_NONCE_ENABLE` is `true`, Catalyst populates `res.locals.cspNonce` before `addMiddlewares(app)` runs so your header middleware can read it (see [Security](/content/Best%20Practices/security)).
