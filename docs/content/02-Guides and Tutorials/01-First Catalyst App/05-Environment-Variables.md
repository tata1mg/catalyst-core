---
title: "Environment Variables in Catalyst"
sidebar_label: "Environment Variables"
description: "Define server and client environment variables in Catalyst's config/config.json and access them through process.env in your app."
slug: environment-variables
id: environment-variables
---

# Environment Variables

Catalyst uses `config/config.json` for configuration. Variables defined here are accessible via `process.env`.

---

## How variables are loaded

Before the server starts, Catalyst reads `config/config.json` and merges its contents over the inherited `process.env`, winning on any key both define. This has two effects that differ from plain Node.js:

1. **JSON types are preserved.** In plain Node, `process.env` values are always strings. In a Catalyst server, a value keeps the type it has in `config.json`: `"OTEL_ENABLE": true` is read as the boolean `true`, and `"NODE_SERVER_PORT": 3005` as the number `3005`. Objects and arrays are stored as JSON strings and need `JSON.parse` on read. Write checks accordingly: `process.env.OTEL_ENABLE === true`, not `=== "true"`.

2. **`config.json` wins over the shell.** Shell and container-injected environment variables are still inherited, but a key defined in `config.json` overrides the shell value for that key. To make a value available at runtime without touching `config.json`, export it in the shell or inject it from the container environment — it will pass through as long as `config.json` doesn't also define that key.

---

## Server Variables

All variables in `config.json` are available on the server through `process.env.VARIABLE_NAME`.

| Variable | Default | Description |
|----------|---------|-------------|
| `NODE_SERVER_HOSTNAME` | `"localhost"` | Server hostname |
| `NODE_SERVER_PORT` | `3005` | Server port |
| `BUILD_OUTPUT_PATH` | `"build"` | Build output directory |
| `PUBLIC_STATIC_ASSET_PATH` | `"/assets/"` | Path for serving static assets |
| `PUBLIC_STATIC_ASSET_URL` | `"http://localhost:3005"` | Base URL for assets (use CDN URL in production) |
| `NODE_ENV` | set by the CLI | `development` for `catalyst start`, `production` for `catalyst serve`. Not set in `config.json` |
| `API_URL` | `""` | Base URL for API requests |
| `CLIENT_ENV_VARIABLES` | `[]` | Variables to expose to client |

Logging is not configured through these variables. Use `configureLogger()` from `catalyst-core/logger` (see [Logging](/content/Guides%20and%20Tutorials/logging)).

---

## Client Variables

By default, variables are server-only. To expose a variable to client-side code, add its key to the `CLIENT_ENV_VARIABLES` array:

```json title="config/config.json"
{
  "API_URL": "https://api.example.com",
  "ANALYTICS_ID": "UA-123456",
  "SECRET_KEY": "do-not-expose",
  "CLIENT_ENV_VARIABLES": ["API_URL", "ANALYTICS_ID"]
}
```

```javascript
// Client-side usage
const apiUrl = process.env.API_URL;       // "https://api.example.com"
const analyticsId = process.env.ANALYTICS_ID; // "UA-123456"
const secret = process.env.SECRET_KEY;    // not exposed: never inlined into the browser bundle
```

Client values are inlined at build time by replacing the literal text `process.env.KEY`. Destructuring `process.env` or reading `process.env[key]` does not work in the browser, and a changed value needs a rebuild or a dev server restart.

A shell variable also ends up in the client bundle if its key is listed in `CLIENT_ENV_VARIABLES`, since that list is applied after the shell/`config.json` merge.

> **Security Warning:** Variables in `CLIENT_ENV_VARIABLES` are visible in the browser. Never expose secrets, API keys with write access, or database credentials.
