---
title: "WebMCP in Catalyst: Browser Tools for AI Agents"
sidebar_label: "WebMCP"
description: "Experimental WebMCP support in catalyst-core/webmcp: expose page tools to in-browser AI agents with useTool and WebMcpProvider."
slug: webmcp
id: webmcp
sidebar_position: 40
---

# WebMCP

WebMCP lets a page expose **tools** (named actions with a JSON-schema input) to an AI agent running in the browser. Catalyst ships it as `catalyst-core/webmcp`.

WebMCP support is experimental. Its API, including `useTool`, `WebMcpProvider`, the route `tool` field, the `webmcp:*` document events, and `inspect`/`invokeTool`, may change in a minor release.

> **Not the same as [MCP Integration](/content/mcp-integration).** That page is about a Node-side MCP server that helps AI *coding* tools understand your project. WebMCP runs in your *app's* browser tab and exposes the app's own actions to agents. AI coding tools using [Catalyst MCP](/content/mcp-integration) are told whether `WebMcpProvider` is mounted in the project and can offer to add it.

> **Status.** The opt-in DOM shim (`catalyst-core/webmcp/shim`) is the primary tested path. When a native `document.modelContext` or `navigator.modelContext` is already present, Catalyst selects it automatically and calls `registerTool(spec)` without a registration `AbortSignal`, unregistering via `receipt.unregister()` or `api.unregisterTool(name)`. Native implementations that require an `AbortSignal` to unregister may leave stale registrations after navigation; force the shim with `?webmcp=shim` or `localStorage.setItem("webmcp", "shim")` when needed.

## Setup

Install the shim once, before the provider mounts, and wrap the `<Outlet />` in the app shell with `WebMcpProvider`. The shell (`src/js/containers/App/index.js`) already renders inside `RouterDataProvider`, and pages render through its `<Outlet />`; Catalyst renders `App` with no `children`.

```jsx title="src/js/containers/App/index.js"
import React from "react"
import { Outlet } from "react-router"
import { WebMcpProvider } from "catalyst-core/webmcp"
import { installShim } from "catalyst-core/webmcp/shim"
import routes from "../../routes/index.js"

if (typeof document !== "undefined") installShim()

const App = () => (
    <WebMcpProvider routes={routes} filterNavigable={(route) => !route.path.startsWith("/docs/")}>
        <Outlet />
    </WebMcpProvider>
)

App.serverSideFunction = () => new Promise((resolve) => resolve())

export default App
```

`routes` is your own route table from `src/js/routes/index.js`. `filterNavigable` is optional and keeps large generated page sets out of the built-in `navigate` tool's enum.

`catalyst build` and `catalyst start` warn when this setup is incomplete: PREFLIGHT-023 when a file calls `useTool` but nothing mounts `WebMcpProvider`, and PREFLIGHT-024 when `useTool` and the provider are used but no file imports `installShim`. Both are warnings; the build continues.

The provider registers three built-in tools for you: `navigate`, `get_current_route` and `get_page_info` (plus `get_runtime_snapshot` in development builds). `get_page_info` calls the page's `setMetaData`, but it currently passes an empty map instead of the route data, so `data` in the second argument is `undefined` and it reports only tags that do not depend on fetched data, such as fixed titles and fallbacks.

### Where to mount

Mount `WebMcpProvider` once, above any element that remounts on navigation (such as a wrapper with `key={pathname}` or `key={pageKey}`). Remounting the provider re-registers its tools on every navigation; keep the provider outside the keyed wrapper:

```jsx
import { Outlet, useLocation } from "react-router"

const App = () => {
    const { pathname } = useLocation()
    return (
        <WebMcpProvider routes={routes}>
            <div key={pathname}>
                <Outlet />
            </div>
        </WebMcpProvider>
    )
}
```

### Check that it works

In a development build, run this in the page console:

```js
const tools = await document.modelContext.getTools()
tools.map((t) => t.name)
// ["navigate", "get_current_route", "get_page_info", "get_runtime_snapshot", ...]

const snapshotTool = tools.find((t) => t.name === "get_runtime_snapshot")
await document.modelContext.executeTool(snapshotTool, {})
```

`executeTool` takes the tool object returned by `getTools()`; the Catalyst shim also accepts the tool name string. `get_runtime_snapshot` is registered in development builds only and returns the current route, route-data keys, fetch failures, data shapes (never values), and Web Vitals.

Two notes on `get_runtime_snapshot`:
- Web Vitals cover the whole document session, including after client-side navigation.
- `"No route data"` appears when the page loads data through its own state (such as Redux or `serverFetcher` outside route data).

## Three ways to author tools

**1. Declarative, on the route.** Add `tool` to a route and Catalyst derives the name, the input schema (path params required, `searchParams` optional) and a navigating `execute`. These are available app-wide.

```js
const routes = [
  {
    path: "/products",
    component: ProductList,
    tool: {
      description: "Browse the catalogue, optionally filtered.",
      searchParams: { category: { type: "string", enum: ["footwear", "apparel"] } },
    },
  },
];
```

**2. Imperative, in a component.** `useTool(spec, deps?)` registers an action tool for the component's lifetime and returns `{ status, receipt, error }` (where `status` is `"idle" | "registered" | "error"` and `receipt` is a registration handle, not an execution result). `execute(args, { signal })` receives an `AbortSignal` that aborts if the component unmounts or the user navigates away.

```jsx
useTool({
    name: "add_to_cart",
    description: "Add the current product to the cart.",
    inputSchema: { type: "object", properties: { quantity: { type: "number", minimum: 1 } } },
    execute: async ({ quantity = 1 }, { signal }) => {
        if (signal.aborted) return
        dispatch(addItem({ id, quantity }))
        return { added: true }
    },
})
```

**3. Stateful, with `deps`.** Pass a deps array when the description, `inputSchema`, `annotations`, or `execute` depends on state (for example an `enum` of cart item ids). Catalyst updates the registration in place without aborting a call already in flight.

```jsx
useTool({ name: "remove_from_cart", /* schema built from cartItemIds */ execute }, [cartItemIds.join()])
```

## Observation, Testing & Forcing the Shim

- **Dev panel helpers:** `inspect()`, `invokeTool(name, args)`, and `isNative()` are exported from `catalyst-core/webmcp`. Note that `WebMcpProvider` passes `() => ({})` as `getRouteData` to the built-in `get_page_info` tool, so `setMetaData` runs without live fetched route data there.
- **Document events:** Subscribe on `document` to `webmcp:register` (`{ id, name, routePath, replaced }`), `webmcp:unregister` (`{ id, name }`), `webmcp:execute:start` (`{ callId, name, args }`), and `webmcp:execute:end` (`{ callId, name, ok, result?, error? }`).
- **Native and shim:** `installShim()` uses the browser's built-in WebMCP when present and installs the polyfill otherwise. Test in a browser with native WebMCP as well, because native implementations and the shim can differ. Force the shim with `?webmcp=shim` or `localStorage.setItem("webmcp", "shim")` before `installShim()` to compare.

## Errors

Throw `WebMcpError` with a code from `WEBMCP_ERROR_CODES` so the agent gets a structured `.code`:

- `WEBMCP_ERROR_CODES.TOOL_NOT_FOUND` (`"WEBMCP_TOOL_NOT_FOUND"`) — note the underlying shim/fallback `executeTool` throws `err.code = "TOOL_NOT_FOUND"` directly.
- `WEBMCP_ERROR_CODES.INVALID_ARGS` (`"WEBMCP_INVALID_ARGS"`) — `inputSchema.required` arguments are checked automatically before `execute` runs.
- `WEBMCP_ERROR_CODES.EXECUTE_FAILED` (`"WEBMCP_EXECUTE_FAILED"`) — wraps uncaught errors thrown/rejected by `execute()`.
- `WEBMCP_ERROR_CODES.ABORTED` (`"WEBMCP_ABORTED"`) — tool invoked after its component unmounted or route left.
- `WEBMCP_ERROR_CODES.DUPLICATE_TOOL` (`"WEBMCP_DUPLICATE_TOOL"`) — two mounted owners registered the same tool name.

## Troubleshooting

- **`Uncaught (in promise) InvalidStateError: Duplicate tool name` on navigation.**
  - **Cause:** `WebMcpProvider` remounts on navigation (for example, inside a keyed wrapper) on a `catalyst-core` version without the registry cleanup fix, or two mounted components register the same tool name.
  - **Fix:** Mount `WebMcpProvider` once above any keyed wrapper, upgrade `catalyst-core`, and use `inspect()` to find duplicate tool names.

## Design lessons

- **Do side effects in the tool, not in a hint.** Agents routinely ignore "now call X" hints in a result. If navigating, highlighting or saving matters, the tool must do it itself.
- **Mark intent.** Pass an `annotations` object in the tool spec. Catalyst forwards it unchanged to the browser's tool registration, so use standard WebMCP annotations such as `readOnlyHint: true` for reads.
- **Keep names unique.** Route tool names derive from the path and must not collide with `navigate`, `get_current_route` or `get_page_info`. Collisions log a warning and the later tool is dropped.
