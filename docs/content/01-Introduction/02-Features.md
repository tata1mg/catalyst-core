---
title: "Catalyst Features: Web, Android and iOS"
sidebar_label: "Features Overview"
description: "Catalyst features for universal apps: React server-side rendering, route-aware data fetching, Android and iOS delivery, native device APIs and WebMCP."
slug: features-overview
id: features-overview
---

# Features Overview

Catalyst is built around a small set of framework capabilities that work together: SSR, route-aware data loading, a shared web and mobile application model, and production-oriented configuration.

## Server-Side Rendering

- SSR is enabled by default for every route.
- Improves first load performance and crawlability.
- Supports data hydration for smooth client navigation.

[Learn more about SSR & Benchmarks →](/content/Core%20Concepts/ssr-architecture-and-benchmarks)

## Universal App Delivery

- Build web, iOS, and Android apps from one React codebase.
- Keep shared business logic while allowing platform-specific UI when needed.
- Use one project for browser and native app delivery with consistent cache behavior across platforms.
- Show an animated HTML splash screen from one `public/splashscreen.html` on Android and iOS while the app loads.

[Learn more about Universal Apps →](/content/Introduction/universal-app)

## Routing And Layouts

- Route configuration with nested layouts.
- Predictable SSR + client navigation behavior.
- Clean separation of page and shell concerns.

[Routing →](/content/03-Routing/01-Defining-Routes.md)

## Data Fetching Model

- `serverFetcher` for SSR data.
- `clientFetcher` for post-hydration transitions and refresh.
- Route-level data access hooks.

[Data Fetching →](/content/data-fetching)

## Native Device APIs

- Camera, files, haptics, notifications, network status, and device info.
- Unified usage model through hooks.
- Platform-aware behavior across Web, iOS, and Android.

[Hooks →](/content/API%20Reference/hooks)

## Performance And Reliability

- Cache bundled static assets in universal apps, such as JS, CSS, images, and other files matched by `cachePattern`, to improve startup and repeat-load speed.
- Reuse fetched route data on the client through the `serverFetcher` and `clientFetcher` flow so navigation stays fast after hydration.
- Show an offline fallback page and read connectivity with `useNetworkStatus` for offline resilience.

[Performance and Cache Management →](/content/Guides%20and%20Tutorials/First%20Universal%20App/Cache-Management)

## WebMCP (Experimental)

- Expose your app's actions to AI agents running in the browser as named tools.
- Register a tool per action with `useTool()`, or add a `tool` field to a route.
- Built-in `navigate`, `get_current_route` and `get_page_info` tools.

- Built-in `catalyst-mcp` (17 tools), Chrome DevTools MCP guidance, and `catalyst-ai` for cloud, browser, and on-device mobile models.

[WebMCP →](/content/webmcp) · [Catalyst AI →](/content/Catalyst%20AI/what-is-catalyst-ai) · [Chrome DevTools MCP →](/content/chrome-devtools-mcp)

## Build And Deployment Readiness

- Optimized production bundles.
- Catalyst app deployment and universal app deployment paths.
- Android build optimization support.

[Deployment →](/content/Deployment/catalyst-app-deployment)
