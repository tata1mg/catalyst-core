---
title: React SSR Framework for Web, iOS and Android
slug: react-ssr-framework
id: react-ssr-framework
description: "Catalyst is a React SSR framework that also ships the same app to Android and iOS in a native WebView shell. See what it does and who it fits."
---

# React SSR Framework for Web, iOS and Android

Catalyst is a React framework that renders every route on a Node server and can package the same app as an Android and iOS app. You write one React codebase. The browser gets server-rendered HTML, and the native apps host the same web app inside a WebView shell.

This page summarises what that means and who it suits. The linked pages hold the details.

## Server-side rendering

SSR is on by default for every route. A request goes through an Express-based Node server, which matches the URL to your routes, runs the route's `serverFetcher`, renders the React tree and streams the HTML to the browser. The browser then hydrates the page.

- Data loading is route-aware. `serverFetcher` runs on the server, `clientFetcher` runs on client-side navigation, and components read the result with `useCurrentRouteData`. See [Data Fetching](/content/data-fetching).
- Per-route metadata (title, description, Open Graph tags) is returned from `setMetaData`, so crawlers receive it in the initial HTML. See [SEO](/content/Best%20Practices/seo).
- The server exposes lifecycle hooks such as `onRouteMatch` and `onFetcherError`. See [SSR Lifecycle](/content/API%20Reference/ssr-lifecycle) and [SSR Flow](/content/Core%20Concepts/ssr-flow).
- Routes are defined in configuration and support nested layouts. See [Defining Routes](/content/Routing/routing/index).

## One codebase for iOS and Android

A Catalyst universal app is still a web app at its core. On Android and iOS, a native shell loads your deployed site in a WebView, and `WebBridge` connects JavaScript to native features. Hooks cover the camera, file picker, haptics, notifications, network status, safe area and device info. See the [Hooks reference](/content/API%20Reference/hooks).

The native build runs from the Catalyst CLI: `npm run android` and `npm run ios` for development, `npm run android:release` and `npm run ios:release` for signed store builds. iOS builds need macOS with Xcode installed. Android needs nothing beyond what the CLI installs. See [First Universal App](/content/Guides%20and%20Tutorials/First%20Universal%20App/first-universal-app) and [Universal App Deployment](/content/Deployment/universal-app-deployment).

Because the shell loads your site, a release build needs `WEBVIEW_CONFIG.url` to point at a deployed web app. Your server must be reachable for the app to load. See [Universal App](/content/Introduction/universal-app) for the architecture.

## Caching and offline behaviour

Catalyst has several separate cache layers, and the docs treat them separately:

- **Route data.** Results from `serverFetcher` and `clientFetcher` are reused on the client during navigation. See [Universal App Cache Management](/content/Core%20Concepts/universal-app-cache-management).
- **Static assets.** In universal apps, files matched by `WEBVIEW_CONFIG.android.cachePattern` or `WEBVIEW_CONFIG.ios.cachePattern` are cached by native code. See [Caching of Assets in Catalyst](/content/Core%20Concepts/caching-of-assets-in-catalyst).
- **Route offline snapshots.** Routes marked `offline: true` store their rendered HTML after an online visit and can serve it when the network is down. On the web this uses a service worker, which is built unless `OFFLINE_SNAPSHOTS_ENABLE` is set to `false` in `config/config.json`. Native apps use native cache services. See [Route Offline Snapshots](/content/Core%20Concepts/route-offline-snapshots).
- **Offline fallback page.** If `public/offline.html` exists, it is bundled into the native apps and shown when no snapshot is available.

Production builds use Vite and emit hashed client assets, so a CDN can cache them for a long time. Catalyst also includes [Performance Profiling](/content/Core%20Concepts/performance-profiling) and [OpenTelemetry](/content/Guides%20and%20Tutorials/opentelemetry-integration) and [Sentry](/content/Guides%20and%20Tutorials/sentry-integration) guides.

## Who Catalyst is for

Catalyst fits teams that:

- need server-rendered, crawlable web pages and also want store-distributed apps
- already build in React and want to keep the web as the source of truth
- prefer one deployment model for web and native

It is a weaker fit if you need a fully native UI built from platform components, or an app that runs entirely without a server. For those cases see [Catalyst vs Expo and React Native](/content/Introduction/catalyst-vs-expo-react-native).

## Where to start

1. [Installation](/content/Guides%20and%20Tutorials/First%20Catalyst%20App/installation) and [Quick Start](/content/Guides%20and%20Tutorials/First%20Catalyst%20App/quick-start) for the web app.
2. [First Universal App](/content/Guides%20and%20Tutorials/First%20Universal%20App/first-universal-app) to add Android and iOS.
3. [Getting Started](/content/Introduction/getting-started) for the full path.
4. Coming from another stack? See [Catalyst vs Next.js](/content/Introduction/catalyst-vs-nextjs), [Migrating from Next.js](/content/Migration/NextJS-to-Catalyst) or [Migrating a React App](/content/Migration/react-app-to-catalyst).

Catalyst is open source under the MIT license.
