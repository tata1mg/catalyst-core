---
title: "CSP Nonces and Subresource Integrity"
sidebar_label: "CSP Nonces & SRI"
description: "Ship strict Content-Security-Policy headers without unsafe-inline using CSP_NONCE_ENABLE, SCRIPT_INTEGRITY_ENABLE, and custom document nonces in Catalyst."
slug: csp-nonces-and-sri
id: csp-nonces-and-sri
---

# CSP Nonces and Subresource Integrity (SRI)

Catalyst includes first-class support for per-request **CSP nonces** (`CSP_NONCE_ENABLE`) and build-time **Subresource Integrity hashes** (`SCRIPT_INTEGRITY_ENABLE`) so production React SSR apps can lock down script execution without third-party plugins.

## 1. Enable Both Flags in `config/config.json`

```json title="config/config.json"
{
  "CSP_NONCE_ENABLE": true,
  "SCRIPT_INTEGRITY_ENABLE": true
}
```

Rebuild (`npm run build`) after changing either flag — `SCRIPT_INTEGRITY_ENABLE` writes `sha384` hashes into `build/.vite/integrity.json` during the production build.

## 2. Emit the Per-Request CSP Header

When `CSP_NONCE_ENABLE` is `true`, Catalyst generates a fresh base64 nonce on `res.locals.cspNonce` **before** `addMiddlewares(app)` executes and applies it to every Catalyst-rendered `<script>` tag (never CSS).

```javascript title="server/server.js"
export const addMiddlewares = (app) => {
  app.use((req, res, next) => {
    const nonce = res.locals.cspNonce;
    res.setHeader(
      "Content-Security-Policy",
      [
        "default-src 'self'",
        `script-src 'self' 'nonce-${nonce}'`,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: https:",
      ].join("; ")
    );
    next();
  });
};
```

> If you generate your own nonce (for example with `helmet`), assign it unconditionally on every request to `res.locals.cspNonce` as a valid base64 string. Catalyst rejects malformed values and substitutes its own.

## 3. Noncing Custom Scripts in `server/document.js`

Any inline `<script>` or external tag you render directly in `server/document.js` needs `nonce={props.nonce}`. Note that if you run a custom HTML post-processor or inject scripts in middleware (the pattern used by Catalyst's own docs site in `docs/server/nonceHtml.js`), rewrite those `<script>` tags with the same `res.locals.cspNonce`.

## 4. Interaction with PPR, Static Cache & Early Hints

- **PPR (`renderMode = "ppr"`):** Catalyst builds the cached shell with a nonce placeholder and substitutes each visitor's `res.locals.cspNonce` at flush time. Shells with and without nonces are cached separately.
- **Static cache (`renderMode = "static"`):** Requests carrying a `res.locals.cspNonce` bypass the shared static HTML cache and render fresh.
- **Early Hints (`103`):** When `SCRIPT_INTEGRITY_ENABLE` is `true`, Catalyst appends the matching `integrity` attribute to script entries in the `Link` header so browsers can reuse the preloaded bytes.

## Limitations to Know

- SRI applies to **document-rendered `<script type="module">` and `modulepreload` tags** (not CSS, not dynamically imported chunks, and not custom scripts you add manually).
- Do not let a CDN minify or modify built JS files after `catalyst build`, or browsers will reject the mismatched `sha384` hash.
- Cross-origin asset hosts must send `Access-Control-Allow-Origin` headers for SRI checks.

## Related Docs

- [Security Best Practices](/content/Best%20Practices/security)
- [Early Hints & Bot-Aware SSR](/content/Core%20Concepts/early-hints-and-bot-ssr)
- [Configuration API](/content/11-API%20Reference/02-Configuration.mdx)
