---
title: "Data Fetching Best Practices in Catalyst"
sidebar_label: "Data Fetching"
description: "Best practices for serverFetcher, clientFetcher, and useCurrentRouteData in Catalyst, avoiding duplicate useEffect requests and cache drift."
slug: data-fetching-best-practices
id: data-fetching-best-practices
---

# Data Fetching Best Practices

Catalyst data fetching is route-driven. Treat `serverFetcher`, `clientFetcher`, and `useCurrentRouteData` as the canonical pattern (see the [Data Fetching Reference](/content/data-fetching)), and reserve manual `useEffect` requests for isolated interactive widget state.

## Default Pattern

- Use `serverFetcher` for initial SSR HTML and first-request SEO completeness.
- Attach `clientFetcher` directly to the route component for client-side transitions and `refetch()` flows (`useCurrentRouteData().data` stays `null` on client navigation if `clientFetcher` is omitted).
- Pass shared request-scoped dependencies (such as Redux `store`) via `<RouterDataProvider fetcherArgs={{ store }}>`. In the Redux and RTK templates both `serverFetcher` and `clientFetcher` receive `{ store }`.
- Keep filters and paging that should be shareable in the URL query string. Navigating to the new query (with `Link` or `setSearchParams`) runs `clientFetcher` for it.

```javascript
import { useCurrentRouteData } from "catalyst-core";

function ProductPage() {
  const { data, isFetching, error, refetch } = useCurrentRouteData();
  if (isFetching && !data) return <p>Loading...</p>;
  if (error) return <p>{error.message}</p>;
  return <button onClick={() => refetch({ refresh: true })}>{data?.name || "Reload"}</button>;
}

ProductPage.serverFetcher = async ({ params }, { store }) => {
  return store.dispatch(loadProduct(params.id));
};

ProductPage.clientFetcher = async ({ params }, { store }, customArgs) => {
  return store.dispatch(loadProduct(params.id, customArgs));
};
```

## Avoid These Mistakes

- Duplicating SSR data loading inside `useEffect` on mount (causes a double round-trip and flashes loading states).
- Exporting `serverFetcher` or `clientFetcher` as standalone named module exports instead of static properties on the component (`Split.jsx` reads them off the component function).
- Calling `useCurrentRouteData()` outside `RouterDataProvider` (returns `undefined`).
- Constructing manual route cache keys without matching Catalyst's `"index"` parent-route prefix and HTML escaping.

## Universal App Consideration

Keep API origins aligned with `WEBVIEW_CONFIG.accessControl.allowedUrls` when enabling `WEBVIEW_CONFIG.accessControl.enabled: true`, and avoid caching dynamic JSON responses inside `cachePattern` (reserve native `cachePattern` for immutable CSS, JS, fonts, and media).

## Related Docs

- [Data Fetching Reference](/content/data-fetching)
- [RouterDataProvider](/content/03-Routing/03-Router-Data-Provider.md)
