---
title: "Catalyst Version Upgrades Index"
sidebar_label: "Version Upgrades"
description: "Index of Catalyst 1.x version upgrade notes from 0.3.x through 1.9.0, covering release behavior changes, breaking checks, and 0.x archive links."
slug: version-upgrades
id: version-upgrades
---

# Catalyst Version Upgrades

Follow the release notes below when upgrading across `1.x` versions. Legacy `0.0.1-beta.4` and webpack-era guides remain available in the [0.x docs archive](/v/0/).

- **Latest release**: [Upgrading from 1.8.0 to 1.9.0](/content/12-Migration/12-1.8.0-to-1.9.0.md) (live speech on the device; web workers load in production).
- Earlier: [1.7.0 to 1.8.0](/content/12-Migration/11-1.7.0-to-1.8.0.md) (AI and voice hooks; native apps list the other addresses that may use the camera, the microphone and plugins), [1.6.1 to 1.7.0](/content/12-Migration/10-1.6.1-to-1.7.0.md), [1.6.0 to 1.6.1](/content/12-Migration/09-1.6.0-to-1.6.1.md), [1.5.0 to 1.6.0](/content/12-Migration/08-1.5.0-to-1.6.0.md) (`vite` and `@vitejs/plugin-react` become peer dependencies), [1.4.1 to 1.5.0](/content/12-Migration/07-1.4.1-to-1.5.0.md), [1.4.0 to 1.4.1](/content/12-Migration/06-1.4.0-to-1.4.1.md), [1.3.4 to 1.4.0](/content/12-Migration/05-1.3.4-to-1.4.0.md) (`react` and `react-dom` become peer dependencies) and [1.3.3 to 1.3.4](/content/12-Migration/04-1.3.3-to-1.3.4.md).

## Vite 6 to Vite 8

Run [`catalyst migrate check`](../16-CLI.md#catalyst-migrate-check) from the app root before switching to the Vite 8 pair. See [Vite Customization: Vite 6 to 8](../02-Guides%20and%20Tutorials/12-Vite-Customization.md#vite-6-to-8) for the patterns to fix and an example plugin that works on both majors. After switching, run `catalyst build` to catch Vite 8 warnings from plugins the static scan can't see.

## Upgrading From 1.4.0 To 1.4.1

No code change is required. Three behaviours differ:

- A client-side navigation that changes only the query string now runs `clientFetcher` for the new URL. If the app keeps UI state in the query string, such as `?tab=reviews`, the page's `clientFetcher` and those of its layout routes run on each change. Keep such state out of the URL, or make the fetchers cheap for it.
- `disableCaching`, on a route or in the `RouterDataProvider` config, now takes effect after a server render: `clientFetcher` runs on every visit after the first. It was ignored before, so remove it where the extra requests are not wanted.
- A `serverFetcher` that throws now sets the response status on URLs with several query params or an encoded path segment, where the response was 200 before.

The call to `WebBridge.init()` in `client/index.js` can stay or go: hooks from `catalyst-core/hooks` start the bridge themselves. `setMetaData` can read the page's own data from its new second argument, `setMetaData(routeData, { data })`; code that reads the first argument keeps working.

To give an existing app the agent instructions that new apps get, run `npx create-catalyst-app catalyst-mcp` in the app folder. It sets up the MCP server and writes `AGENTS.md` and `CLAUDE.md`.

---

## Upgrading From 1.3.x To 1.4.0

`react` and `react-dom` are now peer dependencies of `catalyst-core` (`^19.0.0`), so the app's own React is the copy everything uses. Keep both in the app's `dependencies`. Apps that stay on React 19.0 or 19.1 need no other change.

To use partial prerendering (`renderMode = "ppr"`), move to React 19.2, which has the APIs PPR resumes with:

```bash
npm install react@19.2.9 react-dom@19.2.9
```

Then wrap the hydrated root in `client/index.js` in `<PPRHydrationBoundary>`. It renders its children as they are on a non-PPR response:

```jsx title="client/index.js"
import { hydrationReady, PPRHydrationBoundary } from "catalyst-core"

hydrateRoot(container, <PPRHydrationBoundary>{Application}</PPRHydrationBoundary>)
```

With `PPR_ENABLE` on and React older than 19.2, PPR routes render on the streaming path and the server logs one error that says so.

Everything else in 1.4.0 is off until it is turned on in `config/config.json`: partial prerendering (`PPR_ENABLE`), the Early Hints header (`CLOUDFLARE_EARLY_HINTS_ENABLE`), preloads for static imports (`PRELOAD_STATIC_IMPORTS_ENABLE`) and stable chunk names (`STABLE_CHUNK_NAMES_ENABLE`). The static page cache applies only to a route that sets `renderMode = "static"`. See [Rendering Modes](/content/Core%20Concepts/rendering-modes) and [Deployment](/content/Deployment/catalyst-app-deployment).

A failed build now reports a missing export as `BUNDLE-001` and an unresolved import as `BUNDLE-002`, where both were `BUNDLE-000` before. Update any script that matches on the code.

---

## Upgrading From 1.3.2 To 1.3.3

`1.3.3` lets web content in the universal app record audio, and makes `<input type="file">` work on Android. A web-only app has nothing to change.

```bash
npm install catalyst-core@1.3.3
```

Rebuild the native apps after upgrading. Three things change for every universal app:

- The app declares microphone access (`NSMicrophoneUsageDescription` on iOS; `RECORD_AUDIO` and `MODIFY_AUDIO_SETTINGS` on Android).
- On Android, `getUserMedia` camera requests trigger the runtime permission prompt instead of auto-denying when ungranted.
- On Android, `<input type="file">` opens the system file picker filtered by MIME types (`accept` extensions such as `.pdf` show all files).

Recording needs a secure context (HTTPS or `localhost`). See [Configuration API](/content/API%20Reference/configuration-api#camera-microphone-and-file-inputs).

## Upgrading From 1.3.1 To 1.3.2

`1.3.2` fixes the `CSP_NONCE_ENABLE` middleware ordering and adds `WEBVIEW_CONFIG.ios.deviceFamily`.

```bash
npm install catalyst-core@1.3.2
```

- With `CSP_NONCE_ENABLE: true`, Catalyst sets `res.locals.cspNonce` before `addMiddlewares` runs so middlewares can embed the nonce in `Content-Security-Policy` headers. Any middleware supplying its own nonce must overwrite `res.locals.cspNonce` unconditionally.
- `WEBVIEW_CONFIG.ios.deviceFamily` supports `"iphone"`, `"ipad"`, or `"universal"` (code default when omitted). App Store releases targeting iPad with sized `public/ios/appIcons` fail with `IOS-017` unless replaced by a 1024x1024 `public/icon.png` or `deviceFamily` is set to `"iphone"`.

```json title="config/config.json"
{
  "WEBVIEW_CONFIG": {
    "ios": {
      "deviceFamily": "iphone"
    }
  }
}
```

## Upgrading From 1.3.0 To 1.3.1

`1.3.1` adds opt-in Subresource Integrity hashes (`SCRIPT_INTEGRITY_ENABLE: true` in `config/config.json`, read during `catalyst build`). Rebuild after enabling it. See [Security](/content/Best%20Practices/security).

## Upgrading From 1.2.x To 1.3.0

`1.3.0` adds `CSP_NONCE_ENABLE`, `App.serverSideFunction` `runInParallel(...promises)`, OpenTelemetry error sampling (`errorSampling`), `OFFLINE_SNAPSHOTS_ENABLE`, and `WEBVIEW_CONFIG.location.enabled`.

- Existing `server/index.js` files that fail to import now abort server startup instead of being silently skipped.
- `<script type="application/ld+json">` from `setMetaData` renders inside `MetaTag` in `<body>` instead of `<head>`.
- Route-data cache keys are HTML-escaped (`&` -> `&amp;`).
- `preServerInit` loads after Catalyst registers the ESM alias loader (`node-loader.mjs`), so `_moduleAliases` imports inside `server/index.js` work reliably.

## Upgrading From 1.2.0 To 1.2.1

`1.2.1` adds `openInBrowser(url)` to `useIntent()`, sends `WEBVIEW_CONFIG.appInfo` in `X-App-Info`, and disables automatic WebView safe-area inset padding on iOS when `edgeToEdge.enabled` is true (use [`useSafeArea`](/content/11-API%20Reference/01-Hooks/03-Device-and-Platform-Hooks.md#usesafearea)).

## Upgrading From 1.1.x To 1.2.0

`1.2.0` introduces CLI-driven native builds (`npm run android`, `npm run ios`, `--release`), `WEBVIEW_CONFIG.appId` / `appName` / `url`, persistent signing under `credentials/android/` and `credentials/ios/`, Android API 36 / 16 KB page alignment, `server/index.js` named-export warnings, and `MetaTag` waiting on `split()` chunks. Upgrade `body-parser` floor (`npm audit fix`) and review iOS bundle ID rules (`NATIVE-010`, no underscores).

## Upgrading From 1.0.2 To 1.1.0

`1.1.0` introduces no breaking changes and fixes `WebMcpProvider` / `RouterDataProvider` context sharing in production builds so `useRouterState` no longer throws across bundled subpaths under `catalyst serve`.

## Upgrading From 1.0.1 To 1.0.2

`1.0.2` adds no breaking changes:

- Removes `react-helmet-async` dependency (`MetaTag` renders via React 19 `<head>` support).
- Adds `.catalyst-build.json` preflight check in `catalyst serve` (`PREFLIGHT-022`).
- Adds `useRouterState` root export, `public/splashscreen.html`, experimental `catalyst-core/webmcp`, and unified CLI diagnostic formatting (`--verbose`, `--debug`).

## Upgrading From 1.0.0 To 1.0.1

`1.0.1` has no breaking API changes and delivers two notable enhancements:

- **Android edge-to-edge CSS pixels**: `useSafeArea()` and `X-Safe-Area-*` headers report insets in CSS pixels (`0` when `WEBVIEW_CONFIG.edgeToEdge.enabled` is `false`). Apps that manually divided Android insets by `devicePixelRatio` should remove that division. Adds `edgeToEdge.statusBarStyle` (`"auto"`, `"dark-content"`, `"light-content"`).
- **On-device AI on iOS**: `useAI({ provider: "native" | "litert" | "foundation-models" })` runs LiteRT-LM or Apple Foundation Models on iOS when `catalyst-ai` is installed and `WEBVIEW_CONFIG.ai.enabled` is `true`.

## Upgrading From 0.3.x To 1.0.0

Catalyst `1.0.0` freezes the public API (`node >= 22.12`, `react@19.0.0`, `react-dom@19.0.0`, `react-router@^7.18.2` peer dependency).

```json title="package.json"
{
  "dependencies": {
    "catalyst-core": "1.0.0",
    "react": "19.0.0",
    "react-dom": "19.0.0",
    "react-router": "^7.18.2"
  }
}
```

- Remove `react-router-dom` imports and import router primitives from `"react-router"`, except `RouterProvider` in `client/index.js` which must import from `"react-router/dom"`.
- Root `"catalyst-core"` exports 8 named symbols in `1.0.0` (`RouterDataProvider`, `useCurrentRouteData`, `useRouterData`, `MetaTag`, `split`, `hydrationReady`, `Head`, `Body`; `useRouterState` was added in `1.0.2`). `split` is no longer a default export.
- Removed subpaths: `catalyst-core/caching` and `catalyst-core/document`.
- Hook keys normalized to `data`, `loading`, `error`, `isNative`, `isWeb`, `execute`; hook errors return `CatalystError` from `catalyst-core/errors` (see [Hooks Overview](/content/API%20Reference/hooks)).

## Upgrading From 0.2.x To 0.3.0-beta.1

Migrates webpack/CJS apps to Vite/ESM (`split()`, `hydrationReady()`, `buildConfig.js` with `clientPlugins`/`ssrPlugins`, `start`/`build`/`serve`, removing `@tata1mg/router` and `@loadable/component`). Legacy webpack-era docs and `0.0.1-beta.4` migration notes are archived in the [0.x documentation](/v/0/).
