---
title: "Defining Routes in Catalyst"
sidebar_label: "Defining Routes"
slug: routing/index
id: definingRoutes
sidebar_position: 1
description: "Define basic, nested and dynamic routes in src/js/routes/index.js with React Router v7, and attach data fetchers to route components in Catalyst."
---

# Defining Routes

This page documents Catalyst `1.x` (current release `1.3.2`). Route components and hooks come from `react-router`, which
Catalyst declares as a peer dependency; `catalyst-core` itself exports `RouterDataProvider`,
`MetaTag`, and `split`. In legacy `0.2.x` applications, the same route model is provided by
`@tata1mg/router`.

Routes are defined in `src/js/routes/index.js`. Catalyst builds on [React Router v7](https://reactrouter.com) for routing.

> **Important:** Wrap each route component with `split()` and pass it as `component` (not `element`). Catalyst runs `serverFetcher`, `clientFetcher` and reads `setMetaData` only for components created with `split()`. A plain `element: <Home />` renders, but its fetchers and metadata are ignored. `preparedRoutes` in `src/js/routes/utils.js` turns `component` into an `element` for React Router.

> **Note:** Do not prefix child routes with a slash. Use `"settings"` not `"/settings"`.

---

## Basic Routes

```javascript title="src/js/routes/index.js"
import { split } from "catalyst-core";

const Home = split(() => import("@containers/Home/Home"));
const About = split(() => import("@containers/About/About"));
const Product = split(() => import("@containers/Product/Product"));

const routes = [
  {
    path: "/",
    end: true,
    component: Home,
  },
  {
    path: "/about",
    component: About,
  },
  {
    path: "/product/:id",
    component: Product,
  },
];

export default routes;
```

---

## Nested Routes

```javascript title="src/js/routes/index.js"
import { split } from "catalyst-core";

const Dashboard = split(() => import("@containers/Dashboard/Dashboard"));
const Settings = split(() => import("@containers/Settings/Settings"));
const Profile = split(() => import("@containers/Profile/Profile"));

const routes = [
  {
    path: "/dashboard",
    component: Dashboard,
    children: [
      {
        path: "settings",  // /dashboard/settings
        component: Settings,
      },
      {
        path: "profile",   // /dashboard/profile
        component: Profile,
      },
    ],
  },
];

export default routes;
```

---

## Dynamic Routes

Use `:param` syntax for dynamic segments:

```javascript
// UserProfile, Comment and Documentation are created with split(), as above
const routes = [
  {
    path: "/user/:userId",        // matches /user/123
    component: UserProfile,
  },
  {
    path: "/post/:postId/comment/:commentId",  // multiple params
    component: Comment,
  },
  {
    path: "/docs/*",              // catch-all
    component: Documentation,
  },
];
```

---

## Adding Data Fetching

Attach `clientFetcher` and `serverFetcher` functions to the page component, in the page's own file. `split()` copies them (and `setMetaData`) onto the route component when the page module loads. See [Data Fetching](/content/data-fetching) for details.

```javascript title="src/js/containers/Home/Home.js"
const Home = () => <div>Home</div>;

Home.clientFetcher = async ({ params }) => {
  const response = await fetch("/api/data");
  return response.json();
};

Home.serverFetcher = async ({ params }) => {
  const response = await fetch("https://api.example.com/data");
  return response.json();
};

export default Home;
```
