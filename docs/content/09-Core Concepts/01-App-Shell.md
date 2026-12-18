---
title: "Catalyst App Shell: Document, App & Hydration"
sidebar_label: "App Shell"
description: "How the Catalyst App Shell works: src/js/containers/App/index.js, serverSideFunction, runInParallel, server/document.js, and hydrationReady()."
slug: app-shell
id: app-shell
---

# Catalyst App Shell

Catalyst separates the persistent React shell (`src/js/containers/App/index.js`), the outer HTML document shell (`server/document.js`), and client hydration (`client/index.js`). Understanding how those three files fit together avoids duplicated fetches and broken hydration.

```text
HTTP Request -> server/document.js (<Head /> + <Body />)
                   └─ RouterDataProvider -> App (App.serverSideFunction + <Outlet />)
                                              └─ Matched Route (serverFetcher + MetaTag)
Client Load  -> hydrationReady() -> hydrateRoot(#app, <RouterProvider />)
```

## 1. Persistent React Shell (`src/js/containers/App/index.js`)

The `App` container wraps every route rendered inside React Router's `<Outlet />` (`packages/create-catalyst-app/templates/redux-js/src/js/containers/App/index.js`):

- Holds global UI chrome (navigation header, footer, toast container, error boundaries) that stays mounted across client-side navigations.
- Can define a static `App.serverSideFunction` executed on every SSR request **before** (or concurrently via `runInParallel`) the matched route's `serverFetcher`.

```jsx title="src/js/containers/App/index.js"
import React from "react";
import { Outlet } from "react-router";

const App = () => (
  <div className="app-shell">
    <Outlet />
  </div>
);

App.serverSideFunction = ({ store, req, runInParallel }) => {
  // Run global bootstrap data fetches in parallel with the active route's serverFetcher
  return runInParallel(loadSessionUser(req, store));
};

export default App;
```

For hook execution order around `App.serverSideFunction` (`onRouteMatch`, `onAppServerSideSuccess`, `onAppServerSideError`), see [SSR Lifecycle](/content/11-API%20Reference/04-SSR-Lifecycle.md).

## 2. Outer HTML Document (`server/document.js`)

`server/document.js` renders the `<html>`, `<Head {...props} />`, and `<Body {...props} />` shell returned by Node SSR (`packages/catalyst-core/src/server/renderer/document/`). Keep custom static tags here lightweight and pass `props.nonce` to custom inline `<script>` elements when `CSP_NONCE_ENABLE` is `true` (see [Customising Shell](/content/02-Guides%20and%20Tutorials/10-Customising-Shell.md)).

## 3. Client Hydration (`client/index.js` & `hydrationReady`)

In `client/index.js`, wait for `hydrationReady()` from `"catalyst-core"` before calling `hydrateRoot` with `RouterProvider` from `"react-router/dom"` so split chunks rendered during SSR finish loading before hydration begins.

## Related Docs

- [SSR Lifecycle Hooks](/content/11-API%20Reference/04-SSR-Lifecycle.md)
- [Customising Shell](/content/02-Guides%20and%20Tutorials/10-Customising-Shell.md)
- [Data Fetching](/content/data-fetching)
