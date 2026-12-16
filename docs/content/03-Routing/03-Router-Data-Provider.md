---
title: "RouterDataProvider Reference"
sidebar_label: "RouterDataProvider"
slug: routing/router-data-provider
id: router-data-provider
sidebar_position: 3
description: "Configure RouterDataProvider in Catalyst: initialState hydration, fetcherArgs, config.disableCaching, nested route keys, MetaTag, and useRouterState."
---

# RouterDataProvider

Import `RouterDataProvider` from `"catalyst-core"` (`packages/catalyst-core/src/web-router/components/RouterDataProvider.tsx`) to wrap your application routes, coordinate `serverFetcher` / `clientFetcher`, hydrate server data, and expose Catalyst's router state context.

## Props

| Prop | Type | Description |
|------|------|-------------|
| `initialState` | `object` | Serialized SSR fetcher payload (`window.__ROUTER_INITIAL_DATA__`) used to hydrate the client without re-fetching |
| `fetcherArgs` | `object` | Extra shared context object (such as `{ store }`) passed as the second argument to `serverFetcher` and `clientFetcher` |
| `config` | `{ disableCaching?: boolean }` | Global provider configuration (`disableCaching: false` by default) |

> **Note:** `<MetaTag />` and [`useRouterState()`](/content/11-API%20Reference/01-Hooks/01-Route-Hooks.md#userouterstate) read from `RouterDataProvider` contexts and must be rendered inside `RouterDataProvider`.

## Basic & Redux Setup

```jsx title="src/js/routes/utils.js"
import { RouterDataProvider, MetaTag } from "catalyst-core";
import App from "@containers/App";
import routes from "./index";

export const preparedRoutes = ({ store, routerInitialState }) => {
  const getPreparedRoutes = (entries) =>
    entries.map((route, index) => {
      const Component = route.component;
      const routeToRender = {
        ...route,
        element: <Component key={index} />,
      };
      if (route.children) {
        routeToRender.children = getPreparedRoutes(route.children);
      }
      return routeToRender;
    });

  return [
    {
      element: (
        <RouterDataProvider
          initialState={routerInitialState}
          fetcherArgs={{ store }}
          config={{ disableCaching: false }}
        >
          <MetaTag />
          <App />
        </RouterDataProvider>
      ),
      children: getPreparedRoutes(routes),
    },
  ];
};
```

## Caching & Client Navigation Behavior

- **Disabling route caching**: Pass `config={{ disableCaching: true }}` to disable in-memory route payload caching across client navigations, or attach `disableCaching: true` on individual route configs; the route key wins over the provider config. After a server render, the first render in the browser uses the SSR `initialState` without running `clientFetcher`. `disableCaching` applies from the next client navigation on.
- **Query-string changes**: A navigation that changes only the query string runs `clientFetcher` for the new URL, for the page and for any layout route above it. `refetch()` from `useCurrentRouteData()` works even before the new URL has an entry.
- **Omitting `clientFetcher`**: If a route defines `serverFetcher` without `clientFetcher`, `RouterDataProvider` navigates on the client without triggering a network refetch and sets `useCurrentRouteData().data` to `null` for client transitions.
- **Route keys & security**: `RouterDataProvider` indexes cached route entries by sanitized pathname + search query (escaping HTML via `sanitize-html`) and prefixes parent routes that define nested `children` with `"index"` (for example `"index/dashboard"`).
- **Subpath context access**: `useRouterState()` reads `{ location, params, navigate, matchedRoutes }` directly from Catalyst's shared `OneMgRouterContext` inside `RouterDataProvider` (used internally by `catalyst-core/webmcp`).

## `ClientRouter` (`catalyst-core/router/ClientRouter`)

In `client/index.js`, initialize the browser router via the default export of `"catalyst-core/router/ClientRouter"` (`packages/catalyst-core/src/router/ClientRouter.ts`):

- Registers Catalyst's service worker automatically in production browser builds (`NODE_ENV === "production"`) when `navigator.serviceWorker` is supported, `OFFLINE_SNAPSHOTS_ENABLE` is not `false`, and the app is not running inside a native WebView (`window.NativeBridge` or `window.webkit.messageHandlers.NativeBridge`).
- Calls `createBrowserRouter(preparedRoutes(options))` with every property it is given and returns the browser router instance to pass into `<RouterProvider router={router} />`.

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

### With Redux store

`clientRouter` passes everything it is given to `preparedRoutes`. In the Redux and RTK templates, `client/index.js` passes the store, so the `fetcherArgs={{ store }}` set in `preparedRoutes` reaches `clientFetcher` as well as `serverFetcher`:

```jsx title="client/index.js (Redux)"
import { hydrationReady } from "catalyst-core";
import { RouterProvider } from "react-router/dom";
import { hydrateRoot } from "react-dom/client";
import { Provider } from "react-redux";
import clientRouter from "catalyst-core/router/ClientRouter";
import configureStore from "@store";

window.addEventListener("load", () => {
  hydrationReady().then(() => {
    const store = configureStore(window.__INITIAL_STATE__ || {});
    const router = clientRouter({ store, routerInitialState: window.__ROUTER_INITIAL_DATA__ });
    hydrateRoot(
      document.getElementById("app"),
      <Provider store={store}>
        <RouterProvider router={router} />
      </Provider>
    );
  });
});
```
