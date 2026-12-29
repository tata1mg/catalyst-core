---
title: "Catalyst API Reference Overview"
sidebar_label: "Overview"
description: "Complete entrypoint and export index for catalyst-core: root UI/router APIs, hooks, WebBridge, ClientRouter, logger, errors, otel, sentry, webmcp."
slug: overview
id: overview
---

# API Reference Overview

Catalyst ships its public API from `"catalyst-core"` and dedicated subpath entrypoints defined in `packages/catalyst-core/package.json`.

## Reference Sections

- [Hooks Overview](/content/API%20Reference/hooks) (`catalyst-core/hooks` & route hooks)
- [Error API](/content/11-API%20Reference/05-Error-API.md) (`catalyst-core/errors`)
- [Configuration API](/content/11-API%20Reference/02-Configuration.mdx) (`config/config.json`)
- [File Conventions](/content/11-API%20Reference/03-File-Conventions.md)
- [SSR Lifecycle](/content/11-API%20Reference/04-SSR-Lifecycle.md) (`server/index.js` hooks)
- [RouterDataProvider](/content/03-Routing/03-Router-Data-Provider.md)
- [Observability Guide](/content/02-Guides%20and%20Tutorials/06-Observability.md) (`otel`, `sentry`, `logger`)
- [WebMCP Integration](/content/20-WebMCP.md) (`webmcp`, `webmcp/shim`)

## Package Entrypoints & Exports

### Root Entry (`catalyst-core`)

`packages/catalyst-core/src/index.tsx` exports 15 named symbols:

- **Routing & data**: `RouterDataProvider`, `useRouterData`, `useCurrentRouteData`, `useRouterState`
- **Code splitting & hydration**: `split`, `hydrationReady`
- **Document & metadata (`Document Components`)**: `Head`, `Body`, `MetaTag`
- **Partial prerendering (PPR)**: `PPRDynamic`, `PPRHydrationBoundary`, `usePPRPhase`, `useIsPPRShell`, `usePPRRouteData`, `clearPPRCache`

#### Document Components

Use `Head`, `Body`, and `MetaTag` (`catalyst-core`) in `server/document.js` and `src/js/routes/utils.js`:

- `Head`: renders SSR document `<head>`, critical CSS, module scripts, optional CSP nonce (`CSP_NONCE_ENABLE`), and SRI integrity attributes (`SCRIPT_INTEGRITY_ENABLE`).
- `Body`: renders serialized SSR state, app markup (`props.jsx`), and trailing scripts inside `<body>`.
- `MetaTag`: renders route tags returned by `setMetaData` inside `<RouterDataProvider>`.

### Client Router (`catalyst-core/router/ClientRouter`)

- **`default`** (`clientRouter({ routerInitialState })`): registers Catalyst's service worker (unless `OFFLINE_SNAPSHOTS_ENABLE` is `false`) and returns the `createBrowserRouter(preparedRoutes({ routerInitialState }))` instance (`src/router/ClientRouter.ts`).

```javascript
import { hydrationReady } from "catalyst-core";
import { RouterProvider } from "react-router/dom";
import { hydrateRoot } from "react-dom/client";
import clientRouter from "catalyst-core/router/ClientRouter";

window.addEventListener("load", () => {
  hydrationReady().then(() => {
    const router = clientRouter({ routerInitialState: window.__ROUTER_INITIAL_DATA__ });
    hydrateRoot(document.getElementById("app"), <RouterProvider router={router} />);
  });
});
```

### Universal Native Bridge (`catalyst-core/WebBridge` & `catalyst-core/hooks`)

- **`catalyst-core/WebBridge`** (`default` export `WebBridge` singleton, `src/native/bridge/WebBridge.ts`): `catalyst-core/hooks` attaches it when it loads, so calling `WebBridge.init()` is optional (it returns `{ bridge, platform, getDeviceInfo }`); exposes `getDeviceInfo()`, callback registration, and platform transport primitives (`requestCameraPermission`, `requestHapticFeedback`).
- **`catalyst-core/hooks`**: exports 36+ native bridge and AI hooks, stage builders, error classes, and imperative helpers:
  - **Device, UI & platform**: `useDeviceInfo`, `useNetworkStatus`, `useSafeArea`, `useHapticFeedback`, `requestHapticFeedback`, `useNativeTransition`, `useDataProtection` (`useDataProtection` and `useHapticFeedback` have partial web fallbacks; `useNativeTransition` falls back to a CSS overlay on `document.body`)
  - **Camera, media & files**: `useCamera`, `useCameraPermission`, `requestCameraPermission`, `useVideoStream`, `useFilePicker`, `useMicrophone`, `requestMicrophonePermission`, `useSpeechRecognition`
  - **Notifications, auth & intents**: `useNotification`, `useNotificationPermission`, `requestNotificationPermission`, `useGoogleSignIn`, `useIntent`
  - **AI, vision, speech, agents & pipelines**: `useAI`, `useVision`, `VisionError`, `useTranscribe`, `TranscribeError`, `useAgent`, `usePipeline`, `runPipeline`, `transcribeStage`, `jsonStage`, `imageStage`, `speechStage`, `codeStage`, `requestImage`, `requestSpeech`, `useImageGen`, `useSpeech`, `useLiveTranscribe`, `registerDeviceImageEngine`, `deviceImageSupport`, `unloadDeviceImage`

See [Hooks Overview](/content/API%20Reference/hooks).

### Structured Logging (`catalyst-core/logger`)

- `configureLogger(config)` (`src/logger.js`): creates console and daily-rotating file loggers (`logs/{info,debug,error}/%DATE%.*.log`) supporting `enableDebugLogs`, `enableFileLogging`, and `enableConsoleLogging`, safely handling `Error` instances and circular objects. Installs the instance as `global.logger`.

### Error Registry (`catalyst-core/errors`)

Shared error classes and helpers (`src/errors/index.js`) intended primarily for Catalyst packages (`catalyst-ai`, `create-catalyst-app`) interoperating with the error catalog; app code should normally throw standard `Error`:

- `CatalystError`: structured `Error` subclass carrying `code`, `category`, `details`, `suggestedAction`, `docUrl`, and `cause`.
- `ERROR_CODES`: canonical enum of `PREFLIGHT_*`, `BUNDLE_*`, `RUNTIME_*`, `PROCESS_*`, `IOS_*`, `ANDROID_*`, `NATIVE_*`, `AI_*`, and `CCA_*` codes.
- `createError(code, overrides?)`: instantiates a `CatalystError` from `ERROR_CODES`.
- `formatError(err, mode?, env?)`: formats `"default"`, `"verbose"`, or `"debug"` terminal diagnostics.
- `getDocUrl(code)`: resolves the documentation URL for a Catalyst error code.
- `wrapForeignError(stage, err)`: wraps `BUNDLE`, `IOS`, or `ANDROID` tool errors while keeping `cause`.
- `wrapSSRError(stage, err)`: wraps `RENDER`, `FETCHER`, `SERVER_SIDE_FUNCTION`, or `REQUEST_HANDLING` SSR failures.
- `wrapProviderError(provider, status, bodyText)`: wraps upstream AI provider HTTP responses.

### OpenTelemetry (`catalyst-core/otel`)

Exports telemetry setup and instrumentation helpers (`src/otel.js`, active when `OTEL_ENABLE` is `true` in `config/config.json`):

- **`default`**: `Otel` (`Otel.init(config)` — initializes tracing, custom CPU/memory metrics, and optional status-aware `errorSampling`).
- `withObservability(serviceName, fn, name?)`: wraps sync/async functions in a trace span.
- `withSyncObservability(serviceName, fn, name?)`: synchronous span wrapper preserving sync return values.
- `responseFlushMiddleware`: Express middleware recording `response.flush` / `response.compress` timing.
- `IS_BOT_KEY`: OpenTelemetry context key marking crawler/bot requests (`http.response.is_bot`).

### Sentry (`catalyst-core/sentry`)

Wrapper over `@sentry/node` (SSR) and `@sentry/react` (browser), configured via `SENTRY_CONFIG` (`src/sentry.js`):

- `init()`: initializes server or browser Sentry client using `process.env.SENTRY_CONFIG`.
- `captureException(error, context?)`: forwards exceptions to Sentry.
- `captureMessage(message, level?)`: sends log messages (`"info"` default).
- `addBreadcrumb(breadcrumb)`: appends a diagnostic breadcrumb.
- `ErrorBoundary`: React class component capturing render errors via `captureException`.
- **`default`**: object exporting `{ init, captureException, captureMessage, addBreadcrumb }`.

### WebMCP (`catalyst-core/webmcp` & `catalyst-core/webmcp/shim`)

Experimental browser-side agent tooling (`src/webmcp/index.js` & `src/webmcp/shim-entry.js`):

- **Primary API**: `WebMcpProvider`, `useTool`, `WebMcpError`, `WEBMCP_ERROR_CODES`, and `installShim` (`catalyst-core/webmcp/shim`).
- **Registry & schema helpers**: `inspect`, `invokeTool`, `isNative`, `flattenRoutes`, `declarativeToolFor`, `frameworkTools`, `toolNameFromPath`, `paramNames`, `fillPath`, `buildInputSchema`, `pageInfoTool`, `flattenHeadElements`. See [WebMCP Integration](/content/20-WebMCP.md).
