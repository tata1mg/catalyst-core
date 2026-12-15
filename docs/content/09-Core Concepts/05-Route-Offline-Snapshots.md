---
title: "Route Offline Snapshots for SSR Pages"
sidebar_label: "Route Offline Snapshots"
description: "Cache rendered SSR HTML for selected Catalyst routes and serve them when the server or network is unavailable, then hydrate with cached assets."
slug: route-offline-snapshots
id: route-offline-snapshots
---

# Route Offline Snapshots

Catalyst can cache SSR HTML snapshots for selected routes. After a successful online visit to an
eligible SSR route, Catalyst stores the rendered HTML for that exact URL. If the same URL is opened
later while the server or network is unavailable, Catalyst can serve the cached HTML and hydrate the
page with cached runtime assets.

API responses and non-GET requests are not cached by route offline snapshots.

## Developer API

Enable route snapshots through route config:

```javascript
{
  path: "/home",
  component: Home,
  offline: true,
}
```

`offline: true` applies to that route and its child URL subtree. Index routes are exact-match only,
so a root index route caches `/` without making every URL eligible. Snapshots are stored by exact
visited URL, so `/home`, `/home?tab=a`, and `/home/settings` are separate cached documents.

Route eligibility is matched by path. Query strings are ignored for route eligibility, but they are
kept in the snapshot cache key.

Examples:

```javascript
{ path: "/home", offline: true }
// eligible: /home, /home/settings, /home?tab=a

{ path: "/account", children: [{ path: "", offline: true }] }
// eligible: /account
// not eligible: /account/settings

{ path: "/", index: true, offline: true }
// eligible: /
// not every app route
```

## Build Output

Catalyst production builds generate Catalyst-owned offline runtime files at the build root:

- `catalyst-offline-manifest.json`
- `catalyst-sw.js`

`catalyst-sw.js` is written only when at least one route is flagged `offline: true`. Both files are
skipped when `OFFLINE_SNAPSHOTS_ENABLE` is `false`; see the `OFFLINE_SNAPSHOTS_ENABLE` note below.

If the app provides `public/offline.html`, Catalyst copies it to `<BUILD_OUTPUT_PATH>/offline.html` and
uses it as the fallback when an eligible route has not been visited online yet.

The manifest contains:

- schema version;
- build id;
- offline route patterns and match regexes.

The same data is written into `catalyst-sw.js`, so the service worker does not fetch the manifest.
Native apps read the manifest file.

The build id namespaces caches by `origin + buildId`, so new builds naturally create a fresh cache
space while older snapshots can remain as last-known-good data until cleanup.

## Turning It Off

Route offline snapshots need no config key: flagging a route `offline: true` turns them on. An app
with no flagged route gets no service worker. An app that ships its own service worker at scope `/`
should turn them off, because two workers cannot share a scope and the last one registered wins:

```json title="config/config.json"
{
  "OFFLINE_SNAPSHOTS_ENABLE": false
}
```

With the key set to `false`, the build skips `catalyst-offline-manifest.json` and `catalyst-sw.js`,
and the browser client never registers the worker. `offline` flags on routes are then ignored.

When a build has no flagged route, or the key is `false`, the browser client removes a Catalyst
service worker and its caches left by an earlier build. This happens on the user's next page load.
A service worker of the app's own is left alone.

## Web Runtime

The browser client registers `/catalyst-sw.js` only in production web builds that have at least one
route flagged `offline: true`, and not inside native WebViews.

Use `npm run build` followed by `npm run serve` when testing this behavior. `npm run start` is the
Vite development path: it neither generates a fresh production manifest nor registers the service
worker. After changing `offline` route metadata, rebuild before testing and visit the exact route
online once so its SSR document and assets can be cached.

The service worker:

- uses a network-first strategy for eligible route navigations;
- stores successful `text/html` SSR responses by exact URL;
- returns an exact cached route snapshot only when the navigation fetch fails;
- caches the build's own JS, CSS, font, and image files on demand, meaning requests under
  `PUBLIC_STATIC_ASSET_URL` + `PUBLIC_STATIC_ASSET_PATH`;
- leaves every other request to the network, including third-party scripts and images from other
  origins, so those do not appear in an offline snapshot;
- keeps serving the page when browser storage is full, without storing it;
- deletes old Catalyst build caches on service worker activation;
- falls back to `/offline.html` when no route snapshot exists;
- ignores non-GET requests.

## Native Runtime

Android and iOS use native offline cache services instead of the web service worker.

Native request interception:

- refreshes the manifest while online;
- treats main-frame GET document requests under offline route subtrees as snapshot eligible;
- lets the original online WebView navigation continue normally;
- stores successful `text/html` snapshots by exact URL in the background;
- skips background snapshot refresh when the existing snapshot is still fresh;
- sends `X-Catalyst-Offline-Snapshot-Fetch: 1` on native background snapshot fetches;
- serves a cached snapshot when the same URL is requested offline;
- lets API requests and non-GET requests pass through uncached;
- keeps existing `cachePattern` behavior as a global/manual native cache policy;
- adds same-origin GET subresources requested by an active offline route to the native asset cache
  path, while still excluding API and document/data responses where native can identify them.

Use `cachePattern` for cross-origin/CDN assets or custom asset endpoints that native cannot safely
identify as route subresources.

Offline app launch and notification navigation first try a cached route snapshot. If no snapshot is
available, Catalyst falls back to bundled `public/offline.html`.

## Online Recovery

Route snapshots do not replace normal online loading. When the device or browser is online again,
future route reloads, retry actions, and navigations use the network first and refresh the cached
snapshot after a successful response.

If the user is already viewing the bundled offline fallback page, Catalyst does not automatically
reload the page on connectivity recovery. The user must retry, reload, or navigate again for the
online route to load. This avoids unexpectedly replacing visible content or interrupting in-progress
user state during partial connectivity.

Cached JS, CSS, font, and image assets may still be served from the asset cache while fresh or while
being revalidated. API responses and non-GET requests are not served from route offline snapshots.

## Data Clearing

`clearWebData` clears:

- WebView/browser data;
- existing Catalyst asset cache;
- route offline snapshots and cached offline manifest.

Only mark routes `offline: true` when their SSR HTML is public or safe to persist on the device, or
when the app guarantees `clearWebData` on logout and user switch.

## Custom Documents

The default `<Body />` component injects `window.__CATALYST_NATIVE_WEBVIEW__` into the document
(it defaults to `false`). The server does not read a native WebView request header to set it.

Apps with a custom `server/document.js` should pass all document props through to Catalyst's
`<Body />` so the document keeps the same runtime behavior as online pages:

```jsx title="server/document.js"
import { Head, Body } from "catalyst-core";

export default function Document(props) {
  return (
    <html lang={props.lang}>
      <Head {...props} />
      <Body {...props} />
    </html>
  );
}
```

If a custom document does not render Catalyst's `<Body />`, it must inject the equivalent
`window.__CATALYST_NATIVE_WEBVIEW__` value itself.

## Key Files

- `packages/catalyst-core/src/scripts/generateOfflineManifest.js`
- `packages/catalyst-core/src/offline/registerServiceWorker.js`
- `packages/catalyst-core/src/server/expressServer.ts`
- `packages/catalyst-core/src/native/androidProject/app/src/main/java/io/yourname/androidproject/OfflineCacheService.kt`
- `packages/catalyst-core/src/native/iosnativeWebView/Sources/Core/Utils/OfflineCacheService.swift`
- `packages/catalyst-core/src/native/androidProject/app/src/main/java/io/yourname/androidproject/CustomWebview.kt`
- `packages/catalyst-core/src/native/iosnativeWebView/Sources/Core/WebView/WebViewNavigationDelegate.swift`

## Non-Goals

- API response caching
- non-GET request caching
- pre-rendering routes that were never visited
- cross-user route snapshot reuse
