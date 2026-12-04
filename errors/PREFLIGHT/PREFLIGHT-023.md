# PREFLIGHT-023

**Category:** PREFLIGHT

## Message

useTool is used, but WebMcpProvider is not mounted

## Details

The app registers WebMCP tools with useTool from catalyst-core/webmcp, and no source file mounts WebMcpProvider. Without the provider the tools are not tied to a route and are not offered to agents. This is a warning: the build continues.

## Suggested action

In the app shell (src/js/containers/App/index.js), import { WebMcpProvider } from "catalyst-core/webmcp" and wrap <Outlet /> in <WebMcpProvider routes={routes}>. For browsers without built-in WebMCP, also call installShim() from "catalyst-core/webmcp/shim" in the same file, behind `typeof document !== "undefined"`.
