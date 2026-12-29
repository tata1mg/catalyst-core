---
title: "Suspense and SSR Lazy Loading"
sidebar_label: "Suspense"
slug: suspense
id: suspense
description: "Use Suspense and split() in Catalyst 1.x for lazy components with per-component SSR control, streaming and asset deduplication."
---

# Suspense and SSR Lazy Loading

Catalyst `1.x` integrates React Suspense streaming with Vite's build pipeline:

- **Smart Code Splitting**: Automatic asset categorization (essential, SSR-enabled, SSR-disabled)
- **Per-Component SSR Control**: Opt components in or out of SSR via `ssr`
- **Streaming SSR & Bot Support**: Non-blocking streaming for browsers plus full server rendering for detected bots
- **Automatic Asset Deduplication**: Shared chunks are emitted once per document

For the `split()` signature, `hydrationReady()`, and `onVisible` intersection-observer behavior, see [Code Splitting with split()](/content/07-Lazy%20Loading/01-Code-Splitting.md).

## The `split()` Pattern vs `React.lazy()`

Use `split()` from `"catalyst-core"` instead of `React.lazy()` when a lazy component needs SSR HTML, stylesheet extraction, or `<head>` metadata (`setMetaData`):

```js
import { split } from "catalyst-core";

const LazyComponent = split(() => import("./LazyComponent"));

const LazyWithFallback = split(() => import("./LazyComponent"), {
  fallback: <div>Loading component...</div>,
});

const Home = () => (
  <div>
    <LazyComponent />
    <LazyWithFallback />
  </div>
);
```

### Per-Component SSR Control

```js
import { split } from "catalyst-core";

// Renders on the server (default)
const ServerRenderedComponent = split(() => import("./ServerComponent"), {
  ssr: true,
  fallback: <div>Loading...</div>,
});

// Client-only unless the request is classified as a bot
const ClientOnlyComponent = split(() => import("./ClientComponent"), {
  ssr: false,
  fallback: <div>Client-side only component loading...</div>,
});
```

### Real-World Dashboard Example

```js
import { split } from "catalyst-core";

const DashboardHeader = split(() => import("./DashboardHeader"), {
  ssr: true,
  fallback: <div className="header-skeleton">Loading header...</div>,
});

const InteractiveChart = split(() => import("./InteractiveChart"), {
  ssr: false,
  fallback: <div className="chart-skeleton">Loading chart...</div>,
});

const SettingsModal = split(() => import("./SettingsModal"), {
  ssr: false,
  fallback: null,
});

const Dashboard = () => (
  <div>
    <DashboardHeader />
    <div className="content">
      <InteractiveChart />
      <SettingsModal />
    </div>
  </div>
);
```

## Migration from `React.lazy`

### Before (`React.lazy`)

```js
import React, { Suspense, lazy } from "react";

const LazyComponent = lazy(() => import("./LazyComponent"));

const App = () => (
  <Suspense fallback={<div>Loading...</div>}>
    <LazyComponent />
  </Suspense>
);
```

### After (`split()`)

```js
import { split } from "catalyst-core";

const LazyComponent = split(() => import("./LazyComponent"), {
  ssr: true,
  fallback: <div>Loading...</div>,
});

const App = () => <LazyComponent />;
```

## Bots, First-Request `<head>` Metadata, and Progressive Enhancement

- **Crawler support**: Components marked `ssr: false` still server-render when Catalyst detects search-engine, AI crawler, or monitoring bots (`isBot`).
- **First-request SSR shell (`1.3.4+`)**: `split()` route components resolve synchronously once loaded, keeping `setMetaData` tags in `<head>` on the initial cold server request as well as subsequent requests.

```js
import { split } from "catalyst-core";

const BaseArticle = split(() => import("./BaseArticle"), {
  ssr: true,
  fallback: <div>Loading article...</div>,
});

const ArticleInteractions = split(() => import("./ArticleInteractions"), {
  ssr: false,
  fallback: null,
});

const ArticlePage = () => (
  <div>
    <BaseArticle />
    <ArticleInteractions />
  </div>
);
```

## Best Practices for Fallbacks

```js
import { split } from "catalyst-core";

const BasicFallbackPanel = split(() => import("./Panel"), {
  fallback: <div className="skeleton">Loading content...</div>,
});

const StructuredFallbackPanel = split(() => import("./ArticleBody"), {
  fallback: (
    <div className="article-skeleton">
      <div className="title-skeleton" />
      <div className="content-skeleton" />
    </div>
  ),
});
```

## Troubleshooting

- If a split component accesses browser-only globals (`window`, `document`), setting `ssr: false` still renders it on the server for crawler (`isBot`) requests — guard browser-global access during render as well as at module top-level (or move it into a client-only `useEffect`).
- Ensure lazy modules use `export default` and static imports use configured aliases from `_moduleAliases`.
