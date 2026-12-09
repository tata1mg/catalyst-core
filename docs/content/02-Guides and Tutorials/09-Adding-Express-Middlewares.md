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

## Middleware Order

Middlewares execute in the order they are added. Catalyst calls `addMiddlewares` after its own body, cookie and CSP-nonce middlewares and before it serves built assets and renders pages, so everything you add here runs before the page render. `req.cookies` and `req.body` (JSON) are already parsed. Place authentication and logging middlewares first.

The server process does not run from your app folder, so build file paths from `__dirname` (Catalyst defines it in `server/server.js`) rather than relative paths such as `"./public"`. `authMiddleware` and `headerMiddleware` below stand for your own functions.

```javascript title="server/server.js"
import express from "express";
import path from "path";
import morgan from "morgan";

export function addMiddlewares(app) {
  // 1. Logging (runs first)
  app.use(morgan("combined"));

  // 2. Static files
  app.use("/static", express.static(path.join(__dirname, "../public")));

  // 3. Authentication
  app.use(authMiddleware);

  // 4. Custom headers
  app.use(headerMiddleware);
}
```
