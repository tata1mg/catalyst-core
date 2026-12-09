---
title: "Catalyst MCP Server for AI Coding Tools"
sidebar_label: "MCP Integration"
description: "Set up the Catalyst MCP server so Claude Desktop and other MCP clients get project-aware answers on routing, config, builds and universal apps."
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
Would you like to set up an MCP server?
```

Accepting installs the MCP server's dependencies and prints the entry to add to your MCP client. No `mcp.js` is created in your project root. The entry point is `node_modules/catalyst-core/mcp_v2/mcp.js` inside the new project.

For an existing project, run `npx create-catalyst-app@latest catalyst-mcp` from the project root, after `npm install`, to set up the server there. It runs `node_modules/catalyst-core/mcp_v2/setup.js`; if the installed `catalyst-core` has no `mcp_v2` folder, it downloads one from the `main` branch on GitHub first.

The MCP server uses Node's built-in SQLite, which needs Node 22.16 or later. On Node 22.12 to 22.15 the setup installs a native SQLite module (`better-sqlite3`) into `node_modules/catalyst-core/mcp_v2`; reinstalling `catalyst-core` removes it, so run `npx create-catalyst-app catalyst-mcp` again after a reinstall.

New apps come with an `AGENTS.md`, which tells AI coding agents to use the Catalyst MCP server, and a `CLAUDE.md` that points Claude Code to it. `catalyst-mcp` adds both to an existing app. If the app already has an `AGENTS.md`, it appends the Catalyst section at the end and keeps the rest, or changes nothing when the section is already there. It never changes an existing `CLAUDE.md`; it tells you to add a line `@AGENTS.md` to it if it does not mention `AGENTS.md`.

The tools default `project_path` to the server's working directory. Some MCP clients, Claude Desktop for example, start servers from their own directory and not your project, so pass `project_path` explicitly in the tool call or set the client's working directory (`cwd`) to the project if it supports that.

## What The Generated Server Does

The `mcp_v2/mcp.js` entrypoint exposes Catalyst project context to MCP-compatible tools. In practice, this gives AI clients a better understanding of:

- the Catalyst project root
- framework-specific configuration
- routing and architecture concepts
- build and universal app setup
- version-scoped guidance for current Catalyst `1.x` projects

The MCP server reads the installed `catalyst-core` version before returning router, build, hydration,
or conversion instructions. This keeps webpack-era `0.2.x` guidance separate from the Vite and
integrated-router contracts in `0.3.x` and later. If the installed version cannot be determined, confirm the
target version before applying generated migration steps.

### On-device AI (`catalyst-ai`)

The knowledge base covers on-device AI, so an MCP client can walk you through enabling Gemma 4 E2B (LiteRT-LM) or Apple Foundation Models: installing `catalyst-ai`, setting `WEBVIEW_CONFIG.ai.enabled`, picking an engine with `useAI({ provider: "native" | "litert" | "foundation-models" })` (`native` lets the platform choose), and the iOS requirements. The `check_config` tool also flags `ai.enabled` without `catalyst-ai` installed, an unknown `AI_CONFIG.browser.engine`, and an on-device provider configured while `ai.enabled` is off.

## Tools

The server exposes these tools:

| Tool | What it does |
| --- | --- |
| `query_knowledge` | Answers questions about Catalyst from its knowledge base |
| `sync_knowledge_base` | Pulls the latest knowledge base from the `main` branch on GitHub |
| `debug_issue` | Matches an error or symptom against known errors and returns the cause and fix |
| `explain_error` | Explains a Catalyst error code such as `PREFLIGHT-009` |
| `check_config` | Validates `WEBVIEW_CONFIG` in the project's `config/config.json` |
| `get_build_flow` | Describes the build, serve or native build flow for the installed version |
| `get_architecture_diagram` | Returns a step-by-step flow for a part of the framework, such as routing or the native bridge |
| `get_conversion_tasks`, `get_conversion_status` | List the remaining and completed steps for converting or upgrading the app |
| `create_task_plan`, `update_task_step`, `get_active_task`, `close_task_plan` | Keep a multi-step plan that survives context resets |
| `create_github_issue`, `create_github_pr` | Preview, and on request publish, an issue or pull request for `catalyst-core` |

The knowledge base ships with the installed `catalyst-core`, so it can lag behind newer releases. Ask the client to call `sync_knowledge_base` when the answers look out of date.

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

## Looking for WebMCP?

This page covers the **MCP server that helps AI coding tools understand your Catalyst project** (build time, runs in Node). If you want your *running app* to expose tools to in-browser agents, see [WebMCP](/content/webmcp) instead. They are unrelated mechanisms that share a name.
