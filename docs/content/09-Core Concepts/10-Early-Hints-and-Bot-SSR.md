---
title: "Early Hints & Bot-Aware SSR in Catalyst"
sidebar_label: "Early Hints & Bot SSR"
description: "Accelerate TTFB and LCP with HTTP 103 Early Hints, PRELOAD_STATIC_IMPORTS_ENABLE, stable chunk names, and automatic search/AI bot SSR detection."
slug: early-hints-and-bot-ssr
id: early-hints-and-bot-ssr
---

# Early Hints & Bot-Aware SSR in Catalyst

Catalyst ships built-in CDN preload hints, static-import preloading, and crawler detection so both real users and search/AI crawlers receive fast, complete HTML.

## 1. HTTP `103` Early Hints (`CLOUDFLARE_EARLY_HINTS_ENABLE`)

Turn on Early Hints in `config/config.json`:

```json title="config/config.json"
{
  "CLOUDFLARE_EARLY_HINTS_ENABLE": true,
  "EARLY_HINTS_LINKS": [
    { "url": "https://cdn.example.com", "rel": "preconnect" }
  ],
  "EARLY_HINTS_MAX_DEFERRED_LINKS": 10,
  "EARLY_HINTS_MAX_LINK_BYTES": 4096,
  "PRELOAD_STATIC_IMPORTS_ENABLE": true
}
```

On every `2xx` page response, Catalyst emits a `Link` header ordered by priority:

1. Route entry script(s)
2. Static `EARLY_HINTS_LINKS`
3. Dynamic entries returned synchronously from `getEarlyHintLinks({ req, res, matches })` in `server/index.js`
4. Route static imports (also emitted in `<head>` as `<link rel="modulepreload">` when `PRELOAD_STATIC_IMPORTS_ENABLE: true`)
5. Learned `split()` chunks (`fetchpriority=low`, capped by `EARLY_HINTS_MAX_DEFERRED_LINKS`)

```javascript title="server/index.js"
export const getEarlyHintLinks = ({ req, res, matches }) => [
  { url: "https://cdn.example.com", rel: "preconnect" },
];
```

> Never return user-, session-, cookie-, or A/B-dependent URLs from `getEarlyHintLinks` — CDNs replay `103 Early Hints` to every visitor of that URL.

## 2. Stable Chunk Names (`STABLE_CHUNK_NAMES_ENABLE`)

Enable `STABLE_CHUNK_NAMES_ENABLE: true` (Vite 6) to keep hashes stable for shared chunks imported statically by 20 or more chunks. Add `STABLE_CHUNK_NAMES_STRICT: true` in CI to fail the build if a shared chunk cannot be rewritten safely.

## 3. Built-In Search & AI Bot Detection

Catalyst classifies crawler requests on the server (`res.locals.is_bot`) before rendering, recognizing major search engines and AI crawlers:

- **Search crawlers:** `Googlebot`, `bingbot`
- **AI / answer-engine crawlers:** `GPTBot`, `ChatGPT-User`, `OAI-SearchBot`, `ClaudeBot`, `Claude-User`, `Claude-SearchBot`, `PerplexityBot`, `Perplexity-User`, `meta-externalagent`

When `res.locals.is_bot` is `true`:

- Components wrapped with `split(..., { ssr: false })` still render on the server so crawlers see complete content.
- Routes configured with `renderMode = "ppr"` fall back to full streaming SSR so every `<title>`, meta tag, and JSON-LD script lands inside `<head>` with real HTTP status codes.
- OpenTelemetry tags spans with `http.response.is_bot` (`IS_BOT_KEY`) so error sampling can treat bot traffic separately.

> Because `ssr: false` components execute on the server for bots, always guard `window` / `document` reads during render or move them into `useEffect`.

## Related Docs

- [SSR Architecture & Benchmarks](/content/Core%20Concepts/ssr-architecture-and-benchmarks)
- [Rendering Modes: SSR, PPR & Static Cache](/content/Core%20Concepts/rendering-modes)
- [CSP Nonces and Subresource Integrity](/content/Core%20Concepts/csp-nonces-and-sri)
