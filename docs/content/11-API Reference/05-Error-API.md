---
title: "Catalyst Error API (catalyst-core/errors)"
sidebar_label: "Error API"
description: "Reference for catalyst-core/errors: CatalystError, ERROR_CODES, createError, formatError, getDocUrl, and SSR/provider/build error wrappers."
slug: error-api
id: error-api
---

# Error API (`catalyst-core/errors`)

Import Catalyst's structured error types and helpers from `"catalyst-core/errors"` (`packages/catalyst-core/src/errors/index.js`).

> **When to use:** `catalyst-core/errors` lets Catalyst packages (`catalyst-ai`, `create-catalyst-app`) share the framework error registry. Regular application routes and React components should continue throwing standard `Error` unless explicitly interoperating with Catalyst error codes.

## `CatalystError`

`Error` subclass carrying structured diagnostic fields (`this.name = "CatalystError"`):

| Field | Type | Description |
|-------|------|-------------|
| `code` | `string` | Canonical registry code from `ERROR_CODES` |
| `category` | `string \| undefined` | Error domain (`PREFLIGHT`, `BUNDLE`, `RUNTIME-WEB`, `RUNTIME-NATIVE`, `PROCESS`, `IOS`, `ANDROID`, `NATIVE`, `AI`, `CCA`) |
| `message` | `string` | Human-readable error message |
| `details` | `string \| undefined` | Extended context about the failure |
| `suggestedAction` | `string \| undefined` | Actionable remediation text |
| `docUrl` | `string \| undefined` | Link to the error catalog page |
| `cause` | `unknown` | Underlying caught error, when present |

## `ERROR_CODES`

Registry enum mapping symbolic names to canonical error codes (`PREFLIGHT-*`, `BUNDLE-*`, `RUNTIME-WEB-*`, `RUNTIME-NATIVE-*`, `PROCESS-*`, `IOS-*`, `ANDROID-*`, `NATIVE-*`, `AI-*`, `CCA-*`). Browse every code in the [Error Reference](/errors) or try the interactive catalog in [`examples/error-catalog`](https://github.com/tata1mg/catalyst-core/tree/main/examples/error-catalog).

## `createError`

```javascript
import { createError, ERROR_CODES } from "catalyst-core/errors";

const err = createError(ERROR_CODES.PREFLIGHT_CONFIG_KEY_MISSING, {
  details: "API_URL key missing from config/config.json",
});
```

Instantiates a `CatalystError` populated with registry defaults (`category`, `defaultMessage`, `defaultDetails`, `suggestedAction`) overridden by `{ message, details, suggestedAction, cause }`; `docUrl` is always computed from the error code via `getDocUrl(code)` and cannot be overridden.

## `getDocUrl`

Returns the documentation URL string corresponding to a registered Catalyst error code (`getDocUrl(code)`).

## `formatError`

Formats a `CatalystError` for terminal or log output across verbosity modes:

```javascript
import { formatError } from "catalyst-core/errors";

function logCatalystError(err) {
  console.error(formatError(err, "verbose"));
}
```

- `"default"`: compact `[CODE] message`, cause/details, suggested action, and docs link.
- `"verbose"`: boxed diagnostic output with timestamp, category, problem, and solution.
- `"debug"`: `verbose` output plus full `cause` chain, environment metadata (passed in by Node callers via `formatError(err, "debug", env)`), and stack trace.

## `wrapForeignError`

`wrapForeignError(stage, err)` wraps errors thrown by upstream toolchains (`stage`: `"BUNDLE"` | `"IOS"` | `"ANDROID"`) into the corresponding Catalyst stage code while preserving `err` unchanged on `.cause`.

## `wrapSSRError`

`wrapSSRError(stage, err)` wraps uncaught SSR pipeline exceptions (`stage`: `"RENDER"` | `"FETCHER"` | `"SERVER_SIDE_FUNCTION"` | `"REQUEST_HANDLING"`) into `RUNTIME-WEB-*` codes without discarding `err` on `.cause`.

## `wrapProviderError`

`wrapProviderError(provider, status, bodyText)` wraps failed HTTP responses from upstream AI providers (`ERROR_CODES.AI_UPSTREAM_ERROR`), attaching `cause.provider` and `cause.status`.
