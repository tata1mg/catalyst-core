---
title: "Catalyst File Conventions and App Contract"
sidebar_label: "File Conventions"
description: "The files and paths a Catalyst app must provide, such as server/document.js, server/server.js and the routes module, and what each must export."
slug: file-conventions
id: file-conventions
---

# File Conventions

Catalyst keeps the application structure explicit. Routes, server hooks, client entry points, and static assets each have clear locations so the framework can build, render, and hydrate the app predictably.

## The App Contract

Catalyst imports a fixed set of files from your app by path. These paths are not configurable. If a file is missing, or does not export what Catalyst expects, Catalyst reports it at startup with an error naming the file and the missing export.

| Path | Expected export | Used for |
|------|-----------------|----------|
| `server/document.js` | default export: React component | The outer HTML document |
| `server/index.js` (optional) | named exports: `preServerInit` and the SSR lifecycle hooks | Server lifecycle |
| `server/server.js` | named export: `addMiddlewares` function | Express middleware registration |
| `src/js/containers/App/index` | default export: React component with a `serverSideFunction` static | Application shell |
| `src/js/routes/utils` | named export: `getRoutes` function | Route configuration |
| `src/js/store/index.js` (optional) | default export: `configureStore` function | Redux store creation |

`server/index.js` is optional. Every importer wraps the import in a try/catch and continues, so a missing file simply means the app registers no server lifecycle hooks. Every hook the file exports is itself optional too.

`src/js/store/index.js` is optional. When the file is absent, a Vite plugin (`optionalTemplateStorePlugin`) substitutes a stub store exposing `getState`, `dispatch`, `subscribe`, and `replaceReducer`. The `none-js` and `none-ts` templates ship without a store file and rely on this stub.

The remaining four paths are mandatory.

`App.serverSideFunction` is not checked at startup, but every page request calls it before the route fetchers. Keep the scaffold's version, which just resolves, if you have nothing to run there. Without it the call throws on every request, no `serverFetcher` runs, and the server HTML has no page data. See [SSR Lifecycle](/content/API%20Reference/ssr-lifecycle).

### Required Module Aliases

Your root `package.json` must define a `_moduleAliases` object containing all six aliases below. Catalyst resolves app code through them during build and SSR.

| Alias | Conventional target |
|-------|---------------------|
| `@api` | `api.js` |
| `@containers` | `src/js/containers` |
| `@server` | `server` |
| `@config` | `config` |
| `@css` | `src/static/css` |
| `@routes` | `src/js/routes/` |

Alias names may not start with `@catalyst`; that prefix is reserved for the framework's own internal aliases.

### Startup Validation

Catalyst checks part of the contract at load time and reports every violation it finds through the shared error reporter, then continues starting. Each report names the specific file and export involved along with what the app must provide, and its detail level follows the output mode (see the error handling guide). A violation is not fatal on its own: the app keeps booting and the real failure surfaces where the missing piece is used, so read the startup output when a render fails for no obvious reason.

Three checks are wired:

- `getRoutes` and `configureStore` are validated when the renderer module loads — at server startup in production, and on the first SSR request in development, where the handler is loaded lazily.
- The `addMiddlewares` export from `server/server.js` is validated for shape during server setup.
- A missing `server/server.js` does fail at startup outright: its import is unguarded, unlike the try/catch around `server/index.js`.

`catalyst start`, `build` and `serve` also check `config/config.json` and `package.json` before doing anything else, and unlike the checks above these are fatal. The command exits with a coded error if either file is missing or cannot be parsed, if `config.json` lacks any of `NODE_SERVER_HOSTNAME`, `NODE_SERVER_PORT`, `BUILD_OUTPUT_PATH`, `PUBLIC_STATIC_ASSET_PATH`, `PUBLIC_STATIC_ASSET_URL` or `CLIENT_ENV_VARIABLES`, or if the module aliases above are missing one of the six or define a name starting with `@catalyst`. Apps created from the templates already have all of them. See [Configuration](./02-Configuration.mdx) for the full key list.

## Core Project Layout

| Path | Purpose |
|------|---------|
| `config/config.json` | Runtime and build configuration |
| `src/js/routes/index.js` | Route definitions |
| `src/js/routes/utils.js` | Route preparation and `RouterDataProvider` wiring |
| `client/index.js` | Client entry and hydration |
| `server/index.js` | Server lifecycle hooks |
| `server/server.js` | Express middleware registration |
| `server/document.js` | HTML document template |
| `public/` | Static files served as-is |
| `src/static/` | Source-controlled CSS, fonts, and other bundled static assets |

## Routing Files

Catalyst uses a central route definition file instead of file-based routing.

```javascript title="src/js/routes/index.js"
import { split } from "catalyst-core";

// split() lets Catalyst run the page's serverFetcher and clientFetcher.
const Home = split(() => import("@containers/Home/Home"));
const Product = split(() => import("@containers/Product/Product"));

const routes = [
  {
    path: "/",
    end: true,
    component: Home,
  },
  {
    path: "/product/:id",
    component: Product,
  },
];

export default routes;
```

Common route properties:

| Property | Purpose |
|----------|---------|
| `path` | URL pattern |
| `component` | Page component, wrapped in `split()` so its fetchers run. Use `component`, not `element` |
| `end` | Match the path exactly |
| `index` | Marks an index route |
| `children` | Nested routes |
| `offline` | Set `true` to snapshot the route's SSR HTML for offline use |
| `disableCaching` | Run `clientFetcher` on every visit instead of reusing stored data. The first render after a server render still uses the server's data |
| `tool` | Declares a WebMCP tool for the route |

Data loading is not a route property. Define `serverFetcher` and `clientFetcher` on the page component itself. A top-level route with `path: "*"` makes the server answer 404; a nested `*` route answers 200.

## Route Components

Page components live in `src/js/containers/<Name>/<Name>.js` and define route fetchers as statics on the default export. Register them in the routes file with `split()`, as above:

```javascript title="src/js/containers/Product/Product.js"
function ProductPage() {
  return <div>...</div>;
}

ProductPage.serverFetcher = async ({ params }) => {
  // the server needs an absolute URL
  const response = await fetch(`https://api.example.com/products/${params.id}`);
  return response.json();
};

ProductPage.clientFetcher = async ({ params }) => {
  const response = await fetch(`https://api.example.com/products/${params.id}`);
  return response.json();
};

export default ProductPage;
```

## Layout and Shell

Persistent UI such as headers, footers, and navigation belongs in the app shell rather than in every page component. The shell stays mounted while matched route components change inside it.

Typical responsibilities:

- global providers
- top-level layout structure
- navigation
- route outlet placement

## Server Files

### `server/index.js`

Export lifecycle hooks used by the SSR server as named exports:

- `preServerInit`
- `onServerError`
- `onRouteMatch`
- `onAppServerSideSuccess` and `onAppServerSideError`
- `onFetcherSuccess` and `onFetcherError`
- `onRenderError`
- `onRequestError`
- `getEarlyHintLinks`
- `getPPRShellKey`, `getPPRPreloadKey` and `beforePPRFlush`, for [partial prerendering](/content/Core%20Concepts/rendering-modes)

Every hook is optional, and an empty file is valid. See [SSR Lifecycle](/content/API%20Reference/ssr-lifecycle) for when each one runs and what it receives.

### `server/server.js`

Register Express middlewares, request handling extensions, and any app-specific server customisation.

### `server/document.js`

Controls the outer HTML document structure, including tags, metadata wrappers, and shell-level markup.

## Static Asset Conventions

| Location | Usage |
|----------|-------|
| `public/` | Files served without bundling |
| `src/static/css` | Global stylesheets |
| `src/static/fonts` | Font files |
| `public/android/` | Android-specific native assets |
| `public/ios/` | iOS-specific native assets |
| `public/splashscreen.html` | Optional animated splash for universal apps, shared by Android and iOS |

For universal apps, keep platform assets under `public/android` and `public/ios` so the native build scripts can discover them during packaging. `public/splashscreen.html` is the exception: it sits at the root of `public/` and both platforms use it. See [HTML Splash](../02-Guides%20and%20Tutorials/02-First%20Universal%20App/03-Configuration.mdx) for its rules.

## Recommended Team Convention

- Keep route definitions in `src/js/routes/index.js`.
- Keep route preparation logic in `src/js/routes/utils.js`.
- Keep reusable layout code in a dedicated app shell container.
- Treat `config/config.json` as the single source of truth for runtime configuration.
