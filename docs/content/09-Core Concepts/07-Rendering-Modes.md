---
title: Rendering Modes
description: "Choose per route between streaming SSR, partial prerendering (PPR) with a cached shell, and a static full-page cache, and what each mode may depend on."
slug: rendering-modes
id: rendering-modes
---

# Rendering Modes

Every route in Catalyst renders in one of three modes. They trade off how fresh the content is against how cheap it is to serve — pick per route based on whether the content is personalized, semi-dynamic, or truly the same for everyone. PPR and static are explicit per-route opt-ins via `Component.renderMode`; an unset `renderMode` is the streaming default. PPR also needs `PPR_ENABLE: true` in `config.json` (default off), which doubles as its kill switch.

| Mode      | What's cached      | What's fresh per request          | Applies to bots | Data fetching API |
| --------- | ------------------- | ----------------------------------- | ---------------- | ------------------- |
| Streaming | Nothing              | Everything (data + render)          | Yes (always)      | `serverFetcher` / `clientFetcher` |
| PPR       | Document + route skeleton (`pprFallback`) | The whole app, rendered with this request's data | No (bots get streaming) | `serverFetcher` / `clientFetcher`, or `usePPRRouteData()` |
| Static    | The entire page      | Nothing, until the cache entry expires or is evicted | Yes               | `serverFetcher` / `clientFetcher` |

## Streaming (default)

The classic path: `serverFetcher` runs on every request, the fully-resolved tree is rendered with `renderToPipeableStream`, and the response streams to the client as it renders. This is what a route gets by default — no `renderMode` to set — and what bot/crawler requests always get regardless of any other mode.

```js
import { useCurrentRouteData } from "catalyst-core"

function LiveOrders() {
    const { data } = useCurrentRouteData()
    return <p>{data.orderCount} orders right now, fetched at {data.fetchedAt}</p>
}

// Runs on every single request — no shell, no cache, the whole page waits
// on this before anything renders.
LiveOrders.serverFetcher = async () => {
    return fetch("/api/live-order-stats").then((res) => res.json())
}

export default LiveOrders
```

Unlike PPR, there's no static/dynamic split here — the entire page is gated on `serverFetcher` resolving, every time. That's the tradeoff: simplest mental model (one fetch, one render, nothing cached), at the cost of paying full data-fetch + render latency on every request, for every visitor.

A `<Suspense>` boundary that is ready when the page starts streaming is written in place. One that is still pending is written as its fallback, and its content streams in later, so give that fallback the content's size to avoid a layout shift. Static pages are rendered in full, so all their boundaries are in place.

## Partial Prerendering (PPR)

Opt a route in by setting `renderMode` (and optionally a static skeleton) on its component, and turn PPR on with `PPR_ENABLE: true` in `config.json`:

```js
Home.renderMode = "ppr"
Home.pprFallback = <HomeSkeleton /> // what the cached shell shows until the app streams in
```

A PPR response is written in three parts:

1. **Shell**, prerendered once per `pathname | getPPRShellKey()` with `prerenderToNodeStream` and replayed from an in-memory LRU: the document (`<head>`, inlined CSS, preloads) and `pprFallback`. It is written as soon as `App.serverSideFunction` has run, before route data is fetched.
2. **App**, the postponed hole: resumed with `resumeToPipeableStream` when this request's `serverFetcher` data and any work `App.serverSideFunction` passed to `runInParallel` are ready, so existing fetchers work unchanged. A `runInParallel` failure goes to `onAppServerSideError` and the app renders with its status as `window.__STATUS_CODE__`.
3. **Trailer**: this request's `__INITIAL_STATE__`, router data, rendered `split()` keys, deferred CSS/JS, and any cookies/redirects set after the headers went out (replayed client-side; a late redirect is replayed only to a relative or `http(s)` URL, and any other is logged and dropped).

The whole app is inside the hole, so the shell never contains request data. Per-request markup in the app's custom Document (CSRF inputs, per-user scripts) must be wrapped in `<PPRDynamic>`. As a safety net, a shell that contains one of the request's cookie values (or a `|`, `:` or `.` separated part of one) of 12 or more characters is not cached. Shorter values are not checked, because short strings such as `1`, `true` or `en` also occur in ordinary markup and would stop every page from caching; keeping per-request values out of the shell is the app's job. On the client, wrap the hydrated root in `<PPRHydrationBoundary>` so it has a Suspense boundary at the same position as the server (apps created from the current templates already do). Without it hydration fails and the page re-renders on the client; on a PPR response the browser console then shows an error naming the fix.

```jsx
// server/document.js (custom Document): per-request markup stays out of the shared shell
import { PPRDynamic } from "catalyst-core"

<Body {...props}>
    <PPRDynamic>
        <input type="hidden" id="_csrf" value={csrfToken} />
    </PPRDynamic>
</Body>

// client/index.js
import { PPRHydrationBoundary } from "catalyst-core"

hydrateRoot(container, <PPRHydrationBoundary>{Application}</PPRHydrationBoundary>)
```

On a streaming (non-PPR) response both render their children as they are.

With a CSP nonce (`CSP_NONCE_ENABLE`, or `res.locals.cspNonce` set by the app), the shell is built with a placeholder in every nonce attribute and each response writes its own nonce in its place. Shells for requests with and without a nonce are cached apart.

Optional app hooks (`server/index.js`):

| Hook | Purpose |
| --- | --- |
| `getPPRShellKey({ req, res, store, matches })` | Added to the shell cache key for every request property the shell markup depends on (language, platform). Return `null`/`false` to serve the request on the streaming path. |
| `getPPRPreloadKey({ req, res, store })` | Request properties that change image URLs but not the shell (e.g. device pixel ratio). Keys learned LCP image preloads (see below). |
| `beforePPRFlush({ req, res, store })` | Last point to set headers/cookies before the shell is written (e.g. create a CSRF token). Must be synchronous: its return value is not awaited. |

Config (`config.json`): `PPR_ENABLE` (default `false`), `PPR_SHELL_CACHE_MAX` (50), `PPR_SHELL_BUILDS_MAX` (8 shell prerenders at a time; a miss beyond that takes the streaming path), `PPR_RESUME_TIMEOUT_MS` (15000; on timeout the rest renders on the client), `PPR_PRERENDER_SETTLE_MS` (50), `PPR_PROGRESSIVE_CHUNK_SIZE`, `PPR_LEARN_PRELOADS` (default on; turns learned preloads off for every route), `PPR_REVEAL_THROTTLE` (default off: resumed content is revealed without React 19.2's 300 ms batching).

**Learned LCP preloads.** The shell is built before route data exists, so the priority image React preloads (an `<img fetchPriority="high">` or `ReactDOM.preload(..., { fetchPriority: "high" })`) would only reach the browser with the resumed app. A route can opt in to having it in the shell's `<head>`:

```js
Home.pprLearnPreloads = true // only if the priority image is the same for every visitor
```

Catalyst records the priority image preloads each response for the route wrote, and once two responses in a row for the same key (shell key + `getPPRPreloadKey`) agree, later responses preload them from the `<head>`. Two responses can come from one visitor reloading the page, so a route whose priority image depends on the user (an avatar, a personalized banner) must not opt in: its image would be preloaded for everyone. Off by default.

Bots, requests with native safe-area headers (`X-Safe-Area-*`), `getPPRShellKey` returning `null`, a shell that could not be built (retried after 60 s) and `PPR_ENABLE=false` all take the streaming path. Requires React 19.2 (`resume` APIs): on an older React, PPR routes take the streaming path and the server logs one error.

**Status codes and redirects on PPR responses.** The status line and headers go out with the shell, before route data is fetched, so where a status or redirect is decided matters:

| Set in | What the client gets |
| --- | --- |
| `onRouteMatch` or `App.serverSideFunction` (runs before the shell) | A real HTTP status and `Location` header, as on the streaming path |
| A `serverFetcher`, or anything else after the shell is written | Status `200`. A redirect is replayed in the browser from the trailer (see above), so clients that don't run JavaScript don't follow it; a failure renders the app's error state, with the real code in `window.__STATUS_CODE__` |

Cookies follow the same rule. One set or cleared after the shell is written is replayed by a script in the browser, which cannot touch an `httpOnly` cookie, so set and clear session cookies (a logout, for example) in `onRouteMatch` or `App.serverSideFunction`.

Anything that must be a real `301`, `302`, `404` or `410` for caches and crawlers (a moved or removed product, for example) has to be decided in `onRouteMatch` or `App.serverSideFunction`, or the route should stay on streaming. Bots always take the streaming path, so they get the real codes either way.

**Meta tags on PPR responses.** The `<head>` goes out with the shell, which every visitor shares, so it can't hold tags built from this request's data:

- The shell's `<title>` comes from the route's `setMetaData` called with no route data (`{}`), so `data` in its second argument is `undefined`. Return a generic title when the data is missing; `<MetaTag />` sets the title built from the data once the page has hydrated.
- Other tags from `setMetaData` (description, canonical, Open Graph) are rendered by `<MetaTag />` with the app, so on a PPR response they arrive in the `<body>`.

Bots take the streaming path and get every tag in the `<head>`. A route whose `<head>` must be complete for every client (link previews from tools that send a browser user agent, for example) should stay on streaming.

### `usePPRRouteData()`

Components can also read data with `usePPRRouteData(fetcher)` (React `use()`). It suspends without calling the fetcher while the shell is prerendered, caches per request on the server (never across users), and seeds the client from `window.cachedData` so hydration does not refetch. It works on the streaming path too. Results are keyed by path and query (the query sorted), so a client navigation from `?q=a` to `?q=b` fetches again.

**Caveat:** the cache is keyed by URL, not per call site. If a route calls it more than once with different fetchers, the second call reuses the first call's result. Fetch everything the route needs in a single call.

### Other PPR helpers

| Export | Use |
| --- | --- |
| `usePPRPhase()` | `"prerender"` while the server builds the shared shell, `"resume"` while it renders a request on a PPR route, and `null` on the streaming path and in the browser |
| `useIsPPRShell()` | `true` only while the server builds the shared shell. Use it to leave per-request markup out of the shell |
| `clearPPRCache()` | Browser only. Drops the data `usePPRRouteData` has cached, so the next render fetches again. Call it after a mutation, and when the signed-in user changes without a full page load, because the data is cached by URL |

All three are imported from `catalyst-core`.

## Static (full-page cache)

For content that's genuinely identical for every visitor — marketing pages, pricing, docs — opt a route into full-page caching by setting `renderMode` on its component:

```js
StaticDemo.serverFetcher = async () => {
    return { generatedAt: new Date().toISOString() }
}

StaticDemo.renderMode = "static"
```

The entire page — not just a shell — is rendered once (via `prerenderToNodeStream` with no abort/postpone, so it waits for the whole tree, including `serverFetcher` data, to fully resolve) and cached in full, keyed by pathname plus the sorted query string. Every later request, bots included, runs `App.serverSideFunction` (so its redirects, auth checks and cookies still apply) and then replays those bytes with no data fetch and no render.

Requests with a CSP nonce in `res.locals.cspNonce` (including every request when `CSP_NONCE_ENABLE` is on) or native safe-area headers are rendered fresh instead.

The first request's page, including its store state, is sent to every later visitor of that URL. Use static mode only when the HTML is the same for everyone: nothing may depend on the user, session, cookies, auth headers, locale or `Accept-Language`, device or user agent, or an A/B bucket. `App.serverSideFunction` still runs on every request, so redirects and auth checks there apply, but anything it puts in the store is only rendered for the request that fills the cache. Catalyst has one safety net, and it is best effort: a page that contains one of the request's cookie values of 12 or more characters is not cached (the same check as for PPR shells). Shorter values, and content derived from a cookie or header rather than copied from it, are not detected.

`renderMode` is read from the matched route's component. On a directly imported component, set it on the component as above. When the route is wrapped with `split()`, set it on the wrapper too: the server checks it synchronously and can't await the lazy import.

```js
import { split } from "catalyst-core"

const StaticDemo = split(() => import("@containers/StaticDemo/StaticDemo"))
StaticDemo.renderMode = "static"
```

**Refreshing the cache during development:** append `?__refresh_static_cache` to the URL to force one request to bypass the cache and re-render (which also repopulates that route's cache entry with the new output). This only works when `NODE_ENV !== "production"` — in production the query param is ignored and the cached page is always served, since a client-controlled way to force a full re-render would defeat the point of the cache.

The cache is in-process and per-server, bounded by `STATIC_PAGE_CACHE_MAX` pages (default 50) and `STATIC_PAGE_CACHE_MAX_BYTES` of HTML (default 64 MiB; least recently used pages are evicted first, a page larger than the whole budget is not cached). Set `STATIC_PAGE_CACHE_TTL_MS` to render a page again on the first request after it is that old; unset, a page stays until it is evicted. It's cleared on restart/redeploy, and (like the PPR shell cache) isn't currently exposed as a public API for a consuming app to clear programmatically at runtime.

## x-rendering-mode reference

PPR and static responses carry an `x-rendering-mode` header useful for debugging which path served a given request. Streaming responses carry **no such header at all**.

| Value                    | Meaning                                                    |
| -------------------------- | ------------------------------------------------------------- |
| *(header absent)*          | Streaming: classic path, rendered fresh, nothing cached        |
| `ppr-miss`                 | PPR: shell built for this request (and cached), app resumed   |
| `ppr-hit`                  | PPR: shell served from cache, app resumed with this request's data |
| `static-cache-miss`        | Static: no cache entry (or dev bypass) — rendered fresh        |
| `static-cache-hit`         | Static: entire response served from cache                     |
