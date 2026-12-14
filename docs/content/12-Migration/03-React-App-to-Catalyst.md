---
title: "Migrate a React App to Catalyst"
sidebar_label: "Migrating a React App to Catalyst"
description: "How to move an existing React app onto Catalyst: get it running as a server-rendered web app first, then add Android and iOS universal builds."
slug: react-app-to-catalyst
id: react-app-to-catalyst
---

# Migrating a React App to Catalyst

This guide is for teams that already have a React app and want to move it onto Catalyst without starting from a fresh template. The first milestone is simple: make the app run as a Catalyst web app, then add Android and iOS packaging once the web flow is stable.

## What Changes When You Move To Catalyst

A standard React app usually has:

- a client-only entry point
- a bundler such as Vite, CRA, or custom webpack
- `npm run dev` / `npm run build` commands owned by that setup

A Catalyst app adds:

- a server-rendered runtime
- Catalyst route and fetcher conventions
- framework-owned web lifecycle commands
- optional native packaging through `WEBVIEW_CONFIG`

That means migration is not only about moving code. You also need to define the commands that the framework expects your team to use.

## Step 1: Install Catalyst In The Existing Project

Add `catalyst-core` to your project dependencies, make sure your project includes the directories and entry files required by Catalyst (`config/`, `src/`, `client/index.js`, `server/document.js`, `server/server.js`, `src/js/routes/utils`, `api.js`), and add the 6 required `_moduleAliases` (`@api`, `@containers`, `@server`, `@config`, `@css`, `@routes`) to `package.json`:

```text
config/
  config.json
src/
  js/
    containers/
    routes/
client/
  index.js
server/
  document.js
  index.js
  server.js
api.js
```

In `package.json`, declare `_moduleAliases` (without any `@catalyst*` alias, which is reserved):

```json title="package.json"
{
  "_moduleAliases": {
    "@api": "api.js",
    "@containers": "src/js/containers",
    "@server": "server",
    "@config": "config",
    "@css": "src/static/css",
    "@routes": "src/js/routes/"
  }
}
```

If you are migrating gradually, keep your existing React components and move them into the Catalyst project structure in phases (see [File Conventions](/content/11-API%20Reference/03-File-Conventions.md)).

## Step 2: Add The Missing Package Scripts

An existing React app usually does not have Catalyst commands in `package.json`. Add them explicitly so the project has a predictable web and native workflow.

```json title="package.json"
{
  "scripts": {
    "start": "catalyst start",
    "build": "catalyst build",
    "serve": "catalyst serve",
    "android": "catalyst buildApp:android",
    "ios": "catalyst buildApp:ios",
    "android:release": "catalyst buildApp:android --release",
    "ios:release": "catalyst buildApp:ios --release"
  }
}
```

Use these names as the team default. They match the framework conventions and remove ambiguity during migration.

## Step 3: Understand The Command Mapping

If your old project used commands such as `npm run dev`, `vite`, or `react-scripts start`, those no longer represent the Catalyst lifecycle.

Use this mapping instead:

| Goal | Run through npm | Underlying command |
|------|------------------|--------------------|
| Start local Catalyst development | `npm run start` | `catalyst start` |
| Create a production web build | `npm run build` | `catalyst build` |
| Serve the production web build | `npm run serve` | `catalyst serve` |
| Build and run Android debug app | `npm run android` | `catalyst buildApp:android` |
| Build and run iOS debug app | `npm run ios` | `catalyst buildApp:ios` |
| Build the signed Android release | `npm run android:release` | `catalyst buildApp:android --release` |
| Build the signed iOS release | `npm run ios:release` | `catalyst buildApp:ios --release` |

If you do not want to add scripts immediately, you can run the underlying commands directly. In practice, adding the scripts early is better because the rest of the team will expect `npm run start`, `npm run build`, and `npm run serve` to exist.

Store builds come from the `--release` flag in the `:release` scripts. `buildType: "release"` in `WEBVIEW_CONFIG.android` or `WEBVIEW_CONFIG.ios` is deprecated.

## Step 4: Set Up `config/config.json`

Catalyst reads runtime configuration from `config/config.json`. Your old React app may have relied only on `.env` files or bundler-specific config, so this is usually the first framework-specific file you need to add.

At minimum, define the core web server values:

```json title="config/config.json"
{
  "NODE_SERVER_HOSTNAME": "0.0.0.0",
  "NODE_SERVER_PORT": 3005,
  "BUILD_OUTPUT_PATH": "build",
  "PUBLIC_STATIC_ASSET_PATH": "/static/",
  "PUBLIC_STATIC_ASSET_URL": "",
  "CLIENT_ENV_VARIABLES": ["API_URL"],
  "API_URL": "https://api.example.com"
}
```

> Note: Keep `PUBLIC_STATIC_ASSET_URL` as `""` for same-origin assets or set your production/CDN origin before building (for example `"http://localhost:3005"` for local testing only — shipping `localhost` causes remote browsers to request assets from their own machine). Never set it to `"/static/"` alongside `PUBLIC_STATIC_ASSET_PATH: "/static/"`, which joins into `"/static//static/"`.

When you are ready for Android and iOS builds, add `WEBVIEW_CONFIG` to the same file.

```json title="config/config.json"
{
  "WEBVIEW_CONFIG": {
    "appId": "com.yourcompany.myapp",
    "appName": "My App",
    "url": "https://www.myapp.com",
    "LOCAL_IP": "localhost",
    "port": "3005",
    "appInfo": "android-24Mar2026-v1.0.0"
  }
}
```

Keep `LOCAL_IP` as `localhost`: debug builds work out how the emulator, simulator or phone reaches the dev server. `url` is the deployed site that release builds load. Add `public/icon.png` (square, at least 1024x1024) for the app icon, and `credentials/`, `.catalyst/` and `build-output/` to `.gitignore`.

## Step 5: Use The Correct Migration Flow

For an existing React app, the safest migration sequence is:

1. Add Catalyst dependencies, directories, and scripts.
2. Make `npm run start` work with the Catalyst server.
3. Move routes and page-level data loading into Catalyst patterns.
4. Validate `npm run build` and `npm run serve` for production web output.
5. Add `WEBVIEW_CONFIG` and native scripts only after the web app is stable.
6. Run `npm run android` or `npm run ios` once the WebView config is complete.

This keeps the migration incremental. Do not try to solve routing, SSR, and native packaging all at once.

## Common Mistakes During Migration

- Keeping the old React dev command and assuming it is equivalent to `catalyst start`
- Adding only web scripts and forgetting the native scripts entirely
- Putting this computer's LAN IP in `WEBVIEW_CONFIG.LOCAL_IP`; debug builds handle the dev server address themselves
- Trying `build:android` or `build:ios` script names instead of `android` and `ios`
- Treating `catalyst serve` as the dev server; it is for serving the production build

## Recommended Team Workflow

Once the scripts are in place, the day-to-day commands should be:

```bash
# local development
npm run start

# production web build
npm run build

# serve the production build locally
npm run serve

# native builds
npm run android
npm run ios
```

Keep this workflow consistent across local development, CI, and onboarding docs.

## Related Docs

- [CLI Reference](/content/16-CLI.md)
- [Configuration API](/content/11-API%20Reference/02-Configuration.mdx)
- [Universal App Setup](/content/Guides%20and%20Tutorials/First%20Universal%20App/RunUniversalApp)
- [Migrating from Next.js to Catalyst](/content/12-Migration/01-NextJS-to-Catalyst.md)
