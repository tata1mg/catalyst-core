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
| `clientFetcher` | On client-side navigation to a path and query string that has no stored data yet, and on the first load of a page that has no `serverFetcher` |

A navigation that changes only the query string, such as `/list?page=1` to `/list?page=2`, runs `clientFetcher` for the new URL, including the `clientFetcher` of a layout route above the page. Results are cached per path and query string, so going back to a URL that was already fetched shows the stored data without running the fetcher again (see [Caching](#caching)).

---

## Basic Usage

Attach fetcher functions to your page component, in the page's own file, and register the page in your routes with `split()` (see [Defining Routes](/content/Routing/routing/index)). Fetchers on a component that is not wrapped with `split()` are not run.

```javascript
import { useCurrentRouteData } from "catalyst-core";

const HomePage = () => {
  const { data, isFetching, error } = useCurrentRouteData();

  if (isFetching) return <Loading />;
  if (error) return <Error message={error.message} />;

  return <div>{data.title}</div>;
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

Both fetchers receive `fetcherArgs` from `RouterDataProvider` as the second argument. `clientFetcher` also receives the argument passed to `refetch` as a third argument. In the Redux and RTK templates, `fetcherArgs` carries `{ store }` in the browser too: `client/index.js` passes the store to `clientRouter()`, which hands everything it is given to `preparedRoutes` (see [RouterDataProvider](/content/Routing/routing/router-data-provider#with-redux-store)):

```javascript
HomePage.serverFetcher = async ({ params, searchParams }, { store }) => {
  const page = searchParams.page || 1; // plain object on the server
  return store.dispatch(fetchProducts(params.category, page));
};

HomePage.clientFetcher = async ({ params, searchParams }, { store }) => {
  const page = searchParams.get("page") || 1; // URLSearchParams in the browser
  return store.dispatch(fetchProducts(params.category, page));
};
```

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

Returns data for all routes in the current tree (parent routes with nested `children` are keyed with an `"index"` prefix, and keys are HTML-escaped on SSR serialization):

```javascript
import { useRouterData } from "catalyst-core";

const Layout = () => {
  const routerData = useRouterData();
  // { "index/dashboard": { data, error, ... }, "/dashboard/settings": { data, error, ... } }
};
```

> **Error status codes & caching:** If `serverFetcher` rejects with an error carrying `status_code` (for example `err.status_code = 503`), Catalyst renders the SSR error markup with that HTTP status code (defaulting to `404`). For `disableCaching`, see [Caching](#caching).

---

## Revalidation

### Refetch

Re-run the `clientFetcher` with optional arguments. `refetch` also works when the current URL has no entry yet, for example right after a query-string change:

```javascript
const ProductList = () => {
  const { data, refetch } = useCurrentRouteData();
  const [page, setPage] = useState(1);

  useEffect(() => {
    refetch({ page });
  }, [page]);

  return <div>...</div>;
};

ProductList.clientFetcher = async ({ params }, { store }, { page = 1 } = {}) => {
  const response = await fetch(`/api/products?page=${page}`);
  return response.json();
};
```

### Caching

`clientFetcher` runs once per path and query string. Coming back to a URL that already has data shows the stored result without running the fetcher. To run it on every visit, set `disableCaching: true` on the route, or pass `config={{ disableCaching: true }}` to `RouterDataProvider` for all routes; the route key wins over the provider config. The first render in the browser still uses the server's data without running `clientFetcher`; `disableCaching` applies from the next navigation on.

For filters and paging that should be shareable or survive a reload, put them in the query string instead (`<Link to="?page=2">`): each query string gets its own `clientFetcher` run and its own stored data, and the server renders the same URL with `serverFetcher`.

### Clear

Remove cached data for the current route:

```javascript
const { clear } = useCurrentRouteData();

useEffect(() => {
  return () => clear();
}, []);
```

---

## Metadata from Fetched Data

`setMetaData` is a static on the page component, next to the fetchers. Its first argument is the same route-data map that `useRouterData()` returns. Its second argument is the route the function belongs to: `{ data, error, isFetching, isFetched, params, location }`, where `data`, `error` and the two flags come from that route's own entry in the map, `params` are the matched URL params and `location` is `{ pathname, search }`. A parent route's `setMetaData` gets the parent's entry.

```javascript title="src/js/containers/Product/Product.js"
const Product = () => null;

Product.setMetaData = (routeData, { data: product }) => [
  <title key="title">{product ? `${product.name} | Shop` : "Shop"}</title>,
  <meta key="description" name="description" content={product?.summary || ""} />,
];

export default Product;
```

`setMetaData` runs on the server for the first HTML, and again in the browser after each navigation, while the data may still be loading. Until the route has an entry, `data` and `error` are `undefined` and both flags are `false`, so handle a missing `data`. See [SEO](/content/Best%20Practices/seo).

---

## Editing Fetchers In Development

From `1.4.0`, the dev server applies an edit to the fetcher of a page loaded with `split()` without a restart:

- An edit to a page's JSX hot-updates the component. The route data on screen stays, and no fetcher runs again.
- An edit to a `clientFetcher` runs the new fetcher and shows its data, without reloading the page.
- An edit to a `serverFetcher` reloads the page when its data is on screen, so the server runs the new one.
- An edit to a fetcher of a page that is not on screen applies the next time the page is visited.

This is a development feature. A production build is not affected.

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
