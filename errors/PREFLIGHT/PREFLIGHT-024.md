# PREFLIGHT-024

**Category:** PREFLIGHT

## Message

WebMCP tools are set up, but the WebMCP shim is not installed

## Details

The app registers tools with useTool and mounts WebMcpProvider, and no source file under src/ or client/ imports installShim from catalyst-core/webmcp/shim. A browser without built-in WebMCP has no document.modelContext, so the tools are not offered to agents there. This is a warning: the build continues.

## Suggested action

In the app shell (src/js/containers/App/index.js), import { installShim } from "catalyst-core/webmcp/shim" and call it before the provider mounts: `if (typeof document !== "undefined") installShim()`.
