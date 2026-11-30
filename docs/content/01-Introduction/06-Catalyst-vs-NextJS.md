---
title: "Catalyst vs Next.js: Differences and Migration"
slug: catalyst-vs-nextjs
id: catalyst-vs-nextjs
description: "Compare Catalyst and Next.js as React SSR frameworks: routing, data fetching, server model and native app output, plus how to migrate."
---

# Catalyst vs Next.js

Catalyst and Next.js both render React on a server. They make different choices about routing, data loading and what else the project can ship. This page compares only what the Catalyst docs describe. It does not cover every Next.js feature, and it makes no performance claims.

## At a glance

| Area | Next.js (as described in the migration guide) | Catalyst |
|------|-----------------------------------------------|----------|
| Routing | File-based (`pages/`, or the App Router) | A route configuration in `src/js/routes/index.js`, in React Router style |
| Server data (SSR) | Async Server Components in the App Router | `serverFetcher` on the route component |
| Client navigation data | Depends on your setup | `clientFetcher`, read with `useCurrentRouteData` |
| API routes | `pages/api/` | Express-based `server/` directory with middleware |
| Server components | App Router supports RSC with `'use client'` | Traditional React components with separate fetchers |
| Native Android and iOS apps | Not part of the framework | Built in, through a WebView shell and the CLI |

The Next.js column draws on the [migration guide](/content/Migration/NextJS-to-Catalyst), which is where the Catalyst docs describe the two side by side.

## Routing

Next.js derives routes from the file system. Catalyst lists them in a route configuration, with nested `children` and layouts, and dynamic segments written as `:id` or `*`. This is explicit, and the whole route tree is in one place. See [Defining Routes](/content/Routing/routing/index) and [Navigation](/content/Routing/navigation).

## Data fetching

In the Next.js App Router, a component can be `async` and fetch data directly. In Catalyst, the component stays an ordinary React component. Data comes from two functions attached to it:

- `serverFetcher` runs during SSR and only on the server.
- `clientFetcher` runs during client-side navigation.

The page reads the result with `useCurrentRouteData`, which also exposes `isFetching`, `error` and `refetch`. The cost is a little more ceremony per route. The benefit is that the server/client split is explicit. See [Data Fetching](/content/data-fetching) and [Router Data Provider](/content/Routing/routing/router-data-provider).

## Server model

Catalyst runs on an Express-based Node server (Node 22.12 or newer) and builds with Vite. You can add Express middleware ([Adding Express Middlewares](/content/Guides%20and%20Tutorials/adding-express-middlewares)) and export lifecycle hooks from `server/index.js`, such as `onRouteMatch` and `onRenderError` ([SSR Lifecycle](/content/API%20Reference/ssr-lifecycle)). HTML is streamed using React streaming SSR.

## Where Catalyst differs most: native apps

The main reason to pick Catalyst over a general web framework is the universal app. The same React app can be built as an Android and iOS app that hosts your deployed site in a native WebView, with hooks for the camera, files, haptics and notifications. See [Universal App](/content/Introduction/universal-app) and [React SSR Framework for Web, iOS and Android](/content/Introduction/react-ssr-framework).

If you only need a website, that advantage does not apply, and the choice comes down to the routing and data model you prefer.

## What this page does not compare

The Catalyst docs do not benchmark against Next.js, so no speed numbers appear here. Other Next.js features, such as its image component, static generation or its hosting integrations, are outside what the Catalyst docs cover. Check the Next.js documentation for those, and test your own app before deciding.

## Moving an existing Next.js app

The [Next.js to Catalyst migration guide](/content/Migration/NextJS-to-Catalyst) walks through project setup, converting `pages/` into a route configuration, moving API routes to `server/`, and rewriting App Router data fetching into fetchers. Do the migration in a new folder, as the guide advises. [Installation](/content/Guides%20and%20Tutorials/First%20Catalyst%20App/installation) covers creating the project.
