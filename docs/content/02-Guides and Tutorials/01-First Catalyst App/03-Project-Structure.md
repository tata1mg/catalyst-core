---
title: "Catalyst Project Folder Structure"
sidebar_label: "Folder Structure"
description: "Understand the Catalyst project layout: top-level folders, api.js, buildConfig.js, server hooks, config files, and static/native assets."
slug: folder-structure
id: folder-structure
---

# Folder Structure

This page documents the layout of a Catalyst application scaffolded by `create-catalyst-app` (`packages/create-catalyst-app/templates/common/` and variant templates).

## Top-Level Folders & Root Files

| Path | Purpose |
|------|---------|
| `api.js` | Shared request wrapper (`@api` alias) reading `process.env.API_URL` and adding request/response interceptors |
| `buildConfig.js` | Optional Vite plugin extension (`clientPlugins` and `ssrPlugins`) read by Catalyst's Vite config |
| `config/` | Runtime and build configuration (`config/config.json`) |
| `src/` | Application source code (`src/js/containers/`, `src/js/routes/`, `src/js/store/`, `src/static/`) |
| `client/` | Browser hydration entrypoint (`client/index.js`, `client/styles.js`) |
| `server/` | Node SSR shell (`server/document.js`), lifecycle hooks (`server/index.js`), and Express middlewares (`server/server.js`) |
| `public/` | Static web files and native wrapper assets (`favicon.ico`, `icon.png`, `offline.html`, `splashscreen.html`) |
| `build/` | Production output created by `catalyst build`: `build/client/` (browser assets), `build/server/` (SSR bundle), `build/.vite/` (manifests & integrity hashes), plus offline SW/manifest files |
| `credentials/` | Release signing credentials under `credentials/android/` and `credentials/ios/` (gitignored) |
| `build-output/` | Android `.aab`/`.apk` and iOS `.ipa` outputs (`build-output/android/debug/`, `build-output/<platform>/<version>-<build>/`, gitignored) |
| `.catalyst/` | Local CLI target/emulator state (`.catalyst/local.json`, gitignored) |

## Application Files

| File | Role |
|------|------|
| `config/config.json` | Server, client env allowlist (`CLIENT_ENV_VARIABLES`), and native `WEBVIEW_CONFIG` settings |
| `package.json` | Scripts, `catalyst-core` + `react-router` deps, and required `_moduleAliases` |
| `api.js` | Default HTTP helper referenced via `import fetchData from "@api"` |
| `buildConfig.js` | Exports `{ clientPlugins: [], ssrPlugins: [] }` to customize Vite without ejecting |
| `src/js/routes/index.js` | Application route table (`path`, `component`, `offline`, `tool`) |
| `src/js/routes/utils.js` | Wraps routes in `<RouterDataProvider>` and `<MetaTag />` (`preparedRoutes`) |
| `src/js/store/index.js` | Redux/RTK `configureStore` (included in `redux-*` and `rtk-*` templates) |
| `client/index.js` | Calls `hydrationReady()` before `hydrateRoot(..., <RouterProvider router={router} />)` |
| `server/document.js` | Customizes `<html>`, `<Head />`, and `<Body />` |
| `server/index.js` | Exports optional named lifecycle hooks (`preServerInit`, `onRouteMatch`, etc.) |
| `server/server.js` | Exports `addMiddlewares(app)` to register Express middlewares |

## Static & Native Assets

| Path | Purpose |
|------|---------|
| `src/static/css/` | Global stylesheets (`resources/index.scss` or `_variables.scss` auto-imported into SCSS files) |
| `src/static/fonts/` | Font files referenced via `$font_url` |
| `public/` | Static root assets (mount custom subfolders in `server/server.js` with `express.static`) |
| `public/icon.png` | Square app icon (`>= 1024x1024`, opaque for iOS App Store builds); overridden by `public/android/appIcons/` or `public/ios/appIcons/` |
| `public/splashscreen.html` | Self-contained animated HTML splash displayed natively until the app finishes loading and `minDuration` passes |
| `public/offline.html` | Self-contained offline fallback page bundled natively for universal apps |
