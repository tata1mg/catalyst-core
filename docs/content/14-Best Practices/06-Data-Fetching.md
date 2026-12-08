---
title: "Data Fetching Best Practices in Catalyst"
sidebar_label: "Data Fetching"
description: "Use serverFetcher, clientFetcher and useCurrentRouteData as the default Catalyst data model, and when manual useEffect fetching is appropriate."
slug: data-fetching
id: data-fetching
---

# Data Fetching

Catalyst data fetching is route-driven. Treat `serverFetcher`, `clientFetcher`, and `useCurrentRouteData` as the default model, and reach for manual `useEffect` fetching only when the request is genuinely local UI state rather than route data.

## Default Pattern

- Use `serverFetcher` for the first render and SSR response.
- Use `clientFetcher` for client-side transitions and manual re-fetch flows. It runs the first time the browser reaches a path and query string, including when only the query string changes. After that the result is cached for that path and query, unless the route or `RouterDataProvider` sets `disableCaching`.
- Read the result through `useCurrentRouteData`.

```javascript
function ProductPage() {
  const { data, isFetching, error, refetch } = useCurrentRouteData();
  return <div>...</div>;
}

ProductPage.serverFetcher = async ({ params }, { store }) => {
  return fetchProduct(params.id);
};

// customArgs is set only when the page calls refetch(customArgs)
ProductPage.clientFetcher = async ({ params }, fetcherArgs, customArgs = {}) => {
  return fetchProduct(params.id, customArgs);
};

export default ProductPage;
```

Register the page with `split()` in `src/js/routes/index.js`, for example `component: split(() => import("@containers/Product/Product"))`. Catalyst runs the fetchers only for a route component loaded that way. A page imported directly renders with no data and no error.

## Why This Pattern Wins

- aligns with route lifecycle
- keeps SSR and client navigation consistent
- avoids duplicated loading logic between server and browser
- gives you `refetch` and `clear` without inventing another state layer

## Avoid These Mistakes

- doing the initial page request in `useEffect`
- mixing route data and local component state without a clear boundary
- forgetting that `useCurrentRouteData` only works inside the `RouterDataProvider` tree
- treating `clientFetcher` as a replacement for every client-side interaction

## Practical Guidance

- Keep the initial route payload in `serverFetcher` whenever SEO, first paint, or route completeness matters.
- Keep filters and paging that should be shareable in the URL query string. Navigating to the new query (with `Link` or `setSearchParams`) runs `clientFetcher` for it.
- Use `refetch(customArgs)` to reload the current route's data, for example after a mutation, or to pass extra arguments as the third fetcher argument.
- Clear route data only when the lifecycle really requires it.
- Pass shared dependencies like a Redux store through `fetcherArgs` instead of importing global mutable state directly. Today only `serverFetcher` receives the store: in the browser, `catalyst-core/router/ClientRouter` does not pass it on, so `clientFetcher` gets `{ store: undefined }` even in the Redux templates. Guard for it, or dispatch from the component with `useDispatch()`.

## Universal App Consideration

On native builds, request transport can vary between localhost server, native bridge, and fallback routing. When `WEBVIEW_CONFIG.accessControl.enabled` is `true`, the Android app blocks every request whose URL does not match `allowedUrls`, so list your API hosts there, or `clientFetcher` calls fail inside the app.

## Related Docs

- [Data Fetching](/content/data-fetching)
- [RouterDataProvider](/content/Routing/routing/router-data-provider)
