---
title: "Catalyst Version Upgrades Index"
sidebar_label: "Version Upgrades"
description: "Index of Catalyst 1.x version upgrade notes from 0.3.x through 1.3.4, covering release behavior changes, breaking checks, and 0.x archive links."
slug: version-upgrades
id: version-upgrades
---

# Catalyst Version Upgrades

Follow the release notes below when upgrading across `1.x` versions. Legacy `0.0.1-beta.4` and webpack-era guides remain available in the [0.x docs archive](/v/0/).

- **Latest release**: [Upgrading from 1.3.3 to 1.3.4](/content/12-Migration/04-1.3.3-to-1.3.4.md) (`split()` first-request SSR shell and `<head>` metadata fix).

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
