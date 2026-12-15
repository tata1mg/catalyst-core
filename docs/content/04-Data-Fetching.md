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
| `clientFetcher` | On client-side navigation |

---

## Basic Usage

Attach fetcher functions to your page component, in the page's own file, and register the page in your routes with `split()` (see [Defining Routes](/content/Routing/routing/index)). Fetchers on a component that is not wrapped with `split()` are not run.

```javascript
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

Both fetchers receive `fetcherArgs` from `RouterDataProvider` as the second argument. `clientFetcher` also receives the argument passed to `refetch` as a third argument:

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

> **Error status codes & caching:** If `serverFetcher` rejects with an error carrying `status_code` (for example `err.status_code = 503`), Catalyst renders the SSR error markup with that HTTP status code (defaulting to `404`). Note that when `RouterDataProvider` hydrates with a truthy SSR `initialState`, `shouldFetch` returns `false` before checking `disableCaching`, so revisiting an already-fetched route reuses cached data — call `refetch()` or `clear()` from `useCurrentRouteData()` when you need a fresh client fetch on hydrated routes.

---

## Revalidation

### Refetch

Re-run the `clientFetcher` with optional arguments:

```javascript
const ProductList = () => {
  const { data, refetch } = useCurrentRouteData();
  const [page, setPage] = useState(1);

  useEffect(() => {
    refetch({ page });
  }, [page]);

  return <div>...</div>;
};

ProductList.clientFetcher = async ({ params }, { store }, { page = 1 }) => {
  const response = await fetch(`/api/products?page=${page}`);
  return response.json();
};
```

### Clear

Remove cached data for the current route:

```javascript
const { clear } = useCurrentRouteData();

useEffect(() => {
  return () => clear();
}, []);
```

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
