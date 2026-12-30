---
title: "Catalyst vs Next.js: React SSR Comparison"
sidebar_label: "Catalyst vs Next.js"
description: "Compare Catalyst and Next.js for React SSR web apps: Express control, Vite 6/8 builds, streaming SSR, PPR, static cache, Early Hints, and mobile delivery."
slug: catalyst-vs-nextjs
id: catalyst-vs-nextjs
---

# Catalyst vs Next.js: React SSR Comparison

Catalyst and Next.js both deliver production React server-side rendering (SSR). Choose based on whether you want **an open Express + Vite architecture you host anywhere (with optional iOS and Android builds)** or **Next.js's React Server Components (RSC) and App Router ecosystem**.

This comparison focuses on verified capabilities for pure web apps first, then multi-platform delivery.

## Side-by-Side Comparison

| Capability | Catalyst `1.x` | Next.js (App Router) |
| --- | --- | --- |
| **Rendering model** | Traditional React 19 components with Streaming SSR, Partial Prerendering (`renderMode = "ppr"`), and full-page Static cache (`renderMode = "static"`) | React Server Components (`async` components), streaming SSR, static generation, ISR |
| **Bundler & dev server** | Standard **Vite 6** (`^6.4.6`) or **Vite 8** (Rolldown + Oxc, opt-in) with `buildConfig.js` | Turbopack / webpack with `next.config.*` |
| **Data loading** | Explicit `serverFetcher` (SSR) and `clientFetcher` (SPA navigation) plus `usePPRRouteData()` | RSC server fetches, Route Handlers, Server Actions |
| **Server runtime** | Plain **Node.js + Express** (`server/server.js`, `addMiddlewares`) — no adapter lock-in | Next.js server runtime (or Node standalone / hosting adapters) |
| **Hosting & CDN** | Any Node host, Docker, PM2, Kubernetes, behind any CDN with [Early Hints](/content/Core%20Concepts/early-hints-and-bot-ssr) | First-class on Vercel; self-hosting requires cache/adapter wiring |
| **Security controls** | Built-in per-request CSP nonces (`CSP_NONCE_ENABLE`), SRI (`SCRIPT_INTEGRITY_ENABLE`), Express middleware | Custom middleware + manual SRI/nonce wiring |
| **Routing** | Explicit route table (`src/js/routes/index.js`) powered by React Router v7 | File-system routing (`app/` or `pages/`) |
| **Bot / SEO rendering** | Automatic bot detection switches `ssr: false` splits and PPR routes to full streaming SSR with `<head>` tags | Streaming metadata / bot-aware dynamic rendering |
| **Native iOS & Android** | Built in: `npm run android` / `npm run ios` + `WebBridge` hooks from the same codebase | Web-only (requires React Native, Expo, or Capacitor separately) |
| **AI coding & browser tooling** | Built-in `catalyst-mcp` (17 tools), Chrome DevTools MCP guidance, experimental `WebMCP` | External community tooling |

## Pure Web App Architecture (Zero Mobile Overhead)

A common misconception is that Catalyst forces mobile WebView overhead onto web-only projects. It does not:

- **Zero native code in web bundles**: `WEBVIEW_CONFIG` is ignored unless you run a native build. Web assets only ship React, React Router, your code, and the routes you visit via `split()`.
- **Full Vite ecosystem**: Extend client or SSR builds directly in `buildConfig.js` with Vite plugins instead of waiting for framework-specific bundler hooks.
- **No `"use client"` boundary friction**: Standard React hooks, context, Redux, and third-party libraries work cleanly without splitting components into Server and Client graphs.
- **Production-tested Node SSR**: Built and operated by Tata 1mg on high-traffic consumer pages where TTFB, crawler HTML, and predictable Express observability (OpenTelemetry + Sentry) matter.

## Three Rendering Modes, One Route API

Unlike frameworks that require separate file conventions or build pipelines per rendering strategy, Catalyst selects the rendering mode directly on the route component:

- **Streaming SSR (default)**: Fresh `serverFetcher` + `renderToPipeableStream` per request.
- **Partial Prerendering (`renderMode = "ppr"`)**: Serves a cached static document shell immediately (with `PPR_ENABLE: true` and React 19.2+), then streams the dynamic app tree as `serverFetcher` resolves.
- **Static full-page cache (`renderMode = "static"`)**: Prerenders the complete HTML once and replays it from an LRU cache with TTL and size bounds.

Search and AI crawlers always receive full streaming HTML with complete `<head>` metadata on every route. See [Rendering Modes](/content/Core%20Concepts/rendering-modes) for details.

## When to Choose Catalyst

- You want **full Express + Vite control** on your own Node/Docker/Kubernetes infrastructure.
- You want **Streaming SSR, PPR, and static caching** without adopting RSC or `"use client"` directives.
- You want **built-in CSP nonces, SRI hashes, Early Hints, stable chunk names, and OpenTelemetry error sampling** via `config/config.json`.
- You may later ship **iOS and Android apps** from the exact same repository using `npm run ios` / `npm run android`.

## When to Choose Next.js

- Your team wants **React Server Components** and **Server Actions** as the primary programming model.
- You rely heavily on **Vercel-managed edge primitives** (ISR cache networks, Image Optimization CDN, middleware).
- You want the **largest third-party starter and Q&A ecosystem** around file-based routing.

## Next Steps

- [Migrating from Next.js to Catalyst](/content/Migration/nextjs-to-catalyst) — step-by-step migration guide.
- [Catalyst vs Remix, Astro & Multi-Platform](/content/Introduction/react-ssr-frameworks-comparison) — broader React SSR landscape.
- [React SSR Architecture & Benchmarks](/content/Core%20Concepts/ssr-architecture-and-benchmarks) — Vite 6 vs Vite 8 build numbers and runtime architecture.
