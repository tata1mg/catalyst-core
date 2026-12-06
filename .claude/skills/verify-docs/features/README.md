# Docs site verification map

This directory is the maintained source for verifying the user-facing behaviour of the Catalyst docs site. Read this index before driving the site, then use the matching feature file as the recipe.

## Baseline preconditions

- Launch with `$V launch` (`V=.claude/skills/verify-docs/scripts/verify-docs`) on a port this run owns.
- `$V doctor` passes with no `FAIL`, and the build matches `HEAD`.
- Use `VERIFY_DOCS_CORE=lockfile` when the claim is about production, and the default local core when the claim is about this branch's renderer.
- Export `VERIFY_DOCS_RUN_ID=<feature>-<date>` so one proof keeps its artifacts together.
- Never drive an instance this run didn't start.

## Driving conventions

- Every recipe starts in a fresh browser context, so theme and localStorage start empty.
- Reach controls by accessible name (`Search`, `Toggle dark mode`, `Search documentation`), not by CSS position.
- Reach pages through the sitemap index (`/sitemap.xml` → per-section sitemaps), not a hand-written list.
- Treat each command as literal.

## Proof and skip reporting

- UI proof includes the JSON result, an ARIA snapshot or screenshot, and zero CSP violations.
- HTTP proof includes the recipe output in `redirects.txt` or `sweep.json`.
- Report the core mode (`local` or `lockfile`) and the build revision from `doctor` with every proof.
- Behaviour that needs Cloudflare (bot-detection script, Email Obfuscation, Web Analytics beacon) can't be proved locally. Mark it unverified, or run the recipe against the live site.
- Don't report an entry point as verified through a different one.

## Features

- [Security headers and CSP](./security-headers.md): nonce-based CSP on every page, with no violations.
- [Search](./search.md): the navbar button and ⌘K open the search dialog, and opening a result navigates.
- [Theme](./theme.md): dark and light toggle, persisted across reloads.
- [Legacy redirects and sitemaps](./redirects-and-sitemaps.md): old `/public_docs` URLs, the sitemap index, and 404s.
