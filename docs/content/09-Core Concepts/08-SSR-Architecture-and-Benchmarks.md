---
title: "React SSR Architecture & Benchmarks"
sidebar_label: "SSR Architecture & Benchmarks"
description: "Inside Catalyst's React SSR pipeline: Vite 6 vs Vite 8 (Rolldown) build speeds, PPR cached shells, Early Hints, stable chunk names, and benchmark harness."
slug: ssr-architecture-and-benchmarks
id: ssr-architecture-and-benchmarks
---

# React SSR Architecture & Benchmarks

Catalyst is engineered around low-latency React 19 streaming SSR on Node.js and Express — with zero mandatory edge lock-in and zero mobile overhead for web-only deployments.

## Request Pipeline Architecture

Every incoming page request flows through a predictable pipeline in `packages/catalyst-core/src/server/expressServer.ts`:

1. **Per-request security & context**: Generates `res.locals.cspNonce` (when `CSP_NONCE_ENABLE` is `true`) and classifies search/AI crawlers (`Googlebot`, `GPTBot`, `ClaudeBot`, `PerplexityBot`, `bingbot`, etc.) before app middleware executes.
2. **Express middleware (`addMiddlewares`)**: Your auth, Helmet, CSP header, compression, and logging middlewares run directly on Express.
3. **Route matching & `onRouteMatch`**: Matches the URL against React Router v7 routes; redirects or short-circuit statuses execute immediately with real HTTP codes.
4. **Early Hints (`103`)**: When `CLOUDFLARE_EARLY_HINTS_ENABLE` is `true`, emits a prioritized `Link` header (route scripts, `EARLY_HINTS_LINKS`, `getEarlyHintLinks`, static imports, learned `split()` chunks).
5. **Parallel data loading**: `App.serverSideFunction` receives `runInParallel(...promises)` so shared session/config fetches overlap with route-level `serverFetcher` calls.
6. **Rendering mode dispatch**:
   - **Streaming SSR (default)**: `renderToPipeableStream` flushes shell HTML as React suspends and resolves.
   - **Partial Prerendering (`renderMode = "ppr"`)**: Replays a cached prerendered shell immediately, then resumes the dynamic tree when `serverFetcher` resolves (bots automatically fall back to streaming).
   - **Static cache (`renderMode = "static"`)**: Replays complete prerendered HTML from an LRU cache bounded by `STATIC_PAGE_CACHE_MAX`, `STATIC_PAGE_CACHE_MAX_BYTES`, and `STATIC_PAGE_CACHE_TTL_MS`.
7. **Instrumentation & egress**: When `OTEL_ENABLE` is `true`, `responseFlushMiddleware` records sibling `response.compress` and `response.flush` spans right around `compression()`.

## Verified Build & Runtime Numbers

All numbers below come directly from Catalyst release notes and repository measurements:

| Metric | Result | Source / Configuration |
| --- | --- | --- |
| **Docs site production build — Vite 6 (Rollup)** | **3.52 s** | Catalyst 1.6.0 release benchmark (`vite@^6.4.6`) |
| **Docs site production build — Vite 8 (Rolldown + Oxc)** | **1.16 s** (~3× faster) | Catalyst 1.6.0 release benchmark (`vite@^8.4.2`) |
| **First content on PPR route vs. streaming** | **0.06 s vs. 1.31 s** | Catalyst 1.4.0 release demo (`renderMode = "ppr"` with cached shell) |
| **Shared chunk cache invalidation (1 page changed)** | **2 files renamed vs. 29** | Catalyst 1.4.0 release demo (`STABLE_CHUNK_NAMES_ENABLE: true`, Vite 6) |
| **Main-image LCP optimization via MCP (`performance_check`)** | **2.1 s vs. 7.9 s** | Catalyst 1.7.0 release demo (slow mobile throttling) |

> Build and latency results depend on app size, data backend speed, CDN caching, and hardware. Re-measure on your own routes before setting SLO targets.

## How Catalyst Keeps Browser Bundles Lean

- **Route- and component-level `split()`**: Every route and heavy widget loads lazily via dynamic `import()`, while still SSR-rendering its HTML and `<head>` tags on cold requests.
- **Stable shared chunk names (`STABLE_CHUNK_NAMES_ENABLE`)**: On Vite 6 apps with 20+ lazy chunks importing a shared chunk, Catalyst rewrites dynamic imports through an entry-chunk lookup table so changing one page leaves shared vendor/app hashes untouched.
- **Static import `modulepreload` (`PRELOAD_STATIC_IMPORTS_ENABLE`)**: Emits `<link rel="modulepreload">` for a route's static imports in `<head>`, eliminating sequential waterfall round-trips.
- **Optional SRI (`SCRIPT_INTEGRITY_ENABLE`)**: Computes `sha384` hashes into `.vite/integrity.json` and attaches `integrity` + `crossorigin="anonymous"` to document script and preload tags.
- **No mobile runtime in web bundles**: `WEBVIEW_CONFIG` is build-time native wrapper configuration; pure web apps carry zero Android/iOS runtime code.

## Reproducible Comparison Harness (`benchmarks/pokedex`)

Catalyst includes a Pokédex visual comparison harness in the repository (`benchmarks/pokedex/results/comparison/`) containing side-by-side animated recordings (`.gif`) comparing mobile web, native, and Catalyst experiences across common flows.

To profile your own Catalyst app's live Core Web Vitals and SSR behavior:

1. Enable OpenTelemetry (`OTEL_ENABLE: true`) — see [OpenTelemetry Integration](/content/Guides%20and%20Tutorials/opentelemetry-integration).
2. Run Lighthouse, PageSpeed Insights, or WebPageTest and analyze the report with Catalyst MCP's `performance_check` tool — see [Chrome DevTools MCP](/content/chrome-devtools-mcp).
3. Inspect the `x-rendering-mode` response header (`ppr-hit`, `ppr-miss`, `static-cache-hit`, `static-cache-miss`, or absent for streaming).

## Related Docs

- [Rendering Modes: SSR, PPR & Static Cache](/content/Core%20Concepts/rendering-modes)
- [Early Hints and Bot-Aware SSR](/content/Core%20Concepts/early-hints-and-bot-ssr)
- [CSP Nonces and Subresource Integrity](/content/Core%20Concepts/csp-nonces-and-sri)
- [Catalyst vs Next.js](/content/Introduction/catalyst-vs-nextjs)
- [Catalyst vs Remix, Astro & Multi-Platform](/content/Introduction/react-ssr-frameworks-comparison)
