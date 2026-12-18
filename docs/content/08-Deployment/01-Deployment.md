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

## Early Hints

From `1.4.0`, Catalyst can tell a CDN which scripts a page needs, so the browser starts downloading them while the server is still rendering. Turn it on in `config/config.json`:

```json
{
    "CLOUDFLARE_EARLY_HINTS_ENABLE": true,
    "EARLY_HINTS_LINKS": [{ "url": "https://cdn.example.com", "rel": "preconnect" }]
}
```

Every `2xx` page response then carries a `Link` header with the page's scripts, the entries of `EARLY_HINTS_LINKS` and the entries the `getEarlyHintLinks` hook returns. A CDN with Early Hints, Cloudflare for example, learns the header from one response and sends it as a `103 Early Hints` to later visitors of the same URL. Early Hints also has to be enabled on the CDN. Without a CDN in front, the header is harmless: browsers treat it as an ordinary preload.

Things to know:

- The CDN replays the header to every visitor of the URL, so nothing in it may depend on the user, session or cookies.
- The value must be the JSON boolean `true`. The string `"true"` leaves it off.
- Catalyst waits for `getEarlyHintLinks` on every page request. Keep it synchronous, built from values already in memory.
- With `SCRIPT_INTEGRITY_ENABLE` on, script entries carry the scripts' `integrity` hashes, so the browser can use them.

The settings are listed under [Early Hints](/content/API%20Reference/configuration-api#early-hints) in the configuration reference, and the hook under [Early Hints links](/content/API%20Reference/ssr-lifecycle#early-hints-links).

## Stable Chunk Names

By default a change to one lazily loaded page renames the shared chunks that load it and every chunk that imports them, so a returning visitor downloads most of the app again after a release. `STABLE_CHUNK_NAMES_ENABLE` (from `1.4.0`) keeps the names of chunks whose code did not change:

```json
{
    "STABLE_CHUNK_NAMES_ENABLE": true
}
```

It acts on a shared chunk that 20 or more chunks import statically, which in practice means an app with 20 or more lazily loaded pages and widgets. A smaller app builds exactly as before. Add `STABLE_CHUNK_NAMES_STRICT: true` in CI to fail the build when a shared chunk could not be rewritten, instead of only warning. Rebuild after changing either setting. See [Configuration](/content/API%20Reference/configuration-api).

This works on Vite 6 only. On Vite 8 (Rolldown) the build leaves every shared chunk as it is and warns that stable chunk names are not supported yet, so it is the same as a build without the setting. `STABLE_CHUNK_NAMES_STRICT: true` fails that build. An app with no shared chunk builds as usual on both.

## Pre-Deploy Checklist

- Verify `PUBLIC_STATIC_ASSET_URL` points at your CDN or production asset host *before* `catalyst build`.
- Smoke-test `catalyst build && catalyst serve` locally (`NODE_ENV=production`) to confirm preflight passes and SSR metadata renders cleanly in `<head>`.
- Verify security headers (`Content-Security-Policy` matching `res.locals.cspNonce` if `CSP_NONCE_ENABLE` is enabled).
