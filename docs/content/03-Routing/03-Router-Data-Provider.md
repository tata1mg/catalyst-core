---
title: "RouterDataProvider Reference"
sidebar_label: "RouterDataProvider"
slug: routing/router-data-provider
id: router-data-provider
sidebar_position: 3
description: "Wrap your Catalyst app in RouterDataProvider to run route fetchers, hydrate server data on the client and pass a Redux store to fetchers."
---

# RouterDataProvider

Import `RouterDataProvider` from `catalyst-core` in `1.x`. Legacy `0.2.x` applications import it
from `@tata1mg/router`; do not install that package in a `1.x` application.

The `RouterDataProvider` component wraps your application and manages data fetching for routes. It executes fetchers on route changes and provides data to child components.

---

## Props

| Prop | Type | Description |
|------|------|-------------|
| `initialState` | `object` | Initial data state, used to hydrate client with server data |
| `fetcherArgs` | `object` | Second argument of every `clientFetcher` call in the browser |
| `config` | `object` | Global options. `config.disableCaching: true` asks for `clientFetcher` to run again on every visit instead of reusing stored data; a route's own `disableCaching` key wins over it. See [Caching](/content/data-fetching#caching) for a current limitation |

On the server the `fetcherArgs` prop is not used: every `serverFetcher` gets `{ store }`, the request's store, as its second argument.

> **Note:** `<MetaTag />` renders the tags returned by each route's `setMetaData`. It reads route data from context, so it must be rendered inside `RouterDataProvider`. See [SEO](/content/Best%20Practices/seo).

---

## Basic Usage

This is the shape of `src/js/routes/utils.js` in a new app. React Router renders a route's `element`, so `getPreparedRoutes` turns each route's `component` into an `element` before the routes reach the router:

```jsx title="src/js/routes/utils.js"
import React from "react";
import { RouterDataProvider, MetaTag } from "catalyst-core";
import App from "@containers/App";
import routes from "./index.js";

const getPreparedRoutes = (routes) =>
  routes.map((route, index) => {
    const Component = route.component;
    const routeToRender = { ...route, element: <Component key={index} /> };
    if (route.children) {
      routeToRender.children = getPreparedRoutes(route.children);
    }
    return routeToRender;
  });

export const preparedRoutes = ({ routerInitialState }) => {
  return [
    {
      element: (
        <RouterDataProvider
          initialState={routerInitialState}
          fetcherArgs={{}}
          config={{}}
        >
          <MetaTag />
          <App />
        </RouterDataProvider>
      ),
      children: getPreparedRoutes(routes),
    },
  ];
};

// Catalyst's server reads the raw route table through this export.
export const getRoutes = () => routes;
```

---

## With Redux Store

The redux and RTK templates pass the store through `fetcherArgs` (with `getPreparedRoutes` and the imports as above):

```jsx title="src/js/routes/utils.js"
export const preparedRoutes = ({ store, routerInitialState }) => {
  return [
    {
      element: (
        <RouterDataProvider
          initialState={routerInitialState}
          fetcherArgs={{ store }}
          config={{}}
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

Access in fetchers:

```javascript
HomePage.serverFetcher = async ({ params }, { store }) => {
  return store.dispatch(fetchPageData());
};
```

In the browser, `clientRouter()` from `catalyst-core/router/ClientRouter` currently passes only `routerInitialState` to `preparedRoutes`, so `store` is `undefined` here and `store.dispatch` throws inside `clientFetcher`. Until that is fixed, return the data from `clientFetcher` and dispatch it from the page with `useDispatch()`, or check `store` before using it.
