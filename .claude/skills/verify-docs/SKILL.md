---
name: verify-docs
description: Launch the Catalyst docs site (docs/, served at catalyst.1mg.com) as a production build, drive it in headless Chrome, and capture evidence. Use it to prove a change to docs/ or to catalyst-core's SSR renderer works in the real site, for example CSP and security headers, search, theme, legacy redirects and sitemaps, or any docs page. Works on a fresh checkout and on a worktree.
---

# Verify the docs site

The docs site is a Catalyst app in `docs/`. In production it runs as `catalyst serve` behind Cloudflare. This skill builds it the same way CI does, serves the production build on a port of its own, and drives it with Playwright on the system Chrome. Every command below is literal. Run them from the repo root.

`V=.claude/skills/verify-docs/scripts/verify-docs`

## Launch

```bash
$V launch                              # build against this checkout's catalyst-core (as CI does)
VERIFY_DOCS_CORE=lockfile $V launch    # build against the published core in docs/package-lock.json (as the prod image does)
```

- It installs root and `docs/` dependencies if they are missing. Then it runs `sync-core` (local mode) or `npm --prefix docs ci` (lockfile mode), writes `docs/config/config.json` from the template with the port changed, runs `npm run docs:build`, and starts `npm --prefix docs run serve`.
- It is ready when the script prints `ready: http://localhost:<port>`. That line comes only after both `/` and `/sitemap.xml` answer 200. A cold launch takes about 1–2 minutes.
- The port is `VERIFY_DOCS_PORT`, default `3015`. Port 3005 is the docs default and is often held by a developer's own server. If the port is taken, launch refuses and names the pid. Pick another port. Never kill a process you didn't start.
- Two checkouts can run side by side on different ports. State lives under `~/.cache/verify-docs/state/<checkout+port hash>`.
- An existing `docs/config/config.json` is saved and put back by cleanup.
- Local mode leaves the local core build in `docs/node_modules`. Use lockfile mode, which reinstalls from the lockfile, whenever the question is "what will production do".

## Doctor

```bash
$V doctor
```

Doctor is read-only. Run it first whenever something looks off. It checks five things:
- the launched process is alive;
- the port's listener descends from that process;
- the build revision matches `HEAD` (a `WARN` means you must relaunch to test new commits);
- which `catalyst-core` version is installed, and the mode;
- `/` returns 200, is a Catalyst SSR render (`__CATALYST_IS_BOT__` in the HTML), and sends a `Content-Security-Policy` header.

Any `FAIL` means don't drive this instance.

## Drive

```bash
$V drive sweep [--limit N] [--policy nonce|any]   # every sitemap page + /errors + a 404, fresh context each
$V drive search <query>                           # navbar Search button, open a result, ⌘K reopens
$V drive theme                                    # Toggle dark mode, reload, value persists
$V drive redirects                                # docs/scripts/smoke-seo.mjs: sitemap URLs 200, legacy URLs one 301, unknown 404
$V drive page <path>                              # ARIA snapshot, full-page screenshot and headers of one page
```

- The first `drive` installs `playwright-core@1.49.1` into `~/.cache/verify-docs/node`. Chrome comes from `CHROME_PATH`, default `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`.
- Each recipe exits 0 on PASS and 1 on FAIL, and prints a one-line JSON result.
- `sweep --policy nonce` is the default and the strict check: every page must send a CSP with a nonce, no `'unsafe-inline'`, a different nonce per response, and no `securitypolicyviolation` events. `--policy any` checks status, hydration and violations only. Use it on a build without nonce CSP, for example `main` before PR #663 or lockfile mode on core 1.0.x.
- Selectors are the site's accessible names. They are listed per feature in `features/`.

## Evidence

- Every drive writes to `~/.cache/verify-docs/artifacts/<run-id>/`. The run id is `VERIFY_DOCS_RUN_ID`, or a timestamp if unset. Set it once and export it so one proof keeps all its files together.
- Files written:
  - `sweep.json`: every page row, plus the summary and the failures;
  - `search.json`, `search-results.aria.txt`, `search-results.png`, `search-opened.png`;
  - `theme.json`, `theme-before.png`, `theme-after-reload.png`;
  - `redirects.txt`;
  - `page-<slug>.{png,aria.txt,headers.json}`.
- Proof standards:
  - Drive the user path: click the visible control, reach pages through the sitemap. Don't use internal setters.
  - Record both the action and the resulting state. The recipes save the value before and after.
  - For CSP, the browser's `securitypolicyviolation` events are the proof. Header text alone isn't.
  - A sweep that passes proves nothing unless the same check can fail. Show that once: for example, run the strict sweep on a build without nonces and see it fail.
- This is a stand-in for production. It has no Cloudflare in front and no Vault config, and local mode doesn't use the lockfile core. Cloudflare's injected scripts and Email Obfuscation aren't present locally. To prove behaviour behind Cloudflare, run `node .claude/skills/verify-docs/scripts/driver.mjs sweep` against the live site with `VERIFY_DOCS_BASE=https://catalyst.1mg.com`, `VERIFY_DOCS_OUT` and `VERIFY_DOCS_PW=~/.cache/verify-docs/node` set.

## Cleanup

```bash
$V cleanup
```

Cleanup stops the process tree this checkout launched, recorded by pid; never anything by name. It restores or removes `docs/config/config.json` and deletes the state dir. It keeps `~/.cache/verify-docs/artifacts/`. Run it after every failed iteration too. In local mode, `docs/node_modules` still holds the synced core afterwards; `npm --prefix docs ci` restores the lockfile version.

## Feature map

Read [features/README.md](features/README.md) before you drive. Each feature file there gives the user entry points, the recipe, and what proves the feature works. `/pstack:maintain-verification-skill` keeps the map honest as the site changes.
