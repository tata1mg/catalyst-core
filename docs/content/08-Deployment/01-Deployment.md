---
title: "Deploying a Catalyst Web App"
sidebar_label: "Catalyst App Deployment"
slug: catalyst-app-deployment
id: catalyst-app-deployment
description: "Deploy a Catalyst 1.x SSR app: build outputs, CLIENT_ENV_VARIABLES preflight (.catalyst-build.json), SRI/CSP flags, PM2, and Docker setup."
---

# Catalyst App Deployment

Use this workflow to build, validate, and run a Catalyst `1.x` production SSR web server alongside its static browser bundles.

## Production Flow

1. Run `catalyst build` (or `npm run build`).
2. Start the Node SSR server with `catalyst serve` (or `npm run serve`), optionally supervised by PM2 or a container entrypoint.
3. Ship raw stdout/stderr logs (`catalyst serve` passes app output directly to stdout/stderr once bound for log collectors).

## Build Output

`catalyst build` (`BUILD_OUTPUT_PATH`, `"build"` by default) emits:

- `build/client/assets/`: fingerprinted JS/CSS chunks plus `.br` and `.gz` pre-compressed variants served by Express (`maxAge: "1y"`).
- `build/server/`: compiled SSR entry modules (`server.js` / `index.js`).
- `build/.vite/`: Vite client/SSR manifests and, when `SCRIPT_INTEGRITY_ENABLE` is `true`, `.vite/integrity.json`.
- `.catalyst-build.json`: build-time config fingerprint used by `catalyst serve` preflight (`PREFLIGHT-022`).
- `catalyst-offline-manifest.json`, `catalyst-sw.js`, and `offline.html` at the build root (skipped when `OFFLINE_SNAPSHOTS_ENABLE` is `false`).

## Configuration, Preflight, and Security Flags

Configure `config/config.json` before running `catalyst build`:

- **Required keys**: `NODE_SERVER_HOSTNAME`, `NODE_SERVER_PORT`, `BUILD_OUTPUT_PATH`, `PUBLIC_STATIC_ASSET_PATH`, `PUBLIC_STATIC_ASSET_URL`, and `CLIENT_ENV_VARIABLES`.
- **Rebuild guard (`.catalyst-build.json`)**: Because Vite inlines `PUBLIC_STATIC_ASSET_URL`, `PUBLIC_STATIC_ASSET_PATH`, and every key listed in `CLIENT_ENV_VARIABLES` at build time, `catalyst serve` refuses to boot with `PREFLIGHT-022` if those values in `config/config.json` differ from `.catalyst-build.json`. Always rebuild after changing client-exposed env values.
- **`CSP_NONCE_ENABLE` (`boolean`)**: Generates a per-request CSP nonce (`res.locals.cspNonce`) before `addMiddlewares` runs and adds `nonce` attributes to Catalyst-rendered `<script>` tags (never CSS).
- **`SCRIPT_INTEGRITY_ENABLE` (`boolean`)**: Adds `integrity` (`sha384-...`) and `crossorigin="anonymous"` to Catalyst-rendered `<script>` and `modulepreload` document tags from `build/.vite/integrity.json` (scripts loaded via static `import` or dynamic `import()` are outside document-tag SRI). Rebuild after toggling.

## Process Management (PM2 & Docker)

Example PM2 runtime command (customize `ecosystem.config.js` in your app repository):

```bash
NODE_ENV=production pm2-runtime ./ecosystem.config.js --wait-ready --listen-timeout 15000
```

Example Docker image targeting Catalyst's minimum Node `22.12` runtime:

```dockerfile
FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build
EXPOSE 3005
CMD ["npm", "run", "serve"]
```

## Pre-Deploy Checklist

- Verify `PUBLIC_STATIC_ASSET_URL` points at your CDN or production asset host *before* `catalyst build`.
- Smoke-test `catalyst build && catalyst serve` locally (`NODE_ENV=production`) to confirm preflight passes and SSR metadata renders cleanly in `<head>`.
- Verify security headers (`Content-Security-Policy` matching `res.locals.cspNonce` if `CSP_NONCE_ENABLE` is enabled).
