---
title: "Code Splitting with split()"
sidebar_label: "Code Splitting"
slug: code-splitting
id: code-splitting
description: "Split code in Catalyst with the Vite-aware split() function, control SSR per component, set fallbacks and wait for hydrationReady."
---

# Code Splitting

## Catalyst 1.x

Use `split()` from `catalyst-core` for Vite-aware code splitting that works with Catalyst SSR and
client hydration.

```jsx title="src/js/routes/index.js"
import { split } from "catalyst-core"
import HomeFallback from "@containers/Home/HomeFallback"

const Home = split(() => import("@containers/Home/Home"), {
    ssr: true,
    fallback: <HomeFallback />,
})

const Chart = split(() => import("@containers/Chart/Chart"), {
    ssr: false,
    fallback: <div>Loading chart...</div>,
})
```

The client entry must wait for split modules used by SSR before hydrating:

```jsx title="client/index.js"
import { hydrationReady } from "catalyst-core"
import { RouterProvider } from "react-router/dom"
import { hydrateRoot } from "react-dom/client"
import clientRouter from "catalyst-core/router/ClientRouter"

window.addEventListener("load", () => {
    hydrationReady().then(() => {
        const router = clientRouter({ routerInitialState: window.__ROUTER_INITIAL_DATA__ })
        hydrateRoot(document.getElementById("app"), <RouterProvider router={router} />)
    })
})
```

### Arguments and options

`split(importFn, options, rootOptions, cacheKey)`

| Argument | Type | Description |
| --- | --- | --- |
| `options.ssr` | boolean | Render on the server. Defaults to `true`. Always rendered on the server for known search-engine bots. |
| `options.fallback` | ReactNode | Content rendered while the split module loads. |
| `rootOptions` (3rd argument) | object | `IntersectionObserver` options for visibility-based loading of client-only (`ssr: false`) components. |
| `cacheKey` (4th argument) | string | Optional key used for SSR asset tracking. |

`onVisible` is not an option. It is a prop you pass to the rendered split component, and it is called when the component becomes visible:

```jsx
<Chart onVisible={() => console.log("chart in view")} />
```

Route components keep their `serverFetcher`, `clientFetcher`, and `setMetaData` statics when wrapped
with `split()`.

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

## Legacy Catalyst 0.2.x

Catalyst `0.2.x` uses `@loadable/component` and `loadableReady()`. Keep that implementation while
the application remains on `0.2.x`; replace it with `split()` and `hydrationReady()` as part of the
upgrade to `1.x`. Do not install `@loadable/component` in a `1.x` application.

## Best Practices

1. Split route-level components before small leaf components.
2. Keep SSR enabled for above-the-fold and SEO-critical content.
3. Use `ssr: false` for browser-only components and provide a hydration-stable fallback. Known search-engine bots are still server-rendered (`ssr: false` is overridden for them), so keep module scope free of `window` or `document` access. If the import throws on the server, `split()` logs a warning and renders the fallback instead of the component.
4. Use meaningful loading skeletons that match the final component dimensions.
