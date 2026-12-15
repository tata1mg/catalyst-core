---
title: MCP Integration
slug: mcp-integration
id: mcp-integration
---

# MCP (Model Context Protocol) Integration

Catalyst supports [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) so AI tools can connect to a project-aware server instead of working from generic assumptions. This is useful when you want framework-aware answers about routing, configuration, build flow, and project setup.

## Setting Up MCP Support

When creating a new Catalyst application, you can enable MCP support during the setup process:

```bash
npx create-catalyst-app@latest
```

You'll be prompted with:
```
Add MCP (Model Context Protocol) support? (Y/n)
```

Selecting `Y` will create a local `mcp.js` file in your project that can be linked to any MCP-supporting client.

## What The Generated Server Does

The generated `mcp.js` entrypoint exposes Catalyst project context to MCP-compatible tools. In practice, this gives AI clients a better understanding of:

- the Catalyst project root
- framework-specific configuration
- routing and architecture concepts
- build and universal app setup
- version-scoped guidance for legacy Catalyst `0.2.x` and current `0.3.x` projects

The MCP server reads the installed `catalyst-core` version before returning router, build, hydration,
or conversion instructions. This keeps webpack-era `0.2.x` guidance separate from the Vite and
integrated-router contracts in `0.3.x`. If the installed version cannot be determined, confirm the
target version before applying generated migration steps.

### On-device AI (`catalyst-ai`)

The knowledge base covers on-device AI, so an MCP client can walk you through enabling Gemma 4 E2B (LiteRT-LM) or Apple Foundation Models: installing `catalyst-ai`, setting `WEBVIEW_CONFIG.ai.enabled`, picking an engine with `useAI({ provider: "litert" | "foundation-models" })`, and the iOS requirements. The `check_config` tool also flags `ai.enabled` without `catalyst-ai` installed, an unknown `AI_CONFIG.browser.engine`, and an on-device provider configured while `ai.enabled` is off.

## Connecting To MCP Clients

Replace `/complete/path/to/your/project/mcp/mcp.js` with the absolute path to your project's `mcp.js` file.

### Claude Desktop

To connect your Catalyst MCP server to Claude Desktop, add the following configuration to your `claude_desktop_config.json` file:

```json
{
  "mcpServers": {
    "catalyst": {
      "command": "node",
      "args": ["/complete/path/to/your/project/mcp/mcp.js"]
    }
  }
}
```

## Monorepo Note

In monorepo setups, run MCP setup from the Catalyst app package itself rather than from the monorepo root. Catalyst resolves the nearest package that actually depends on `catalyst-core`, and that package becomes the MCP project root.

## Recommended Practice

- keep the configured path absolute
- configure the MCP server per project, not as a generic shared script
- if you use a monorepo, verify the client points to the Catalyst sub-package, not the repository root

### Cursor

For Cursor integration, create or update `.cursor/mcp.json` in your project root:

```json
{
  "mcpServers": {
    "catalyst": {
      "command": "node",
      "args": ["/complete/path/to/your/project/mcp/mcp.js"]
    }
  }
}
```

### Deputy Dev

For Deputy Dev integration, create or update `.deputydev/mcp_settings.json` in your project root:

```json
{
  "mcp_servers": {
    "catalyst": {
      "command": "node",
      "args": ["/complete/path/to/your/project/mcp/mcp.js"]
    }
  }
}
```
## Browser debugging, benchmarking and report analysis

Catalyst MCP only reads your source. To debug the **running** app it works with [Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp): Catalyst MCP says what to check and where Catalyst keeps it, and the agent collects the evidence in the browser. Add both servers to your MCP client:

```json
{
  "mcpServers": {
    "catalyst": { "command": "node", "args": ["/absolute/path/to/your-app/node_modules/catalyst-core/mcp_v2/mcp.js"] },
    "chrome-devtools": { "command": "npx", "args": ["-y", "chrome-devtools-mcp@latest"] }
  }
}
```

Use an absolute path for the Catalyst server: clients such as Claude Desktop start servers from their own working directory, so a relative `node_modules/...` path does not resolve.

Without Chrome DevTools MCP the agent gives you the same directions to follow by hand in DevTools.

**`plan_browser_debug`** — something is wrong in the page. Returns a playbook (widget data mismatch, data not loading, hydration, blank page, …) with directions, the route's component file, static findings from your code and checks to run after the fix.

- "The Top deals widget on the homepage is not populating"
- "Some error is coming on http://localhost:3005/products?cat=shoes"

**`performance_check`** — numbers and what to fix. Call it without a report to get a measuring plan; call it with `report` (what the agent measured) or `report_path` (a Lighthouse, PageSpeed Insights or WebPageTest JSON) to get ranked, Catalyst-specific findings. Pass `compare_with` for a before/after comparison. Measure a production build (`npm run build && npm run serve`); dev numbers are flagged.

- "Performance report for the homepage and /products, mobile and desktop"
- "Here's our Lighthouse report ./reports/home-lh.json, why is LCP poor?"

`report_path` must point to a `.json` file inside your project (under 20 MB); files elsewhere on disk are refused. WebPageTest support covers the current export (`data.medians` + `data.runs`); the older `jsonResult.php` shape is refused with a message.

**`get_runtime_snapshot` (WebMCP, dev builds only)** — when your app mounts `WebMcpProvider`, dev builds register this tool. It returns the page's route-data keys, whether each fetch failed, the shape of the data (never values) and Web Vitals in one call, so the agent doesn't have to dig through `window.__ROUTER_INITIAL_DATA__`. Chrome DevTools MCP's WebMCP support is experimental and behind a flag; everything works without it.

## Looking for WebMCP?

This page covers the **MCP server that helps AI coding tools understand your Catalyst project** (build time, runs in Node). If you want your *running app* to expose tools to in-browser agents, see [WebMCP](/content/webmcp) instead. They are unrelated mechanisms that share a name.
