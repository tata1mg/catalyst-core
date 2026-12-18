---
title: "Module Aliases in Catalyst (_moduleAliases)"
sidebar_label: "Module Aliases"
description: "Configure _moduleAliases in package.json for Vite and Catalyst's Node ESM loader: the 6 required aliases, reserved @catalyst prefixes, and custom paths."
slug: module-aliases
id: module-aliases
---

# Module Aliases

Catalyst resolves project import aliases across **both** Vite client/SSR bundling (`src/vite/vite.config.js`) and server-side Node ESM execution (`src/vite/node-loader.mjs`, registered before `server/index.js` loads `preServerInit`). Define aliases under `_moduleAliases` in `package.json`.

## Required & Default Aliases

Startup preflight (`validateModuleAlias` in `packages/catalyst-core/src/server/utils/validator.ts`) **requires** all six core aliases below in `package.json`. Projects using Redux/RTK templates also include `@store`:

```json title="package.json"
{
  "_moduleAliases": {
    "@api": "api.js",
    "@containers": "src/js/containers",
    "@server": "server",
    "@config": "config",
    "@css": "src/static/css",
    "@routes": "src/js/routes/",
    "@store": "src/js/store/index.js"
  }
}
```

Missing any of `@api`, `@containers`, `@server`, `@config`, `@css`, or `@routes` aborts `catalyst start`, `catalyst build`, and `catalyst serve` during static preflight.

## Reserved `@catalyst*` Prefix Restriction

Consumer apps **must not** define any `_moduleAliases` key matching `/^@catalyst($|[/-])/i` (such as `@catalyst`, `@catalyst/template`, or `@catalyst-utils`). Those prefixes are reserved internally by `catalyst-core`; defining one triggers `PREFLIGHT-008` (`PREFLIGHT_MODULE_ALIAS_RESTRICTED`). Unrelated prefixes such as `@my-helpers` or `@utils` are allowed.

## Usage in Components, Styles, and Server Hooks

```javascript
import Header from "@containers/Header/Header";
import fetchApi from "@api";
import "@css/base/layout.scss";
```

`@css` (`src/static/css`) is excluded from Vite's CSS-module transform so stylesheets imported from `@css/...` apply globally via a side-effect import (use a `.module.scss` file or a component `.scss` outside `src/static/css` when you need a `styles` binding).

Inside `server/index.js` and `server/server.js`, Catalyst's `node-loader.mjs` resolves `_moduleAliases` with extension probing (`.js`, `.jsx`, `.ts`, `.tsx`, `.mjs`, `.cjs`, `.scss`) and `index.*` directory fallbacks automatically, so extensionless alias imports work cleanly under Node ESM.

## tsconfig.json paths (Vite 8)

On Vite 8, Catalyst also reads `compilerOptions.paths` from the app's `tsconfig.json`, in `catalyst start`, `catalyst build` and the offline manifest:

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

## Keep aliases inside the app root

Point every alias, in `_moduleAliases` or `tsconfig.json` `paths`, at a file or folder inside the app root. Catalyst does not check this. If an alias points outside, such as `"@x/*": ["../../outside/*"]`, each file you import through it is bundled into the client or server build, and `catalyst start` serves it to the browser under `/@fs/`.
