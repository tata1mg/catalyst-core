# Legacy redirects and sitemaps

Old search-engine links still land on the right page, and crawlers get a sitemap index whose every URL is a live page.

## Sub-features

- `legacy-redirect` sends `/public_docs/...` and `/private_docs/...` URLs to the current permalink in a single 301.
- `sitemap-index` serves `/sitemap.xml` as an index of per-section docs sitemaps and per-category error sitemaps.
- `sitemap-live` makes every URL in every sitemap a direct 200, with no redirect.
- `not-found` returns a real 404 for an unknown page.

## How to get to it (user POV)

- Follow an old link such as `https://catalyst.1mg.com/public_docs/content/...` from a search result.
- A crawler fetches `/sitemap.xml`, then each listed sitemap.

## Driving it with verify-docs

Preconditions:

- `$V doctor` passes.

- **Everything at once.** Run `$V drive redirects`. This runs the repo's own `docs/scripts/smoke-seo.mjs` against the instance. `redirects.txt` ends with `seo smoke OK` and a count, for example `22 sitemaps (10 error), 195 URLs checked`.
- **Pages render, not just respond.** Run `$V drive sweep --policy any`. Every sitemap page loads in Chrome with `status: 200` and the theme set, and the extra missing path returns 404.

## Gotchas

- Sitemap `<loc>` values carry the production origin. The recipes request the same path on the local instance.
- Legacy links contain a literal newline in some generated URLs. `smoke-seo.mjs` covers those, so don't hand-write the cases.
- Error catalogue pages are listed in the per-category error sitemaps, so they are held to the same direct-200 rule.
