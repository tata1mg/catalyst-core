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
| `fetcherArgs` | `object` | Arguments passed to all fetcher functions |
| `config` | `object` | Global configuration options |

> **Note:** `<MetaTag />` renders the tags returned by each route's `setMetaData`. It reads route data from context, so it must be rendered inside `RouterDataProvider`. See [SEO](/content/Best%20Practices/seo).

---

## Basic Usage

```jsx title="src/js/routes/utils.js"
import { RouterDataProvider, MetaTag } from "catalyst-core";
import App from "@containers/App";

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
      // `routes` is the array from src/js/routes/index.js, where each route uses
      // `split()`. The scaffold maps `component` to `element` before this point.
      children: routes,
    },
  ];
};
```

---

## With Redux Store

Pass the Redux store through `fetcherArgs` to make it available in fetchers:

```jsx title="src/js/routes/utils.js"
import { RouterDataProvider, MetaTag } from "catalyst-core";
import App from "@containers/App";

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
      // `routes` is the array from src/js/routes/index.js, where each route uses
      // `split()`. The scaffold maps `component` to `element` before this point.
      children: routes,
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
