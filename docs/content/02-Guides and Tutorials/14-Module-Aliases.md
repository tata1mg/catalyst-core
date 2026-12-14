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

Add your own by adding entries to `_moduleAliases`.

## Usage

Instead of relative paths:

```javascript
// Without aliases
import Header from "../../../containers/Header/Header";
import styles from "../../../static/css/base/layout.css";
```

Use aliases:

```javascript
// With aliases
import Header from "@containers/Header/Header";
import styles from "@css/base/layout.css";
```

## tsconfig.json paths (Vite 8)

On Vite 8 (`--vite8`), Catalyst also reads `compilerOptions.paths` from the app's `tsconfig.json`, in `catalyst start`, `catalyst build` and the offline manifest:

```json
{
    "compilerOptions": {
        "baseUrl": ".",
        "allowJs": true,
        "paths": { "@ui/*": ["src/ui/*"] }
    }
}
```

- `.ts` and `.tsx` files get these paths. `.js` and `.jsx` files get them only with `"allowJs": true`.
- `jsconfig.json` is not read.
- When `_moduleAliases` and `paths` define the same prefix, `_moduleAliases` wins.
- Files under `server/` are loaded by Node, not Vite, so they only see `_moduleAliases`.
- Vite 6 does not read `paths`. Use `_moduleAliases`.

## Benefits

- **Cleaner imports** - no more `../../../` chains
- **Easier refactoring** - move files without updating import paths
- **Consistent codebase** - same import style everywhere
