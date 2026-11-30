---
title: Catalyst vs Expo and React Native for Apps
slug: catalyst-vs-expo-react-native
id: catalyst-vs-expo-react-native
description: "Catalyst wraps one server-rendered React web app in an Android and iOS WebView shell. Compare that model with Expo and React Native."
---

# Catalyst vs Expo and React Native

Catalyst and Expo both let a React team ship to Android and iOS, but they start from opposite ends. Catalyst starts with a server-rendered web app and wraps it in a native shell. React Native starts with native views and can optionally target the web. This page explains the Catalyst side from the repo docs and states where the trade-offs fall.

## How the Catalyst approach works

A Catalyst universal app is the same React application that runs in the browser. On Android and iOS, a native shell hosts it in a WebView. `WebBridge` connects JavaScript to native features, and framework hooks wrap them. See [Universal App](/content/Introduction/universal-app).

In practice:

- Your UI is React DOM, styled with CSS, shared across web, Android and iOS.
- A release build opens the address in `WEBVIEW_CONFIG.url`, so the web app must be deployed. See [Universal App Deployment](/content/Deployment/universal-app-deployment).
- The same pages are server-rendered for the browser, so they are crawlable. See [React SSR Framework for Web, iOS and Android](/content/Introduction/react-ssr-framework).
- Device features come through hooks: `useCamera`, `useFilePicker`, `useHapticFeedback`, `useNotification`, `useNetworkStatus`, `useSafeArea`, `useGoogleSignIn` and others. See the [Hooks reference](/content/API%20Reference/hooks).
- Hooks that depend on `WebBridge` should have a browser fallback. See [Universal App best practices](/content/Best%20Practices/universal-app).

## Side by side

| Question | Catalyst | React Native / Expo |
|----------|----------|---------------------|
| What renders the UI? | The web UI inside a native WebView | Native platform views driven by React |
| Web SEO with SSR | Built in, all routes | Not the main focus of the model |
| Code shared with a website | The whole app | UI components generally differ from React DOM |
| Native features | Hooks over `WebBridge` | Native modules and a large ecosystem |
| App needs a server | Yes, the shell loads your deployed URL | Not required |
| Update path | Deploy the web app; store builds only for native changes | Store builds, or over-the-air updates through Expo services |

The React Native and Expo column reflects general knowledge of those tools, not this repo, so check their documentation for current details.

## Offline and performance

Because the shell loads a remote site, offline support is something you configure. Catalyst offers route offline snapshots, native asset caching through `cachePattern` and a bundled `public/offline.html`. See [Offline Support](/content/Guides%20and%20Tutorials/First%20Universal%20App/Offline-Support), [Route Offline Snapshots](/content/Core%20Concepts/route-offline-snapshots) and [Universal App Cache Management](/content/Core%20Concepts/universal-app-cache-management).

A WebView app carries WebView limits. The docs recommend keeping the startup payload small and testing offline and repeat-launch flows on real devices. The docs include no benchmark comparing Catalyst with React Native, so none is claimed here.

## When Catalyst fits

- You already have, or want, a server-rendered React website that must rank in search.
- You want the mobile apps to share that site's UI and business logic.
- Your native needs are covered by the available hooks.

## When React Native or Expo fits better

- You need a UI built from native platform components.
- The app must work with no server, or relies on native modules Catalyst does not expose.
- There is no web product to share code with.

## Getting started

Follow [First Universal App](/content/Guides%20and%20Tutorials/First%20Universal%20App/first-universal-app), then [Running Universal Apps](/content/Guides%20and%20Tutorials/First%20Universal%20App/RunUniversalApp). iOS builds need macOS with Xcode. If you are comparing web frameworks too, read [Catalyst vs Next.js](/content/Introduction/catalyst-vs-nextjs).
