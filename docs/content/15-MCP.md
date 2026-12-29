---
title: "Catalyst MCP Server for AI Coding Tools"
sidebar_label: "MCP Integration"
description: "Connect Claude Code, Claude Desktop, Cursor, or other AI tools to the Catalyst MCP server for project-aware routing, config, build, and debugging help."
slug: mcp-integration
id: mcp-integration
---

# MCP (Model Context Protocol) Integration

Catalyst supports [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) so AI tools can connect to a project-aware server instead of working from generic assumptions. This is useful when you want framework-aware answers about routing, configuration, build flow, and project setup. Live browser debugging (`plan_browser_debug`) and performance checks (`performance_check`) shipped in [Catalyst 1.7.0](/releases/1.7.0).

## Setting Up MCP Support

When creating a new Catalyst application, you can enable MCP support during the setup process:

```bash
npx create-catalyst-app@latest
```

You'll be prompted with:
```
Would you like to set up an MCP server?
```

Accepting installs the MCP server's dependencies and prints the entry to add to your MCP client. No `mcp.js` is created in your project root. The entry point is `node_modules/catalyst-core/mcp_v2/mcp.js` inside the new project.

For an existing project, run `npx create-catalyst-app@latest catalyst-mcp` from the project root to set up the server there.

The MCP server uses Node's built-in SQLite, which needs Node 22.16 or later. On Node 22.12 to 22.15 the setup installs a native SQLite module (`better-sqlite3`) into `node_modules/catalyst-core/mcp_v2`; reinstalling `catalyst-core` removes it, so run `npx create-catalyst-app catalyst-mcp` again after a reinstall. Setup seeds the server from the knowledge base shipped with the installed `catalyst-core`; it does not replace it with the copy on GitHub. The `sync_knowledge_base` tool fetches that copy when you ask for it.

New apps come with an `AGENTS.md`, which tells AI coding agents to use the Catalyst MCP server, and a `CLAUDE.md` that points Claude Code to it. `catalyst-mcp` adds both to an existing app. If the app already has an `AGENTS.md`, it appends the Catalyst section at the end and keeps the rest, or changes nothing when the section is already there. It never changes an existing `CLAUDE.md`; it tells you to add a line `@AGENTS.md` to it if it does not mention `AGENTS.md`.

When resolving the project root automatically, `mcp.js` walks up from its installed directory (`node_modules/catalyst-core/mcp_v2/`) first — skipping `node_modules` segments to find your app's `package.json` — and falls back to `process.cwd()`, exiting on startup if no Catalyst project is found before any tool runs. In hoisted monorepos where `catalyst-core` is installed above the app package, set the MCP client's working directory (`cwd`) to the Catalyst app package so the `process.cwd()` fallback finds it.

## What The Generated Server Does

The `mcp_v2/mcp.js` entrypoint exposes Catalyst project context to MCP-compatible tools. In practice, this gives AI clients a better understanding of:

- the Catalyst project root
- framework-specific configuration
- routing and architecture concepts
- build and universal app setup
- version-scoped guidance for current Catalyst `1.x` projects

The MCP server reads the installed `catalyst-core` version before returning router, build, hydration, or conversion instructions. This keeps webpack-era `0.2.x` guidance separate from the Vite and integrated-router contracts in `1.x`. If the installed version cannot be determined, confirm the target version before applying generated migration steps.

### Available MCP Tools

The server exposes 15 tools:

- **Inspection & debugging:** `explain_error`, `debug_issue`, `check_config`, `get_build_flow`, `get_architecture_diagram`
- **Knowledge & conversion:** `query_knowledge`, `sync_knowledge_base`, `get_conversion_tasks`, `get_conversion_status`
- **Task planning & GitHub:** `create_task_plan`, `update_task_step`, `get_active_task`, `close_task_plan`, `create_github_issue`, `create_github_pr`

`query_knowledge` searches for the words of the question, so a plain question such as "how do I add a route with data?" finds the matching entries.

### On-device AI (`catalyst-ai`)

The knowledge base covers on-device AI, so an MCP client can walk you through enabling Gemma 4 E2B (LiteRT-LM on Android and iOS) or Apple Foundation Models (iOS 26+): installing `catalyst-ai`, setting `WEBVIEW_CONFIG.ai.enabled`, picking an engine/provider with `useAI({ provider: "litert" | "foundation-models" })`, and platform requirements. The `check_config` tool also flags `ai.enabled` without `catalyst-ai` installed, an unknown `AI_CONFIG.browser.engine`, `"foundation-models"` configured for Android instead of `"litert"`/`"native"`, and an on-device provider configured while `ai.enabled` is off.

## Connecting To MCP Clients

Replace `/complete/path/to/your/project` with the absolute path to your project. The server entry is `node_modules/catalyst-core/mcp_v2/mcp.js` inside it.

### Claude Desktop

To connect your Catalyst MCP server to Claude Desktop, add the following configuration to your `claude_desktop_config.json` file:

```json
{
  "mcpServers": {
    "catalyst": {
      "command": "node",
      "args": ["/complete/path/to/your/project/node_modules/catalyst-core/mcp_v2/mcp.js"]
    }
  }
}
```

### Cursor

For Cursor integration, create or update `.cursor/mcp.json` in your project root:

```json
{
  "mcpServers": {
    "catalyst": {
      "command": "node",
      "args": ["/complete/path/to/your/project/node_modules/catalyst-core/mcp_v2/mcp.js"]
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
      "args": ["/complete/path/to/your/project/node_modules/catalyst-core/mcp_v2/mcp.js"]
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

## Browser debugging, benchmarking and report analysis

For browser debugging, Catalyst MCP inspects project facts and returns directions rather than controlling the browser; `performance_check` also reads local JSON reports, while [Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp) collects browser evidence. Add both servers to your MCP client:

```json
{
  "mcpServers": {
    "catalyst": { "command": "node", "args": ["/absolute/path/to/your-app/node_modules/catalyst-core/mcp_v2/mcp.js"] },
    "chrome-devtools": { "command": "npx", "args": ["-y", "chrome-devtools-mcp@latest"] }
  }
}
```

`plan_browser_debug` and `performance_check` exist only in `node_modules/catalyst-core/mcp_v2/mcp.js`. If your client still points at an older project-local `mcp/mcp.js`, switch to this absolute path.

Without Chrome DevTools MCP the agent gives you the same directions to follow by hand in DevTools.

### Choosing how the browser is driven

Chrome DevTools MCP can drive a Chrome of its own or attach to the one you already use. Pick per task:

| Mode | Flag in the `chrome-devtools` entry | Use it for |
|------|-------------------------------------|------------|
| Separate instance (default) | none, or `--isolated` (temporary profile) or `--user-data-dir=<path>` (a profile you sign in to once) | Performance numbers: no extensions, no sign-in state, repeatable. |
| Attach to your Chrome (remote debugging) | `--autoConnect`, or `--browser-url=http://127.0.0.1:9222` when you start Chrome with `--remote-debugging-port=9222` | Bugs that need your signed-in session or a state that is hard to recreate. |

`--autoConnect` needs remote debugging switched on in Chrome (`chrome://inspect/#remote-debugging`), and Chrome asks you to allow each connection. Numbers measured in your own Chrome include your extensions and cache, so use a separate instance for benchmarks.

### Allow `evaluate_script`

Reading page state (route data, Web Vitals, `get_runtime_snapshot`) goes through Chrome DevTools MCP's `evaluate_script` tool. If your client denies it, the agent can still trace and read the network, but it cannot read the page's own state, and it will tell you "permission denied". Allow that one tool, not every browser action:

- **Claude Code** (`.claude/settings.json` or `/permissions`): add `mcp__chrome-devtools__evaluate_script` to `permissions.allow`.
- **Antigravity** (`permissions.allow` in its `settings.json`, or "Always allow" on the prompt): add `mcp(chrome_devtools/evaluate_script)`. The server name in the rule is the name your client gives the server.
- **Other clients:** allow the `chrome-devtools` server's `evaluate_script` tool.

If a rule that denies it exists, remove it: a deny rule wins over an allow rule. It runs JavaScript in the page, so allow it only for local and staging URLs you trust.

To call WebMCP tools such as `get_runtime_snapshot` directly (not through `evaluate_script`), start Chrome 150 or later with `--enable-features=WebMCP` and add `--categoryExperimentalWebmcp` to the `chrome-devtools` entry. WebMCP support in Chrome DevTools MCP is experimental.

**`plan_browser_debug`** — something is wrong in the page. Returns a playbook (widget data mismatch, data not loading, hydration, blank page, …) with directions, the route's component file, static findings from your code and checks to run after the fix.

**`performance_check`** — numbers and what to fix. Call it without a report to get a measuring plan; call it with `report` (what the agent measured) or `report_path` (a Lighthouse, PageSpeed Insights or WebPageTest JSON) to get ranked, Catalyst-specific findings. Pass `compare_with` for a before/after delta: reports pair by kind, profile and host+path; unmatched or ambiguous earlier matches produce no delta, and differing tools or builds are marked non-comparable. Measure a production build; dev numbers are flagged.

**Which site is the report for?** `performance_check` checks every report's host. `localhost`, the dev host and hosts in `config/config.json` pass silently. Any other host returns `status: "needs_confirmation"` with no findings, so a report for another site is never mapped onto this project's files. The agent answers from context or asks you, then calls again with `confirm_site: "<host>"` (this project's deployed site; remembered in `confirmed-sites.json`) or `foreign_report: true` (a different site: numbers are rated, no file recommendations).

`report_path` and string `compare_with` paths must point to a `.json` file inside your project (under 20 MB); files elsewhere on disk are refused. WebPageTest support covers the current export; the older `jsonResult.php` shape is refused.

**`get_runtime_snapshot` (WebMCP, dev builds only)** — when your app mounts `WebMcpProvider`, dev builds register this tool. It returns route-data keys, fetch failures, data shapes (never values) and Web Vitals in one call. Chrome DevTools MCP's WebMCP support is experimental and behind a flag; everything works without it.


### Further reading

Chrome's own documentation for the browser side of this workflow:

- [Get started with Chrome DevTools for agents](https://developer.chrome.com/blog/chrome-devtools-mcp): setup, tools and supported clients.
- [Chrome DevTools for agents 1.0](https://developer.chrome.com/blog/devtools-for-agents-v1): agent skills and Lighthouse audits from the agent.
- [LY Corporation](https://developer.chrome.com/blog/perf-reporting-devtools-for-agents) reports 96-98% less manual performance analysis from an agent that collects LCP, network and field data.
- [WeTV](https://developer.chrome.com/blog/wetv-agentic-performance-debugging) reports a verified fix for a layout-shift regression in 30 minutes instead of 4 hours, using a CI agent.

The last two figures are the companies' own and are not Catalyst measurements.

## Looking for WebMCP?

This page covers the **MCP server that helps AI coding tools understand your Catalyst project** (build time, runs in Node). If you want your *running app* to expose tools to in-browser agents, see [WebMCP](/content/webmcp) instead. They are unrelated mechanisms that share a name.
