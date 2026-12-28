# Catalyst docs

The documentation site at [catalyst.1mg.com](https://catalyst.1mg.com), built
with Catalyst itself.

## Setup

`config/config.json` is gitignored — it holds per-environment hostnames:

```bash
npm install
cp config/config_template.json config/config.json
```

## Running

```bash
npm start          # dev server
npm run build      # production build
npm run serve      # serve the production build (port 3005)
```

`prestart` and `prebuild` run `docs:generate` for you, so the routes are always
built from the current content.

## How content becomes pages

Everything under `content/` is the source. `scripts/generate-docs-manifest.mjs`
walks it and emits, into the gitignored `src/js/generated/`:

- `docsManifest.json` — URL and page metadata: title, description, category
  chain, TOC, prev/next (no search text)
- `docsSearch.json` — URL-keyed `searchText` used by the search modal and the
  WebMCP tools, loaded lazily by `search.js`
- `docsRoutes.jsx` — one route per page, each loaded through `split()`
- `pages/route-N.jsx` and `pageFactories.jsx` — the per-page route modules
  (compiled MDX, `<head>` tags, JSON-LD) and the helpers they share
- compiled MDX, one `.mjs` module per page

It also copies images into `public/`, and writes one
`sitemap-docs-<section>.xml` per sidebar section, `sitemap-sections.json` (the
list the server reads) and `robots.txt`. No static `sitemap.xml` is generated:
`/sitemap.xml` is an index the server builds from those section sitemaps plus
one sitemap per error category (`/sitemap-errors-<category>.xml`). Every release
build reads the repository's `errors/index.json` and bundles that catalog for
the error pages and sitemaps. The build fails if the file is missing, invalid,
or has no valid entries. Rebuilding for a release refreshes the catalog.
The per-code GitHub links are available as source references.

Nothing in `src/js/generated/` or `public/` is committed. Both are rebuilt on
every run, so edit `content/` and never the output.

### Release pages

`/releases` lists the release announcements and `/releases/<version>` shows
one, with its release film above that version's section of
`packages/catalyst-core/changelog.md`. The full changelog stays at
`/content/changelog` (`/content/releases` 301s there).

To announce a release:

1. Make sure the changelog has a `## [x.y.z] - date` section. The generator
   fails if `release-pages.json` lists a version the changelog does not.
2. Upload the film to the GitHub release:
   `gh release upload catalyst-core@x.y.z catalyst-core-x.y.z.mp4`. Use the
   1080p share render (H.264, faststart) and keep it under about 15 MB.
3. Save a poster frame as `static/img/releases/x.y.z.jpg` (1280px wide).
4. Add the entry at the top of `release-pages.json` (newest first) with the
   headline, a one-sentence summary, the tag, the video URL and the poster.

The poster also becomes the page's social card image.

For a fuller announcement, add `release-stories/x.y.z.mdx`. The page then
shows a centred headline, the film with the two `notes` from
`release-pages.json` beside it, and the story, with the changelog section
folded into "Full release notes" below. The story uses the components in
`src/js/containers/Releases/storyComponents.js` (`Section`, `Snippets`,
`Feature`, `Farewell`, `Fixes`, `Tip`, `Thanks`); `1.1.0.mdx` is the
reference. Card images live in `static/img/releases/x.y.z/`.

### Adding a video

Search engines only index a video they can understand, so every video needs the
same details, and `npm test` fails when one is missing.

- **Release film:** in `release-pages.json` set `video` (https URL), `poster`
  (a file under `public/img/releases/`), `summary` and `videoSeconds` (length in
  whole seconds; `ffprobe -show_entries format=duration <url>` prints it).
  The generator adds the `VideoObject` markup and the video sitemap entry.
- **Talk on a page:** add the card to `<VideoLinkGrid items={[...]}>` with a
  title, speaker and short description, and add the same talk under `videos:` in
  the page frontmatter: `id`, `name`, `speaker`, `uploadDate`, `duration`
  (like `PT25M6S`) and `description` (70+ characters). Copy the date, length and
  description from the YouTube page. Put the thumbnail at
  `public/img/talks/<id>.jpg`.
- Players use `youtube-nocookie.com`; that is the only frame origin the CSP
  allows (`server/server.js`).

### URLs are a contract

The site was Docusaurus until recently, and its URLs are indexed. The generator
reproduces the Docusaurus permalink scheme exactly — numeric `NN-` prefixes
stripped per path segment, spaces and case preserved, frontmatter `slug`/`id`
honored — so a page keeps the address it already had.

`npm run docs:check-links -- --strict` runs in CI and fails the build on a
broken link or asset.

Docusaurus served under a `/public_docs` prefix; this app serves at the root and
301s the old prefix, so existing links keep working. Those redirects live in
`server/server.js`, along with the 410s for pages the old platform had and this
one doesn't.

### Admonitions

`:::note` / `:::tip` / `:::info` / `:::warning` / `:::danger` / `:::caution`
work, with an optional title:

```markdown
:::warning Version scope
This applies to 0.2.x and earlier.
:::
```

Docusaurus's space-separated title is not valid `remark-directive` syntax — it
wants `:::warning[Version scope]`. Rather than rewrite the content, the fence is
normalized before parsing (`scripts/remark-admonitions.mjs`), so either form
works.

## Deployment

`Dockerfile` builds and runs the app; its context is this directory. The image
runs Catalyst's own SSR server on port 3005 — there is no separate Express app
in front of it any more.

The image bakes `config_template.json` as a starting point. **Overwrite or mount
the real `config/config.json` at deploy time.** Leaving the template in place
does not fail the build or the health check — it just makes SSR emit
`localhost:3005` asset URLs, so pages return 200 while loading nothing.

## Versioning

`versions.json` lists the majors the site serves. Latest is built from
`content/` at the current URLs. Every other entry is built from `content/` as it
was at a git ref and served under `/v/<major>/`, with a canonical link and
`noindex` pointing readers and search engines at latest.

When a new major ships, before its release PR merges:

1. Freeze the outgoing docs: `git tag catalyst-docs-1.x origin/main && git push origin catalyst-docs-1.x`.
2. In `versions.json`, give the outgoing entry `"ref": "catalyst-docs-1.x"` and drop its
   `latest`; add the new major as `{ "label": "2.x", "major": 2, "ref": "HEAD", "latest": true }`.
3. Add `node docs/scripts/generate-docs-manifest.mjs --export` to the Devtron pre-build
   script, before `docker build`. The image has no `.git`, so the export cannot run inside
   it. A missing export fails the build rather than shipping a site without that version.

Exception: `0.x` (the webpack-era docs, frozen at `66919ead`) is **vendored**: its files are committed under
`versions/0/`, and `--export` skips any version whose directory is tracked. Do not re-export it; edit the files
there if the archive ever needs a fix.

Nothing else is needed. The export lands in `versions/` (gitignored), `COPY docs ./docs`
ships it, and the normal build picks it up.

## Performance and accessibility checks

Docs CI runs three mobile Lighthouse audits per route against the same production
build server as the smoke tests. Accessibility, best practices, SEO, and transfer
budgets can fail the job. Performance changes produce warnings on the local CI build.
The weekly production workflow and its manual trigger check the same routes on
catalyst.1mg.com. Production performance, accessibility, best practices, and SEO
all have hard floors.

The workflow logs show the median for each category and route, its reference score,
and the effective limit. Download the HTML and JSON reports from the run summary
to inspect the audits and metrics such as LCP, CLS, and TBT. Local transfer budgets
allow about 10% above the measured total transfer and largest first-party script
transfer for each route. Baseline regressions of more than three points are
reported, subject to each category's floor.

To reproduce the local check, run `npm run build` and `npm run serve` from
`docs/` with Chrome available. Leave the server running on port 3005 and run
the following from a second terminal in `docs/`.

```sh
npx --yes --package=@lhci/cli@0.15.1 lhci collect
npx --yes --package=@lhci/cli@0.15.1 lhci assert
node scripts/check-lighthouse-baseline.mjs
```

For production, export `LHCI_TARGET=prod` before running these commands.
The checker also accepts `--reports <directory>` and `--tolerance <fraction>`
for local inspection. To record sustained improvements, collect a fresh set of
reports for the intended target and run
`node scripts/check-lighthouse-baseline.mjs --update`. This raises reference
scores while preserving floors and transfer budgets. Review and commit the
baseline diff in a PR. The local reference and transfer budgets come from the
median of three runs in the CI docs job, which builds against this repo's
catalyst-core (the same environment every PR is checked in); budgets carry 10%
headroom. A build on your machine uses the pinned npm catalyst-core, so its
bundle sizes differ from CI and are not comparable. Production starts
with floors and can record score references after a passing production run.

## Tag coverage

Run `node docs/scripts/docs-coverage.mjs` from the repo root to see how many
public items have a mapped page and an attached `@docs` tag. The report also
shows how many functions each page documents. Contract exclusions do not count
as untagged. CLI commands, configuration, and package entry points are reported
separately because they have no declaration to tag today.

To increase coverage, add `/** @docs <id> */` above the exported declaration
using its public-surface contract ID. Run
`node docs/scripts/docs-coverage.mjs --update` locally and commit the updated
baseline. The docs tests enforce the existing minimum per kind. Individual
untagged items can still be documented. Use `--json` for the complete report.

### Customising a release card

Earlier release cards use the Catalyst artwork by default. To give one release
a mint-tinted background, add `"card": { "tone": "mint" }` to its entry in
`docs/release-pages.json`. Omit the field for the default purple tint. The card
uses the same logo, text colours and layout with either palette. The `poster`
field still supplies the film thumbnail and social metadata.

### Content Security Policy

For docs UI, put styles in CSS classes. Inline `style` attributes are blocked.
Inline scripts and style tags need the request nonce or a matching CSP hash.
Check the production build with `node scripts/check-csp.mjs <baseUrl>` from `docs/`.
Use `--expect-style-fallback` only when verifying a deployment pinned to core without style nonces.
