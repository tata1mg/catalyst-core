---
title: "Catalyst Route & Router Hooks"
sidebar_label: "Route Hooks"
description: "Reference for Catalyst route hooks (useRouterData, useCurrentRouteData, useRouterState) and registering route tools with useTool."
slug: route-hooks
id: route-hooks
---

# Route Hooks

Import route-data and Catalyst router context hooks from `"catalyst-core"`. For agent-facing tools bound to the current route, see `useTool` in [WebMCP Integration](/content/20-WebMCP.md).

## `useRouterData`

Returns the route-data dictionary for all matched routes in the current `RouterDataProvider` tree, keyed by the matched path plus the query string as it appears in the URL, HTML-escaped (`&` becomes `&amp;`). Routes that define nested `children` get an `"index"` prefix. In the browser the map also keeps entries for pages visited earlier.

```javascript
import { useRouterData } from "catalyst-core";

function Layout() {
  const routerData = useRouterData();
  return <pre>{JSON.stringify(Object.keys(routerData || {}))}</pre>;
}
```

See [RouterDataProvider](/content/Routing/routing/router-data-provider) for route-key rules, HTML-escaped string sanitization, and caching configuration.

## `useCurrentRouteData`

Reads fetcher state and data resolved by `serverFetcher` or `clientFetcher` for the active matched route inside `RouterDataProvider` (returns `undefined` if called outside `RouterDataProvider`).

### Return Value

| Property | Type | Description |
|----------|------|-------------|
| `data` | `any` | Resolved fetcher payload (`null` on client navigation when the route omits `clientFetcher`) |
| `error` | `Error \| null` | Error thrown by `serverFetcher` or `clientFetcher` |
| `isFetching` | `boolean` | `true` while a `clientFetcher` or `refetch` call is in flight |
| `isFetched` | `boolean` | `true` after initial route data resolves |
| `refetch` | `(args?) => Promise<void>` | Re-runs the route's `clientFetcher` with optional override arguments and writes the result to router state (read the updated payload from `data`, not the return value). Works also when the current URL has no entry yet, for example right after a query-string change |
| `clear` | `(waitMs?) => void` | Resets the current route's entry back to its initial state (`INITIAL_DATA_STATE`), optionally after a delay in milliseconds (default `0`) |

### Usage

```javascript
import { useEffect, useState } from "react";
import { useCurrentRouteData } from "catalyst-core";

function ProductList() {
  const { data, error, isFetching, refetch, clear } = useCurrentRouteData();
  const [page, setPage] = useState(1);

  useEffect(() => {
    refetch({ page });
  }, [page]);

  useEffect(() => () => clear(), []);

  if (isFetching && !data) return <p>Loading...</p>;
  if (error) return <p>{error.message}</p>;

  return (
    <div>
      <button onClick={() => setPage((p) => p + 1)}>Next page</button>
      <pre>{JSON.stringify(data)}</pre>
    </div>
  );
}

ProductList.clientFetcher = async ({ params }, _ctx, extra = { page: 1 }) => {
  const res = await fetch(`/api/products?page=${extra.page}&category=${params.category || "all"}`);
  return res.json();
};
```

## `useRouterState`

Added in `1.0.2`. Returns Catalyst's own internal router context so code loaded via separate `catalyst-core` subpaths (`catalyst-core/webmcp`) can read route state reliably even if Vite/Node resolves another copy of `react-router`. Throws `useRouterState must be used within a RouterDataProvider` outside `RouterDataProvider`.

In normal app components, continue using `useLocation`, `useParams`, and `useNavigate` directly from `react-router`.

```javascript
import { useRouterState } from "catalyst-core";

function RouteDebugBadge() {
  const { location, params, matchedRoutes } = useRouterState();
  return <span>{location.pathname} ({matchedRoutes.length} matched, params: {Object.keys(params).length})</span>;
}
```

### Related Hook: `useTool`

Register route-scoped or component-scoped interactive tools for AI agents using `useTool` from `"catalyst-core/webmcp"`:

- See [WebMCP Integration](/content/20-WebMCP.md) for `WebMcpProvider`, `useTool(spec, deps?)`, and `WebMcpError`.
