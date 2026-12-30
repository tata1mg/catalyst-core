# Security headers and CSP

Every page the site serves runs only the inline scripts and styles the server authorised for that response. A visitor's browser enforces this through the `Content-Security-Policy` header, and nothing the page needs gets blocked.

## Sub-features

- `csp-nonce` sends a CSP whose `script-src` and `style-src` allow a per-response nonce and not `'unsafe-inline'`.
- `csp-fresh` gives every response a different nonce.
- `csp-clean` loads every page with zero `securitypolicyviolation` events, and the theme bootstrap still runs (`html[data-theme]` is set).
- `csp-fallback` sends the old `'unsafe-inline'` policy when catalyst-core supplies no nonce (flag off, or core older than 1.3.3).
- `headers-misc` sends `Referrer-Policy`, `Permissions-Policy` and a site-pinned `Access-Control-Allow-Origin` once each.

## How to get to it (user POV)

- Open any page: the landing page `/`, a docs page under `/content/...`, `/releases`, `/errors`, or a missing URL (404).
- Navigate client-side between docs pages from the sidebar.

## Driving it with verify-docs

Preconditions:

- `$V doctor` passes. Note the core mode. Nonce CSP needs local mode on a branch with the style-nonce fix, or lockfile mode on catalyst-core 1.3.3 or later, plus `"CSP_NONCE_ENABLE": true` in `docs/config/config.json`. The template sets it.

- **Every page, strict.** Run `$V drive sweep`. The summary shows `failing: 0`, and `distinctNonces` equals `pages`. `sweep.json` lists each page with `nonce: true`, `unsafeInline: false` and `violations: []`.
- **The check can fail.** Run the strict sweep on a build without nonces, for example `main` before PR #663, or lockfile mode on core 1.0.x. Run `$V drive sweep --limit 3`. Each row shows `nonce: false, unsafeInline: true`, and the recipe prints `FAIL sweep`.
- **Fallback is safe.** On that same build, run `$V drive sweep --policy any`. You get `failing: 0`: pages still load with no violations under the `'unsafe-inline'` policy.
- **One page's headers.** Run `$V drive page /`. `page-home.headers.json` holds the CSP and the other headers.
- **Client-side navigation.** Not scripted yet. Open a docs page with `$V drive page /content/Introduction/why-catalyst`, then click sidebar links (`a.docs-sidebar-link`) with `click({ force: true })`. The sidebar animates, so a normal click times out. Then read `window.__cspViolations`.

## Gotchas

- The CSP is sent only when `NODE_ENV=production`, which `npm run serve` sets. `npm run start` (dev) sends none.
- Local mode tests this branch's core. Production installs the lockfile core. A strict sweep that passes in local mode says nothing about production until the docs lockfile is bumped.
- Production's `config.json` comes from Vault, not the template. A flag that is on locally can be off in production.
- Cloudflare injects a bot-detection inline script and the Web Analytics beacon. Neither exists locally. Prove them with a sweep against `https://catalyst.1mg.com`.
- The theme bootstrap script renders inside the app and is allowed by its sha256 hash. Editing `BOOTSTRAP_SNIPPET` changes the hash automatically, but a hand-copied hash would break.
