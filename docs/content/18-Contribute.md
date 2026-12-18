---
title: "Contribute to Catalyst Core"
sidebar_label: "Contribution"
description: "Set up catalyst-core locally, run unit tests and builds, pick the right issue or PR template, and follow error and MCP sync rules."
slug: contribution
id: contribution
---

# Contributing to Catalyst

Contributions happen in [tata1mg/catalyst-core](https://github.com/tata1mg/catalyst-core) through GitHub Issues, Discussions, and Pull Requests. Join community conversations in [GitHub Discussions](https://github.com/tata1mg/catalyst-core/discussions) or on [Discord](https://discord.gg/GTzYzP8X6s).

## Local Repository Setup

```bash
npm run setup   # installs dependencies and creates local docs config
```

Common workspace scripts in the monorepo:

- `npm run core:build` — build `packages/catalyst-core/dist/`
- `npm test --workspace packages/catalyst-core` — run TypeScript checks and the Vitest unit suite for `catalyst-core`
- `npm run core:test` — pack `catalyst-core`, build `examples/catalyst-core-test`, and run its Playwright fixture suite
- `npm run cca:test` — run `create-catalyst-app` template tests
- `npm run docs:build` — validate and build the documentation site

## Filing Issues

Select the matching GitHub issue template (`Bug report`, `Feature request`, `Documentation`, `Dependency update`, or `Question`). Open-ended design questions belong in [GitHub Discussions](https://github.com/tata1mg/catalyst-core/discussions).

## Pull Requests & Checklist

Create PRs with the appropriate template (`?template=fix.md`, `?template=feature.md`, or `?template=chore.md`, or `gh pr create --template fix.md`):

- **`fix`**: include root cause, reproduction, regression test, and affected error codes.
- **`feature`**: describe motivation, regenerate error catalog docs (`node packages/catalyst-core/src/errors/generateDocs.js`) for any new error codes, and verify coverage.
- **`chore`**: confirm no runtime behavior change and state what triggered the change.

Every PR checks:

- `npm run test:unit` and `npm run lint` pass cleanly from the repository root (covering workspace, MCP, and release suites).
- Changed files avoid raw `throw new Error(...)` where structured `CatalystError` codes apply.
- Coverage gate (`coverage-summary`) does not regress.
- Changes under `.github/` issue/PR templates stay synchronized with `packages/catalyst-core/mcp_v2/tools/github.js` (`mcp_v2/test/github.test.ts`).

`.husky/pre-commit` runs `lint-staged`, `test:unit`, secret scanning, and docs contract checks as fast local feedback; CI enforces the full required suite.
