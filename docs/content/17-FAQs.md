---
title: "Catalyst FAQs: Config, Ports, Android and iOS"
sidebar_label: "FAQs"
description: "Answers to common Catalyst questions on config.json keys, dev server ports, native dev IPs, access control, emulators, iOS builds and errors."
id: faqs
slug: faqs
---

# FAQs

## Can I use Catalyst purely for a web app without mobile apps?

Yes. Catalyst is a full React 19 + Express + Vite SSR framework on its own. If you never run `npm run android` or `npm run ios`, `WEBVIEW_CONFIG` is ignored and web bundles ship zero native bridge overhead. See [Catalyst vs Next.js](/content/Introduction/catalyst-vs-nextjs) and [SSR Architecture & Benchmarks](/content/Core%20Concepts/ssr-architecture-and-benchmarks).

## How does Catalyst compare to Next.js, Remix, and Astro?

Catalyst keeps plain Express (`server/server.js`) and standard Vite 6 or 8 (`buildConfig.js`) without React Server Components or hosting adapter lock-in. It gives you streaming SSR, partial prerendering (`renderMode = "ppr"`), and a static full-page LRU cache (`renderMode = "static"`) on one route API, plus optional signed iOS and Android builds from the same repo. See [Framework Comparison](/content/Introduction/react-ssr-frameworks-comparison).

## Does Catalyst support Partial Prerendering and Static Caching?

Yes. Set `Component.renderMode = "ppr"` (with `PPR_ENABLE: true` and React 19.2+) to stream dynamic data inside a cached static shell, or `Component.renderMode = "static"` to cache complete HTML in memory with configurable TTL and byte budgets. See [Rendering Modes](/content/Core%20Concepts/rendering-modes).

## Does Catalyst work with Vite 8 and Rolldown?

Yes. Opt in by updating `vite` to `^8.4.2` and `@vitejs/plugin-react` to `^6.3.1` in your app's `devDependencies` (run `catalyst migrate check` first to scan for migration risks). In Catalyst's own docs site benchmark, production builds dropped from `3.52 s` on Vite 6 to `1.16 s` on Vite 8.

## Does Catalyst work on Windows?

Yes, natively, in PowerShell, Command Prompt or Git Bash, so WSL is not needed. Every command works except the iOS ones, which need macOS and Xcode. For Android, see the Windows notes in the [Android Emulator Setup](/content/Guides%20and%20Tutorials/android-emulator-setup) guide.

## Where should `config/config.json` live?

Keep the file at `config/config.json` inside the project root. Catalyst reads runtime and build settings from this path.

## Which config keys are mandatory?

The web runtime requires these keys. `npm run start`, `build` and `serve` stop with an error if one is missing:

- `NODE_SERVER_HOSTNAME`
- `NODE_SERVER_PORT`
- `BUILD_OUTPUT_PATH`
- `PUBLIC_STATIC_ASSET_PATH`
- `PUBLIC_STATIC_ASSET_URL`
- `CLIENT_ENV_VARIABLES`

For native builds, `WEBVIEW_CONFIG` is also required.

## What is the default app port and when should I change it?

Default app port is usually `3005`. Change it only if:

- another process already uses the port
- your local environment requires a different port
- your team has standard local networking rules

## How does the native app reach my dev server?

You do not configure an address for it. Keep `LOCAL_IP` as `localhost`; each debug build works out the address and puts it into the build only:

- Android emulator or USB phone: `localhost`, forwarded to your machine with `adb reverse`
- iOS simulator: `localhost`
- iPhone: your Mac's `<Local Hostname>.local` name, so it keeps working when your IP changes

Set `LOCAL_IP` to a real host, such as a staging server, only when you want the debug build to load that site instead of the dev server.

Apps set up before Catalyst 1.2.0 had a LAN address saved in `config/config.json`. The first debug build on 1.2.0 puts `localhost` back and prints what it changed. It runs once per checkout, so if this checkout already ran a 1.2.0 debug build, for example a canary, set `LOCAL_IP` and `NODE_SERVER_HOSTNAME` to `localhost` by hand. See [Running Universal Apps](/content/Guides%20and%20Tutorials/First%20Universal%20App/RunUniversalApp#how-the-app-reaches-the-dev-server).

## The dev server or app is stuck on an old IP address

Apps set up before Catalyst 1.2.0 can have a LAN address in both `NODE_SERVER_HOSTNAME` and `WEBVIEW_CONFIG.LOCAL_IP`. After your IP address changes, for example on another Wi-Fi network, `npm run start` cannot bind it and the app cannot reach the dev server. The first debug build on 1.2.0 (`npm run android` or `npm run ios`) puts `localhost` back and prints the change. That runs once per checkout, so if this checkout already ran a 1.2.0 debug build, for example a canary, fix it by hand: set `NODE_SERVER_HOSTNAME` and `LOCAL_IP` to `localhost`. If you run the dev server yourself for a phone on the same Wi-Fi, set both to this machine's current IP address instead. Change any `PUBLIC_STATIC_ASSET_URL` or `API_URL` on the old address the same way. See [Fix a stale LAN address by hand](/content/Guides%20and%20Tutorials/First%20Universal%20App/RunUniversalApp#fix-a-stale-lan-address-by-hand).

## What does `CLIENT_ENV_VARIABLES` do?

It controls which config values are exposed to the client bundle. Anything not listed remains server-only.

Do not put secrets in `CLIENT_ENV_VARIABLES`.

## How does `accessControl` behave?

`WEBVIEW_CONFIG.accessControl` restricts which URLs the WebView is allowed to load.

- if `enabled` is `true` and `allowedUrls` is empty, all URLs are blocked
- a debug build that loads the dev server adds the dev server's address for you
- a release build adds nothing, so list the app's own `WEBVIEW_CONFIG.url`, for example `"https://www.myapp.com"`, or the app cannot load its own pages
- a pattern with no `*` matches any URL that contains it, `text*` matches URLs that start with it, and `*text` matches URLs that end with it; query strings are ignored
- whitelist only the domains the app genuinely needs

## Why should Android emulator names avoid spaces?

Android CLI tooling can be inconsistent with space-separated names. Prefer names like `pixel7` or `testPhone`.

## How long does emulator setup take?

- First run: several minutes
- Next runs: faster, since the SDK and bridge checks are already done

First setup is slower because SDK and bridge checks are performed.

## Why does `npm run ios` build an IPA instead of opening the simulator?

`WEBVIEW_CONFIG.ios.buildType` is `release` (in any case), which builds the store IPA like `--release` and prints a deprecation warning. Set it to `debug` or remove it, and use `npm run ios:release` for store builds. The same applies to `android.buildType`.

## How do I share an Android test build?

Set `WEBVIEW_CONFIG.LOCAL_IP` to a site the other phone can reach, such as your public staging site or one on your VPN, and run `npm run android` (`npm run buildApp:android` in apps created before 1.2.0). Send them `build-output/android/debug/<App>-debug.apk`. A `<App>-debug-devserver.apk` loads your computer's dev server and only works on your setup. You can also run `npm run android:release` and share the `<App>.apk` next to the AAB; it will not install over a copy from Google Play, so uninstall that first. See [Share a test build](/content/Guides%20and%20Tutorials/First%20Universal%20App/RunUniversalApp#share-a-test-build).

## Do I need signing files for an iOS release?

Not on your own Mac. Sign in to Xcode with your company team's Apple account (Xcode > Settings > Accounts), or have the App Store profile for the app installed, and `npm run ios:release` signs with that. The files in `credentials/ios/` are for CI. See [Set up signing](/content/Deployment/ios-production-release#2-set-up-signing).

## Common Errors

- **Port already in use**: switch to a free port.
- **Emulator not found**: verify the exact `emulatorName`, or remove it so Catalyst picks or creates one.
- **Connection refused**: check host/IP and running dev server.
- **Blank or blocked WebView**: check `accessControl.allowedUrls`.
- **Native app cannot reach local server**: on Android, check `adb reverse --list`; on an iPhone, check that the Mac and the phone share a Wi-Fi network.
- **ADB issues**: restart ADB (`adb kill-server && adb start-server`).
