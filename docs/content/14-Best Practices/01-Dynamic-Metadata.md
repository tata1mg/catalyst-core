---
title: "SEO and Dynamic Metadata in Catalyst"
sidebar_label: "SEO"
description: "Return the right titles and meta tags in the initial server-rendered HTML with setMetaData on route components, so search engines see them."
slug: seo
id: seo
---

# SEO

Catalyst renders pages through SSR, so metadata should be treated as part of the route contract rather than an afterthought. Good SEO in Catalyst starts with returning the right metadata for the right route on the server.

## Core Practice

Define metadata on the route component with `setMetaData` so search engines receive the correct tags in the initial HTML.
> **Warning:** `setMetaData` must return an array, not an object. If you return an object, it breaks silently in the background without throwing any error, but your titles and meta tags won't show up.

`setMetaData(routeData, route)` takes two arguments. The first is the same keyed map that `useRouterData()` returns: one entry per route, keyed by pathname plus query string, with the query HTML-escaped (`&` becomes `&amp;`) and routes that have `children` keyed `"index/..."`. In the browser the map also keeps the pages visited earlier in the session, plus a `refetch` function. The second is the route the function belongs to:

| Field | Description |
|-------|-------------|
| `data` | The route's fetched data |
| `error` | The route's fetcher error |
| `isFetching`, `isFetched` | The route's fetch state |
| `params` | The matched URL params |
| `location` | `{ pathname, search }` of the URL being rendered |

`data`, `error` and the two flags come from the route's own entry in the map, so a parent route with `children` gets its own entry and the page gets the page's. The second argument has the same shape on the server and in the browser.

```jsx title="src/js/containers/Home/Home.js"
function HomePage() {
  return <div>Homepage</div>;
}

HomePage.serverFetcher = async () => {
  const response = await fetch("https://api.example.com/home");
  return response.json(); // { title, description }
};

HomePage.clientFetcher = HomePage.serverFetcher;

HomePage.setMetaData = (routeData, { data: page }) => [
  <title key="title">{page?.title || "Home"}</title>,
  <meta
    key="description"
    name="description"
    content={page?.description || "Default description"}
  />,
];

export default HomePage;
```

After a client navigation `setMetaData` runs before the route's data has arrived. Until the route has an entry, `data` and `error` are `undefined` and both flags are `false`, so always provide a fallback. Register the page with `split()` in `src/js/routes/index.js`, or its fetchers never run and `data` stays empty.

`<MetaTag />` renders the returned tags, and it must be placed inside `RouterDataProvider` (the scaffold already does this in `src/js/routes/utils.js`):

```jsx
<RouterDataProvider config={{}} initialState={routerInitialState}>
  <MetaTag />
  <App />
</RouterDataProvider>
```

## What to Set Per Route

- a unique `<title>`
- a meaningful meta description
- a canonical URL for pages that can appear through multiple entry paths
- Open Graph and Twitter tags for shareable pages

## Production Guidance

- Generate metadata from the same server data used to render the page so content and metadata do not drift.
- Keep canonical URLs stable across pagination, filters, and campaign params.
- Avoid generic titles such as `Home` or `Product` on content-rich routes.
- Ensure the SSR output contains useful above-the-fold text, not just a shell and client-side placeholders.
- Use one clear primary title per page and keep the metadata focused on user intent.

## Common Mistakes

- setting metadata only after hydration
- reusing the same title and description across many routes
- generating canonicals from unstable query params
- omitting social tags on pages that are frequently shared externally
- returning an object instead of an array
- returning a single JSX element without wrapping it in an array

## Related Docs

- [SSR Lifecycle](/content/11-API%20Reference/04-SSR-Lifecycle.md)
- [Data Fetching](/content/data-fetching)
