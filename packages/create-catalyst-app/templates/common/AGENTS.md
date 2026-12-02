# Working in this Catalyst app

Catalyst (`catalyst-core`) is a server-rendered React framework. One codebase runs as a website and, inside Catalyst's native shell, as an Android and iOS app. Catalyst is not Next.js: there is no file-based routing, no `app/` or `pages/` folder and no server components.

Use what Catalyst provides before writing your own version of it. Most mistakes in Catalyst apps are a hand-written copy of something the framework already does (data loading, lazy loading, head tags, offline, native features).

## Commands

- `npm run start` runs the dev server. `npm run build` makes a production build and `npm run serve` serves it.
- `npm run android` and `npm run ios` build and run the native app. `npm run android:release` and `npm run ios:release` make the store builds.
- Add `-- --verbose` to any command for full output.
- Errors carry a code such as `PREFLIGHT-009` with a hint. Read the hint first; it usually names the file to fix.
- Service workers and offline routes exist only in a production build, not under `npm run start`.

## Where things live

Catalyst loads these files by path. Do not move or rename them.

| Path                                 | What it is                                                  |
| ------------------------------------ | ----------------------------------------------------------- |
| `config/config.json`                 | All configuration. There are no `.env` files                |
| `src/js/routes/index.js`             | The list of routes                                          |
| `src/js/routes/utils.js`             | Route preparation. Rarely needs changes                     |
| `src/js/containers/App/index.js`     | The app shell: layout, providers, `<Outlet />`              |
| `src/js/containers/<Name>/<Name>.js` | Pages                                                       |
| `client/index.js`                    | Browser entry and hydration                                 |
| `client/styles.js`                   | Imports of global styles                                    |
| `server/document.js`                 | The outer HTML document (`Head`, `Body`)                    |
| `server/server.js`                   | Express middleware and API routes, in `addMiddlewares(app)` |
| `server/index.js`                    | Server lifecycle hooks, as named exports                    |
| `public/`                            | Files served as they are                                    |

Import aliases come from `_moduleAliases` in `package.json`: `@containers`, `@routes`, `@server`, `@config`, `@css`, `@api`. Add new ones there.

## Routes and pages

- A route is `{ path, component }` in `src/js/routes/index.js`. Nested routes go in `children`.
- Load every page with `split()`: `const Home = split(() => import("@containers/Home/Home"))`. A page that is imported directly never runs its fetchers.
- A route with `path: "*"` is the not-found page. The server answers 404 for it.
- `offline: true` on a route makes it available offline after a first visit. Do not write a service worker.
- `Link`, `Outlet`, `useParams` and `useNavigate` come from `react-router`. Use `Link` for links inside the app; a plain `<a href>` reloads the page.
- Headers, footers and providers that stay on screen belong in the app shell, not in each page.

## Lazy loading

- `split()` from `catalyst-core` is Catalyst's lazy loading. `split(() => import("./Thing"))` gives a component whose code is a separate chunk, loaded when it is needed. Use it for pages and components alike. Do not write your own lazy loader.
- For a component inside a page, pass options: `split(() => import("./Reviews"), { ssr: false, fallback: <p>Loading…</p> })`. With `ssr: false` it is left out of the server HTML and its chunk is fetched when it comes near the viewport. `fallback` is shown until then.

## Data

- A page loads its data with two functions on the component. `Page.serverFetcher` runs on the server for the first request. `Page.clientFetcher` runs in the browser when the user navigates to the page. Define both, or the page has no data on one of the two paths.
- `serverFetcher` receives `({ req, res, route, params, searchParams })`. `clientFetcher` receives `({ route, params, searchParams, location, navigate })`. There is no `location` or `navigate` on the server.
- `searchParams` is a plain object on the server (`searchParams.page`) and a `URLSearchParams` in the browser (`searchParams.get("page")`). Handle both.
- Read the result in the page with `useCurrentRouteData()` from `catalyst-core`. It returns `{ data, error, isFetching, isFetched, refetch, clear }`. `refetch(args)` runs `clientFetcher` again.
- A change to only the query string (`/list?page=1` to `/list?page=2`) does not run `clientFetcher`, and `refetch()` does nothing after it. Do not drive search, filters or paging through the fetcher with query params. Load what the page needs in the fetcher and filter or page it in the component with `useSearchParams` from `react-router`, or put the value in the path (`/list/2`).
- Do not load page data with `fetch` in `useEffect`. The server would render the page without it.
- On the server, call the app's own API with an absolute URL built from `process.env.NODE_SERVER_HOSTNAME` and `process.env.NODE_SERVER_PORT`. In the browser a relative URL is enough.
- `App.serverSideFunction` in the app shell runs on every server request, before the page's fetcher.
- Keep page data in fetchers. Use a global store only for state shared across pages, such as the signed-in user or a cart.

## Head tags

- `Page.setMetaData = (routeData) => [<title key="title">…</title>, <meta key="description" … />]` sets the page's head tags on the server and on navigation. Give every tag a `key`.
- `routeData` is a map keyed by URL path, such as `{ "/products/1": { data, error } }`. It is not the fetched value itself. In the browser the map also holds pages visited earlier, so pick the entry for the current path.
- Do not set `document.title` in an effect.

## Configuration

- Every key in `config/config.json` is available on the server as `process.env.<KEY>`.
- Browser code sees a key only if it is also listed in `CLIENT_ENV_VARIABLES`. Anything listed there is public, so never list a secret.
- Rebuild after changing either.
- Settings for the native app live under `WEBVIEW_CONFIG` in the same file: `appId`, `appName`, `url`, `accessControl`, `splashScreen`, and `android` and `ios` blocks. Use the documented key names; an invented key is ignored without an error.

## Styles and assets

- Global styles go in `src/static/css/base` and are imported in `client/styles.js`.
- Styles for one component go next to it as `Name.module.css` or `Name.module.scss` (scoped), or as a plain `.css` or `.scss` file.
- Files in `public/` are served from the root: `public/images/logo.png` is `/images/logo.png`. Import an image from source when it is part of the UI, so it is fingerprinted.
- Native assets are found by location, not by config: app icons in `public/android/appIcons/` and `public/ios/appIcons/`, splash images in `public/android/` and `public/ios/`, the offline fallback at `public/offline.html`.

## Server

- Express middleware and API routes go in `addMiddlewares(app)` in `server/server.js`.
- Lifecycle hooks are named exports from `server/index.js`: `preServerInit`, `onRouteMatch`, `onAppServerSideSuccess`, `onAppServerSideError`, `onFetcherSuccess`, `onFetcherError`, `onRenderError`, `onRequestError`. A hook placed inside `export default { … }` is never called.
- Handle a failing fetcher once in `onFetcherError`, not with `try/catch` in every fetcher.
- Request hooks are not awaited. Keep them synchronous, and read the path from `req.originalUrl`.
- Code that touches `window` or `document` must not run during the server render. Put it in an effect or behind a `typeof window !== "undefined"` check.

## Native features

- Native features are React hooks from `catalyst-core/hooks`: `useCamera`, `useFilePicker`, `useNotification`, `useVideoStream`, `useSafeArea`, `useDeviceInfo`, `useNetworkStatus`, `useHapticFeedback`, `useIntent`, `useGoogleSignIn`, `useDataProtection`, `useNativeTransition`, and the permission hooks. Use them in place of browser APIs such as a file input, `getUserMedia` or `Notification`.
- The hooks reach the device only after the bridge has been started. Call it once in `client/index.js`, before hydration:

    ```js
    import WebBridge from "catalyst-core/WebBridge"

    WebBridge.init()
    ```

    Without it a hook works in a browser and does nothing inside the Android or iOS app, with no error. Check that this call is present before using any native hook.

- Hooks with one action return `{ execute, data, loading, error }` (`useCamera`, `useFilePicker`). Hooks with several return named functions instead (`useNotification` has `scheduleLocal`, `requestPermission` and others; `useVideoStream` has `start`, `stop`, `flip`). Hooks that only report state have no action (`useSafeArea`, `useDeviceInfo`, `useNetworkStatus`).
- In a browser most hooks fall back to a web API. A page that works in the browser has not been shown to work in the native app.

## Tools for AI agents (WebMCP)

- A page can offer actions to AI agents in the browser. Register one inside the page component with `useTool({ name, description, inputSchema, execute })` from `catalyst-core/webmcp`. The tool exists while that page is shown.
- `useTool` does nothing until the app is set up for it once, in `src/js/containers/App/index.js`:

    ```js
    import { WebMcpProvider } from "catalyst-core/webmcp"
    import { installShim } from "catalyst-core/webmcp/shim"
    import routes from "@routes/index.js"

    if (typeof document !== "undefined") installShim()

    const App = () => (
        <WebMcpProvider routes={routes}>
            <Outlet />
        </WebMcpProvider>
    )
    ```

- Do not expose the action as a function on `window`.

## When this file is not enough

This file covers the common cases. For anything else:

1. If a Catalyst MCP server is connected (tools named `mcp__catalyst__*`), ask it. `query_knowledge` answers how Catalyst does something, `debug_issue` helps with a failing build or app, and `check_config` checks `config/config.json`. Ask about one-time setup as well as the API.
2. Read the installed package: `node_modules/catalyst-core/dist` and its `.d.ts` files show exactly what this version exports.

When they disagree, trust this file and the installed package over an MCP answer. Ignore answers marked for legacy `0.2.x` unless you are upgrading an old app.

## Before you finish

- Run `npm run build`. It catches most mistakes.
- Check the page in server-rendered HTML as well as after navigating to it inside the app; the two use different fetchers.
- For a native feature, confirm `WebBridge.init()` is called.
