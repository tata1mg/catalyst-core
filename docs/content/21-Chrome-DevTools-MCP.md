---
title: "Chrome DevTools MCP for Catalyst Debugging"
sidebar_label: "Chrome DevTools MCP"
description: "Connect Chrome DevTools MCP to Catalyst MCP for AI browser debugging, Lighthouse performance analysis, Core Web Vitals checks, and WebMCP snapshots."
slug: chrome-devtools-mcp
id: chrome-devtools-mcp
sidebar_position: 16
---

# Chrome DevTools MCP for Catalyst

Pair [Catalyst MCP](/content/mcp-integration) with [Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp) to let AI coding agents debug live pages, run Core Web Vitals checks, and compare Lighthouse, PageSpeed Insights, or WebPageTest reports against your actual Catalyst codebase. This workflow shipped in [Catalyst 1.7.0](/releases/1.7.0).

Catalyst MCP inspects project facts (routes, components, config, static findings) and returns directions rather than controlling the browser itself. Chrome DevTools MCP collects the live browser evidence. Without Chrome DevTools MCP, the agent gives you the same steps to follow by hand in Chrome DevTools.

## Quick Setup

Add both servers to your MCP client configuration (Claude Desktop, Cursor, Antigravity, or Claude Code):

```json
{
  "mcpServers": {
    "catalyst": {
      "command": "node",
      "args": ["/absolute/path/to/your-app/node_modules/catalyst-core/mcp_v2/mcp.js"]
    },
    "chrome-devtools": {
      "command": "npx",
      "args": ["-y", "chrome-devtools-mcp@latest"]
    }
  }
}
```

`plan_browser_debug` and `performance_check` exist only in `node_modules/catalyst-core/mcp_v2/mcp.js`. If your client still points at an older project-local `mcp/mcp.js`, switch to the absolute path above and restart your MCP server.

## Separate Browser vs. Attaching to Your Chrome

Chrome DevTools MCP can launch an isolated Chrome instance or attach to your existing browser via remote debugging. Pick the mode that fits the task:

| Mode | Flag in `chrome-devtools` `args` | Best for |
|------|----------------------------------|----------|
| **Separate instance (default)** | none, `--isolated` (temporary profile), or `--user-data-dir=<path>` (reusable signed-in profile) | **Performance benchmarks:** no extensions, no stale cache, repeatable Core Web Vitals numbers. |
| **Attach to your Chrome** | `--autoConnect`, or `--browser-url=http://127.0.0.1:9222` when Chrome runs with `--remote-debugging-port=9222` | **Live bug reproduction:** issues needing your signed-in session or hard-to-recreate state. |

`--autoConnect` requires enabling remote debugging at `chrome://inspect/#remote-debugging`, and Chrome prompts you to allow each connection. Numbers collected in your personal Chrome reflect your extensions and cache, so always use a separate instance for benchmarks.

## Allow `evaluate_script` Safely

Reading live page state (route data, Web Vitals, and `get_runtime_snapshot`) runs through Chrome DevTools MCP's `evaluate_script` tool. If your client blocks it, the agent can still capture traces and inspect network requests, but it cannot read app state and will report permission denied. Allow only that tool instead of opening every browser action:

- **Claude Code** (`.claude/settings.json` or `/permissions`): add `mcp__chrome-devtools__evaluate_script` to `permissions.allow`.
- **Antigravity** (`permissions.allow` in `settings.json`, or **Always allow** on the prompt): add `mcp(chrome_devtools/evaluate_script)`. Use the server name configured in your client.
- **Other clients:** allow the `chrome-devtools` server's `evaluate_script` tool.

Remove any deny rule targeting `evaluate_script` — a deny rule overrides an allow rule. Because `evaluate_script` runs JavaScript in the page, allow it only on local and staging URLs you trust.

## Core Workflows

### 1. Debug a Broken Page with `plan_browser_debug`

Use `plan_browser_debug` when something looks wrong in the browser (widget data mismatch, failed fetch, hydration warning, blank page). It returns a targeted playbook with the matched route and component file, static findings from your code, what to inspect in Chrome DevTools, and verification checks to run after fixing the bug.

### 2. Audit Performance with `performance_check`

Use `performance_check` for numbers and ranked, Catalyst-specific fixes:

- **No report yet:** returns a measuring plan for Chrome DevTools MCP (run against a production build — dev-mode timings are flagged).
- **Live measurements or JSON reports:** pass `report` (from the agent's browser run) or `report_path` (a `.json` export from Lighthouse, PageSpeed Insights, or the current WebPageTest format, under 20 MB inside your project; older `jsonResult.php` exports are refused).
- **Before/after comparisons:** pass `compare_with` to compute deltas. Reports pair by kind, profile, and host+path; unmatched or ambiguous pairs produce no delta, and differing tools or builds are marked non-comparable.

**Host safety check:** `performance_check` checks every report's host before mapping findings onto local files. `localhost`, the dev host, and hosts in `config/config.json` pass automatically. Any other host returns `status: "needs_confirmation"` with no file recommendations until the agent confirms with `confirm_site: "<host>"` (saved in `confirmed-sites.json`) or marks `foreign_report: true` (rates metrics without touching your project files).

### 3. Read Live App State with `get_runtime_snapshot` (WebMCP)

When your app mounts `WebMcpProvider` (see [WebMCP](/content/webmcp)), development builds automatically register `get_runtime_snapshot`. It returns the active route's data keys, fetch errors, data shapes (never raw values), and Web Vitals in one call. Production builds do not register it.

To invoke WebMCP tools directly through Chrome DevTools MCP instead of `evaluate_script`, launch Chrome 150+ with `--enable-features=WebMCP` and add `--categoryExperimentalWebmcp` to the `chrome-devtools` server `args`. WebMCP support in Chrome DevTools MCP is experimental; the standard workflow works without it.

## Common Issues

| Issue | Fix |
|-------|-----|
| Agent cannot find `plan_browser_debug` or `performance_check` | Point your MCP config at `node_modules/catalyst-core/mcp_v2/mcp.js` (absolute path), not an older project-local `mcp/mcp.js`, and restart your client. |
| Permission denied reading route data or Web Vitals | Allow `evaluate_script` in your MCP client and ensure no deny rule overrides it. |
| Benchmark numbers look noisy or slow | Run against `catalyst build` + `catalyst serve` (not `catalyst start`) in an isolated Chrome instance without extensions. |
| `performance_check` returns `status: "needs_confirmation"` | Confirm whether the report belongs to your deployed site (`confirm_site`) or an external site (`foreign_report: true`). |
| `--autoConnect` fails to attach | Enable `chrome://inspect/#remote-debugging`, accept Chrome's permission prompt, and on macOS confirm your client has access if reading `DevToolsActivePort` is blocked. |

## Further Reading

- [Catalyst MCP Integration](/content/mcp-integration) — full 15-tool reference, client configs, and monorepo setup.
- [Performance Profiling](/content/Core%20Concepts/performance-profiling) — profiling Catalyst SSR and client rendering.
- [WebMCP](/content/webmcp) — exposing browser tools from your Catalyst app.
- [Catalyst 1.7.0 Release](/releases/1.7.0) — overview of browser debugging and `performance_check`.
- [Get started with Chrome DevTools for agents](https://developer.chrome.com/blog/chrome-devtools-mcp) — setup, tools, and supported clients.
- [Chrome DevTools for agents 1.0](https://developer.chrome.com/blog/devtools-for-agents-v1) — agent skills and Lighthouse audits from the agent.
- [LY Corporation](https://developer.chrome.com/blog/perf-reporting-devtools-for-agents) reports 96–98% less manual performance analysis using an agent that collects LCP, network, and field data.
- [WeTV](https://developer.chrome.com/blog/wetv-agentic-performance-debugging) reports fixing a layout-shift regression in 30 minutes instead of 4 hours with a CI agent.

The last two figures are the companies' own and are not Catalyst measurements.
