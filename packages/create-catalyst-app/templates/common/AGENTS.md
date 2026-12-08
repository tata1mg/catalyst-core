# Working in this Catalyst app

Catalyst (`catalyst-core`) is a server-rendered React framework. One codebase runs as a website and, inside Catalyst's native shell, as an Android and iOS app. Catalyst is not Next.js: there is no file-based routing, no `app/` or `pages/` folder and no server components.

Use what Catalyst provides before writing your own version of it. To see what it provides, read the installed package: `node_modules/catalyst-core/dist` and its `.d.ts` files show exactly what this version exports.

Before you finish, run `npm run build` and `npm run lint`, and fix what they report, warnings included.

## What the build and the linter will not tell you

- Load every page with `split()` from `catalyst-core`, as `src/js/routes/index.js` does. A page that is imported directly never runs its fetchers. `split()` is also Catalyst's lazy loading for a component inside a page: `split(() => import("./Reviews"), { ssr: false, fallback: <p>Loading…</p> })`. Do not write your own lazy loader.
- A page loads its data with `Page.serverFetcher` (first request, on the server) and `Page.clientFetcher` (navigation, in the browser). Define both, and read the result with `useCurrentRouteData()`.
- `searchParams` is a plain object in `serverFetcher` and a `URLSearchParams` in `clientFetcher`.
- `Page.setMetaData = (routeData) => [<title key="title">…</title>]` sets the head tags. `routeData` is a map keyed by URL path, such as `{ "/products/1": { data, error } }`, and in the browser it also holds pages visited earlier. Pick the entry for the current path.
- A route with `path: "*"` is the not-found page, and the server answers 404 for it. `offline: true` on a route makes it available offline after a first visit; do not write a service worker. Service workers and offline routes exist only in a production build.
- Every key in `config/config.json` is `process.env.<KEY>` on the server. Browser code sees a key only if it is listed in `CLIENT_ENV_VARIABLES`, and anything listed there is public. Rebuild after a change. There are no `.env` files.
- Native app settings live under `WEBVIEW_CONFIG` in the same file. An invented key is ignored without an error, so use the documented names.
- Device features are hooks from `catalyst-core/hooks` (camera, file picker, notifications, video stream, safe area and others). Use them in place of browser APIs. Most fall back to a web API in a browser, so a page that works in the browser has not been shown to work in the native app.
- A page offers an action to AI agents with `useTool` from `catalyst-core/webmcp`, not with a function on `window`.
- Check a page in the server-rendered HTML and again after navigating to it inside the app. The two use different fetchers.

## When you need more

For more detail on how to use something in Catalyst, or to learn more about the framework, set up and use the Catalyst MCP server. Run `npx create-catalyst-app catalyst-mcp` in this folder, then add the entry it prints to your MCP client. Its tools answer questions about Catalyst (`query_knowledge`), help with a failing build or app (`debug_issue`) and check `config/config.json` (`check_config`).
