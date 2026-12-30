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

The server exposes 17 tools:

- **Inspection & debugging:** `explain_error`, `debug_issue`, `check_config`, `get_build_flow`, `get_architecture_diagram`, `plan_browser_debug`, `performance_check`
- **Knowledge & conversion:** `query_knowledge`, `sync_knowledge_base`, `get_conversion_tasks`, `get_conversion_status`
- **Task planning & GitHub:** `create_task_plan`, `update_task_step`, `get_active_task`, `close_task_plan`, `create_github_issue`, `create_github_pr`

`query_knowledge` searches for the words of the question, so a plain question such as "how do I add a route with data?" finds the matching entries.

### On-device AI (`catalyst-ai`)

The knowledge base covers on-device AI, so an MCP client can walk you through enabling Gemma 4 E2B (LiteRT-LM on Android and iOS) or Apple Foundation Models (iOS 26+): installing `catalyst-ai`, setting `WEBVIEW_CONFIG.ai.enabled`, picking an engine/provider with `useAI({ provider: "litert" | "foundation-models" })`, and platform requirements. The `check_config` tool also flags `ai.enabled` without `catalyst-ai` installed, an unknown `AI_CONFIG.browser.engine`, `"foundation-models"` configured for Android instead of `"litert"`/`"native"`, and an on-device provider configured while `ai.enabled` is off.

## Connecting To MCP Clients

Replace `/complete/path/to/your/project` with the absolute path to your project. The server entry is `node_modules/catalyst-core/mcp_v2/mcp.js` inside it. Note that the MCP server identifies itself internally as `catalyst-mcp`, while client configs below use `"catalyst"` as the server key — you can use either key name.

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

Catalyst MCP pairs with [Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp) so AI agents can debug live pages (`plan_browser_debug`), analyze Lighthouse / PageSpeed Insights / WebPageTest reports (`performance_check`), and inspect WebMCP state (`get_runtime_snapshot`).

See the dedicated **[Chrome DevTools MCP guide](/content/chrome-devtools-mcp)** for setup, isolated vs. `--autoConnect` modes, `evaluate_script` permissions, report safety checks, troubleshooting, and further reading.

## Looking for WebMCP?

This page covers the **MCP server that helps AI coding tools understand your Catalyst project** (build time, runs in Node). If you want your *running app* to expose tools to in-browser agents, see [WebMCP](/content/webmcp) instead. They are unrelated mechanisms that share a name.
