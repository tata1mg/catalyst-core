---
title: "Code Splitting with split()"
sidebar_label: "Code Splitting"
slug: code-splitting
id: code-splitting
description: "Split code in Catalyst with the Vite-aware split() function, control SSR per component, set fallbacks and wait for hydrationReady."
---

# Code Splitting

Use `split()` from `"catalyst-core"` for Vite-aware code splitting that works with Catalyst SSR, bot rendering, and client hydration. For progressive Streaming SSR patterns and migrating from `React.lazy`, see [Suspense and SSR Lazy Loading](/content/07-Lazy%20Loading/02-Suspense.md).

## Route & Component Usage

```jsx title="src/js/routes/index.js"
import { split } from "catalyst-core";
import HomeFallback from "@containers/Home/HomeFallback";

const Home = split(() => import("@containers/Home/Home"), {
  ssr: true,
  fallback: <HomeFallback />,
});

const Chart = split(() => import("@containers/Chart/Chart"), {
  ssr: false,
  fallback: <div>Loading chart...</div>,
});
```

Wait for SSR-used split chunks via `hydrationReady()` before hydrating on the client:

```jsx title="client/index.js"
import { hydrationReady } from "catalyst-core";
import { RouterProvider } from "react-router/dom";
import { hydrateRoot } from "react-dom/client";
import clientRouter from "catalyst-core/router/ClientRouter";

window.addEventListener("load", () => {
  hydrationReady().then(() => {
    const router = clientRouter({ routerInitialState: window.__ROUTER_INITIAL_DATA__ });
    hydrateRoot(document.getElementById("app"), <RouterProvider router={router} />);
  });
});
```

## Arguments and Options

`split(importFn, options, rootOptions, cacheKey)` (`packages/catalyst-core/src/web-router/components/Split.tsx`)

| Argument | Type | Description |
|----------|------|-------------|
| `options.ssr` | `boolean` | Render on the server (`true` by default). Always server-rendered for detected crawlers/bots (`isBot`). |
| `options.fallback` | `ReactNode` | Rendered while the split module is loading |
| `rootOptions` (3rd arg) | `object` | `IntersectionObserver` options for visibility-triggered loading of `ssr: false` components |
| `cacheKey` (4th arg) | `string` | SSR asset key (auto-injected during Catalyst Vite builds when omitted) |

Pass `onVisible` as a prop to the rendered component (not inside `split()` options) to react when an `ssr: false` component enters the viewport:

```jsx
<Chart onVisible={() => console.log("chart in view")} />
```

## Fetchers & First-Request SSR Metadata (`1.3.4+`)

Route components preserve static `serverFetcher`, `clientFetcher`, and `setMetaData` properties when wrapped with `split()`. Since `catalyst-core@1.3.4`, `split()` resolves loaded components synchronously so the very first SSR request after startup renders in the shell with `setMetaData` tags in `<head>`.

### Statics on the page and on the wrapper

`split()` returns a wrapper, and the page's own module loads later. Where a static is set decides when Catalyst can read it:

| Static | Set it on | Why |
| --- | --- | --- |
| `serverFetcher`, `clientFetcher` | The page component, in its own file | Fetchers run from the loaded module. One set only on the wrapper never runs |
| `setMetaData` | The page component, or the wrapper | When the module has one, it is used. A module without one keeps the wrapper's |
| `renderMode`, `pprFallback`, `pprLearnPreloads` | The wrapper | The server reads them before the module has loaded. See [Rendering Modes](/content/Core%20Concepts/rendering-modes) |

```jsx title="src/js/routes/index.js"
import { split } from "catalyst-core"
import ProductSkeleton from "@containers/Product/ProductSkeleton"

const Product = split(() => import("@containers/Product/Product"))
Product.renderMode = "ppr"
Product.pprFallback = <ProductSkeleton />
```

```jsx title="src/js/containers/Product/Product.js"
const Product = () => <main>...</main>

Product.serverFetcher = async ({ params }) => getProduct(params.id)
Product.setMetaData = (routeData, route) => [<title key="title">{route?.data?.name}</title>]

export default Product
```

## Best Practices

1. Split route-level screens first before wrapping small leaf widgets.
2. Keep `ssr: true` for SEO-critical and above-the-fold routes.
3. Keep module top-level code free of `window`/`document` access even with `ssr: false`, since search and AI crawlers still render those modules on the server.
