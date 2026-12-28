<!-- catalyst:agents:start -->

# Working in this Catalyst app

Catalyst (`catalyst-core`) is a server-rendered React framework. One codebase runs as a website and, inside Catalyst's native shell, as an Android and iOS app. Routes are listed in `src/js/routes/index.js`.

Use what Catalyst provides before writing your own version of it.

Before you finish, run `npm run build` and `npm run lint`, and fix what they report, warnings included.

## How to find out how Catalyst does something

Before you build something in this app, ask the Catalyst MCP server whether Catalyst already provides it and how to use it. Ask first, not after something fails.

- `query_knowledge` answers how to do something in Catalyst, with the setup it needs. Ask in plain words, for example "how do I load data for a page".
- When a bundle or Lighthouse budget grows, use `split()` per route. Ask `query_knowledge` "how do I split a route".
- `debug_issue` helps with a failing build or a page that does not behave.
- `check_config` checks `config/config.json`.
- `performance_check` is for a slow page, a large JavaScript bundle, poor Web Vitals or a Lighthouse / PageSpeed Insights / WebPageTest report. Ask it before you guess at a cause.
- `plan_browser_debug` is for a problem you can only see in the running page, such as data that does not load or a widget that stays empty.

If its tools (named `mcp__catalyst__*`) are not connected, set it up: run `npx create-catalyst-app catalyst-mcp` in this folder and add the entry it prints to your MCP client.
<!-- catalyst:agents:end -->
