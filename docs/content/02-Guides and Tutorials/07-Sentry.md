---
title: "Sentry Error Tracking in Catalyst"
sidebar_label: "Sentry Integration"
description: "Set up Sentry in a Catalyst app to capture errors, messages and breadcrumbs on both client and server across the SSR lifecycle."
slug: sentry-integration
id: sentry-integration
---

# Sentry Integration

Catalyst applications can initialize Sentry on both the client and server so errors, messages, and performance signals are captured consistently across the SSR lifecycle.

---

## Installation

First, install the required Sentry packages for your application:

```bash
npm install @sentry/react @sentry/node
```

From `1.9.0`, `catalyst-core/sentry` also works in an app without these packages: `ErrorBoundary` still shows its fallback, and `captureException`, `captureMessage` and `addBreadcrumb` do nothing.

## Basic Setup

Import the Sentry object from catalyst-core:

```javascript
import Sentry from "catalyst-core/sentry";
```

## Configuration

### `SENTRY_CONFIG`

Add a `SENTRY_CONFIG` key to `config/config.json`. Catalyst reads it on both server and client:

```json title="config/config.json"
{
  "SENTRY_CONFIG": {
    "dsn": "YOUR_SENTRY_DSN",
    "tracesSampleRate": 1.0,
    "clientOptions": {
      "environment": "development",
      "release": "1.0.0",
      "replaysSessionSampleRate": 0.1,
      "replaysOnErrorSampleRate": 1.0
    },
    "serverOptions": {
      "environment": "development",
      "release": "1.0.0",
      "profilesSampleRate": 1.0
    }
  },
  "CLIENT_ENV_VARIABLES": ["SENTRY_CONFIG"]
}
```

`dsn` is required, or `init()` skips setup with a warning. Top-level `tracesSampleRate` evaluates `sentryConfig.tracesSampleRate || 1.0`, so omitting it or setting top-level `tracesSampleRate: 0` falls back to `1.0` (`100%`). Everything in `clientOptions` or `serverOptions` is spread onto `Sentry.init` *after* the top-level setting on that side — set `tracesSampleRate: 0` inside `clientOptions` and/or `serverOptions` when you want `0%` tracing, along with `environment`, `release`, and other Sentry options. Listing `SENTRY_CONFIG` in `CLIENT_ENV_VARIABLES` makes the whole object available to the browser, including `serverOptions`. The DSN is safe to expose, but never put secrets in it, such as auth headers for a custom server transport or tokens. Keep those in server-only environment variables and read them in your server code.

## Initialization

### Client-side

Initialize Sentry on the client side in your `client/index.js` file:

```javascript
// client/index.js
import Sentry from "catalyst-core/sentry";

Sentry.init();
```

### Server-side

Initialize Sentry on the server side in `preServerInit()` so it is ready before the SSR server starts handling requests:

```javascript
import Sentry from "catalyst-core/sentry";

export const preServerInit = () => {
  Sentry.init();
};
```

## Why `preServerInit()` Is The Right Place

The server lifecycle hook runs before the Express app begins accepting traffic, which makes it the correct place for server-side monitoring startup. This keeps Sentry initialization aligned with server startup rather than hidden inside request-time code.

## Common Runtime Methods

The catalyst-core Sentry SDK exports several utility functions for error tracking and monitoring:

### `captureException`

Capture and report exceptions to Sentry:

```javascript
import Sentry from "catalyst-core/sentry";

try {
  // Some code that might throw an error
  throw new Error("Something went wrong!");
} catch (error) {
  Sentry.captureException(error);
}
```

### `captureMessage`

Send custom messages to Sentry:

```javascript
import Sentry from "catalyst-core/sentry";

Sentry.captureMessage("User performed a critical action", "info");
```

### `addBreadcrumb`

Add breadcrumbs to track the sequence of events leading up to an error:

```javascript
import Sentry from "catalyst-core/sentry";

Sentry.addBreadcrumb({
  message: "User clicked on submit button",
  level: "info",
  category: "ui.interaction",
});
```

### `ErrorBoundary`

Wrap React UI trees in `ErrorBoundary` from `"catalyst-core/sentry"` to catch render errors automatically, forward `componentStack` via `captureException`, and display a `fallback` element:

```jsx
import { ErrorBoundary } from "catalyst-core/sentry";
import { Outlet, useLocation } from "react-router";

export default function App() {
  const { pathname } = useLocation();

  return (
    <ErrorBoundary key={pathname} fallback={<p>Something went wrong.</p>}>
      <Outlet />
    </ErrorBoundary>
  );
}
```

After an error, the fallback stays until the boundary is mounted again. `key={pathname}` does that when the user opens another page. It also mounts everything inside the boundary again, so put the boundary around the page, not around the whole app.

## Production Guidance

- Set `environment` and `release` consistently on both client and server.
- Use tracing and profiling rates intentionally instead of copying high default values into production (if you need `0`, set `tracesSampleRate: 0` inside `clientOptions` / `serverOptions` because a top-level `0` falls back to `1.0`).
- Capture exceptions at the application boundaries, not in every small helper.
- Add breadcrumbs for meaningful user actions or server milestones, not for every trivial event.

## What To Verify

- client-side errors appear with the expected release and environment
- SSR and server startup failures are captured
- tracing settings do not create unnecessary volume
- source maps and release versions line up with your deployment process
