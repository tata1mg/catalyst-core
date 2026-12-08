---
title: "Data Fetching with Fetchers"
sidebar_label: "Data Fetching"
slug: data-fetching
id: data-fetching
description: "Load data in Catalyst with serverFetcher for SSR and clientFetcher for navigation, read it with route data hooks, and revalidate with refetch."
---

# Data Fetching

The API examples below target Catalyst `1.x` and import route data hooks from `catalyst-core`.
Legacy `0.2.x` applications use the same concepts through `@tata1mg/router`.

Catalyst provides two fetcher functions for loading data:

| Fetcher | When it runs |
|---------|--------------|
| `serverFetcher` | On initial page load (SSR) |
| `clientFetcher` | On client-side navigation to a path and query string that has no stored data yet |

A navigation that changes only the query string, such as `/list?page=1` to `/list?page=2`, runs `clientFetcher` for the new URL. Results are cached per path and query string, so going back to a URL that was already fetched shows the stored data without running the fetcher again (see [Caching](#caching)).

---

## Basic Usage

Attach fetcher functions to your page component, as statics on the default export in the page's own file, and register the page in your routes with `split()` (see [Defining Routes](/content/Routing/routing/index)). The page reads the result with `useCurrentRouteData()`; it does not receive it as a prop.

Check these three things when a fetcher does not run:

- The route's `component` is wrapped in `split()`, as in `const Home = split(() => import("@containers/Home/Home"))`. Fetchers on a component imported directly are never run, and nothing warns about it.
- The fetchers are statics on the page's default export (`HomePage.serverFetcher = ...`). Named exports such as `export const serverFetcher` are not read.
- `src/js/containers/App/index.js` keeps its `App.serverSideFunction` (the scaffold's version just resolves). Catalyst calls it before the fetchers without checking that it exists. If it is missing, the call throws, no `serverFetcher` runs, and the server HTML has no page data; `clientFetcher` then runs in the browser after hydration.

On the server, Catalyst runs the `serverFetcher` of every matched route, parent layouts included, and passes each one the `params` of the deepest matched route.

```javascript title="src/js/containers/Home/Home.js"
import React from "react";
import { useCurrentRouteData } from "catalyst-core";

const HomePage = () => {
  const { data, isFetching, error } = useCurrentRouteData();

  if (isFetching) return <Loading />;
  if (error) return <Error message={error.message} />;

  // data is null until a fetcher has returned, for example on the first
  // render after a client-side navigation
  return <div>{data?.title}</div>;
};

HomePage.serverFetcher = async ({ params }) => {
  const response = await fetch("https://api.example.com/data");
  return response.json();
};

HomePage.clientFetcher = async ({ params }) => {
  const response = await fetch("https://api.example.com/data");
  return response.json();
};

export default HomePage;
```

---

## Fetcher Parameters

The first argument differs between the two fetchers.

**`serverFetcher`** (runs on the server, Express request/response):

| Parameter | Type | Description |
|-----------|------|-------------|
| `req` | `object` | Express request |
| `res` | `object` | Express response, use `res.redirect()` to redirect |
| `route` | `object` | Route object from routes array |
| `params` | `object` | Dynamic route parameters |
| `searchParams` | `object` | Query string as a plain object (`req.query`) |

**`clientFetcher`** (runs in the browser):

| Parameter | Type | Description |
|-----------|------|-------------|
| `route` | `object` | Route object from routes array |
| `location` | `Location` | Current URL location |
| `params` | `object` | Dynamic route parameters |
| `searchParams` | `URLSearchParams` | Query string parameters |
| `navigate` | `function` | Navigation function for redirects |

The second argument is `{ store }` on the server, the store created for the request. In the browser it is the `fetcherArgs` prop of `RouterDataProvider` (`{}` in the default template). `clientFetcher` also receives a third argument: the value passed to `refetch(args)`, and `undefined` on every other call, so give it a default.

`fetch` on the server needs an absolute URL. A relative URL such as `/api/data` only works in `clientFetcher`.

```javascript
HomePage.serverFetcher = async ({ params, searchParams }, { store }) => {
  const page = searchParams.page || 1; // plain object (req.query) on the server
  const response = await fetch(`https://api.example.com/products/${params.category}?page=${page}`);
  return response.json();
};

HomePage.clientFetcher = async ({ params, searchParams }, fetcherArgs, refetchArgs = {}) => {
  const page = refetchArgs.page || searchParams.get("page") || 1; // URLSearchParams in the browser
  const response = await fetch(`https://api.example.com/products/${params.category}?page=${page}`);
  return response.json();
};
```

In the redux templates, `fetcherArgs` is meant to carry `{ store }` in the browser too, but `clientRouter()` currently does not pass the store through, so `store` is `undefined` in `clientFetcher`. See [RouterDataProvider](/content/Routing/routing/router-data-provider#with-redux-store).

### Errors and redirects

If a fetcher throws, the thrown value is available as `error` from `useCurrentRouteData()`. When the page's own `serverFetcher` throws, Catalyst calls the `onFetcherError` server hook and renders the page with status `error.status_code`, or 404 when the error has none (see [SSR Lifecycle](/content/API%20Reference/ssr-lifecycle)).

To redirect, call `res.redirect()` in `serverFetcher` and `navigate()` in `clientFetcher`. Once a response has been sent, Catalyst stops rendering the request. See [Navigation](/content/Routing/navigation).

---

## Accessing Data

### `useCurrentRouteData`

Returns data for the current route:

```javascript
import { useCurrentRouteData } from "catalyst-core";

const ProductPage = () => {
  const { data, error, isFetching, isFetched, refetch, clear } = useCurrentRouteData();

  return (
    <div>
      {isFetching && <Spinner />}
      {error && <Error message={error.message} />}
      {data && <ProductDetails product={data} />}
    </div>
  );
};
```

| Property | Type | Description |
|----------|------|-------------|
| `data` | `any` | Data returned by fetcher |
| `error` | `Error` | Error thrown by fetcher |
| `isFetching` | `boolean` | Fetch in progress |
| `isFetched` | `boolean` | Fetch completed |
| `refetch` | `function` | Re-run `clientFetcher` |
| `clear` | `function` | Clear cached data |

### `useRouterData`

Returns the route-data map that `RouterDataProvider` holds:

```javascript
import { useRouterData } from "catalyst-core";

const Layout = () => {
  const routerData = useRouterData();
  // At /dashboard/settings?tab=a&sort=new:
  // {
  //   "index/dashboard?tab=a&amp;sort=new": { data, error, ... },  // parent route
  //   "/dashboard/settings?tab=a&amp;sort=new": { data, error, ... },
  //   refetch: function
  // }
  // In the browser there is also an "index/?tab=a&amp;sort=new" entry for the
  // layout route that wraps every page in src/js/routes/utils.js.
};
```

Each key is the matched path plus the query string exactly as it appears in the URL, HTML-escaped (`&` becomes `&amp;`). A route that has `children` gets an `index` prefix. In the browser the map also keeps the entries of pages visited earlier, and it has a `refetch` key that is a function, not route data. To read the current page's data, use `useCurrentRouteData()`.

---

## Revalidation

### Refetch

Re-run the `clientFetcher` with optional arguments. The arguments arrive as its third parameter. `refetch` also works when the current URL has no stored data yet:

```javascript
const ProductList = () => {
  const { data, refetch } = useCurrentRouteData();
  const [page, setPage] = useState(1);

  useEffect(() => {
    refetch({ page });
  }, [page]);

  return <div>...</div>;
};

ProductList.clientFetcher = async ({ params }, fetcherArgs, { page = 1 } = {}) => {
  const response = await fetch(`/api/products?page=${page}`);
  return response.json();
};
```

For filters and paging that should be shareable or survive a reload, put them in the query string instead (`<Link to="?page=2">`): each query string gets its own `clientFetcher` run and its own stored data, and the server renders the same URL with `serverFetcher`.

### Clear

Remove cached data for the current route:

```javascript
const { clear } = useCurrentRouteData();

useEffect(() => {
  return () => clear();
}, []);
```

### Caching

`clientFetcher` runs once per path and query string. Coming back to a URL that already has data shows the stored result without running the fetcher. To run it on every visit, set `disableCaching: true` on the route, or pass `config={{ disableCaching: true }}` to `RouterDataProvider` for all routes; the route key wins over the provider config.

`disableCaching` currently has no effect in an app that renders on the server: once `RouterDataProvider` has received server data, it keeps reusing stored data. Until that is fixed, call `refetch()` from the page, or `clear()` when it unmounts, when the data must be fresh.

---

## Metadata from Fetched Data

`setMetaData` is a static on the page component, next to the fetchers. It does not receive the fetched value. It receives the same route-data map that `useRouterData()` returns, and nothing else: no path, params or location. Pick the current page's entry from the map:

```javascript title="src/js/containers/Product/Product.js"
// The current page's entry in the route-data map.
const currentEntry = (routeData) => {
  if (typeof window !== "undefined") {
    const { pathname, search } = window.location;
    return routeData[(pathname + search).replace(/&/g, "&amp;")];
  }
  // On the server the map holds only this request's routes. Parent routes
  // have an "index" prefix, so the page's own key is the one without it.
  const key = Object.keys(routeData).find((k) => !k.startsWith("index"));
  return key ? routeData[key] : undefined;
};

Product.setMetaData = (routeData) => {
  const product = currentEntry(routeData)?.data;
  return [
    <title key="title">{product ? `${product.name} | Shop` : "Shop"}</title>,
    <meta key="description" name="description" content={product?.summary || ""} />,
  ];
};
```

`setMetaData` runs on the server for the first HTML, and again in the browser after each navigation, while the data may still be loading, so handle a missing entry. See [SEO](/content/Best%20Practices/seo).

---

## Server Fetcher Security

`serverFetcher` runs on the server during SSR, but it is attached to the page component as a static property, so do not assume its body is stripped from the client bundle. Treat page files as public code:

- Keep secrets in `process.env` on the server, and do not hard-code keys, credentials or connection strings in the page file.
- Prefer calling your own backend or API layer (which holds the secrets) over embedding internal URLs or credentials in the fetcher.
- Return only the data the page needs; the result is serialized into the HTML for hydration.

```javascript
HomePage.serverFetcher = async ({ params }) => {
  // The key is read from the server environment at request time, never written in source
  const apiKey = process.env.INTERNAL_API_KEY;
  const response = await fetch(`https://internal-api.example.com/data/${params.id}`, {
    headers: { Authorization: `Bearer ${apiKey}` }
  });
  return response.json();
};
```
