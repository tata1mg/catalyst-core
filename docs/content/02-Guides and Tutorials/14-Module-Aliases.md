---
title: "Module Aliases in Catalyst"
sidebar_label: "Module Aliases"
description: "Use Catalyst module aliases to replace long relative imports with shorter, more descriptive import paths that come pre-configured in new projects."
slug: module-aliases
id: module-aliases
---
# Module Aliases

Catalyst supports module aliases to create shorter, more descriptive import paths. These come pre-configured when setting up a new project.

## Default Aliases

Aliases are defined in the `_moduleAliases` field of your `package.json`. A new app starts with:

| Alias | Path |
|-------|------|
| `@api` | `api.js` |
| `@containers` | `src/js/containers` |
| `@server` | `server` |
| `@config` | `config` |
| `@css` | `src/static/css` |
| `@routes` | `src/js/routes/` |
| `@store` | `src/js/store/index.js` (Redux and Redux Toolkit templates only) |

Add your own by adding entries to `_moduleAliases`. Keep the first six: `npm run start`, `build` and `serve` stop with an error (PREFLIGHT-009) if one is missing. Names starting with `@catalyst` are reserved for the framework.

## Usage

Instead of relative paths:

```javascript
// Without aliases
import Header from "../../../containers/Header/Header";
import "../../../static/css/base/layout.css";
```

Use aliases:

```javascript
// With aliases
import Header from "@containers/Header/Header";
import "@css/base/layout.css";
```

## Benefits

- **Cleaner imports** - no more `../../../` chains
- **Easier refactoring** - move files without updating import paths
- **Consistent codebase** - same import style everywhere
