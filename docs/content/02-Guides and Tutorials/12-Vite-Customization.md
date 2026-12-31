---
title: "Vite Customization in Catalyst 1.x"
sidebar_label: "Vite Customization"
description: "Customize the Catalyst Vite build with a root-level buildConfig.js: add browser and SSR plugins and tune the dev server base, HMR and allowed hosts."
slug: vite-customization
id: vite-customization
---

# Vite Customization

Catalyst builds the browser and SSR runtimes with Vite. Applications can append plugins to
either pipeline through a root-level `buildConfig.js` file.

```javascript title="buildConfig.js"
import { visualizer } from "rollup-plugin-visualizer"

export default {
    clientPlugins: [visualizer()],
    ssrPlugins: [],
}
```

Catalyst already includes `vite-plugin-svgr` and the React plugin, so do not add them again.

## Configuration Contract

`clientPlugins` are appended to the production browser build. `ssrPlugins` are appended to the
production server-renderer build. Both values default to empty arrays.

Use client-only plugins only in `clientPlugins`. Plugins that transform modules required during SSR
must also be included in `ssrPlugins` when their server behavior is compatible.

In development (`npm run start`) there is a single Vite dev server for the browser and SSR. It applies
`ssrPlugins` and does not apply `clientPlugins`, so a plugin whose transform your code needs in
development must be listed in `ssrPlugins` as well.

Catalyst supplies the base Vite configuration, including aliases, React transformation, SSR
externals, output directories, manifests, split-component cache keys, and asset categorization.
`buildConfig.js` exposes plugin lists and `devServer` tuning. Vite merges what a plugin's `config`
hook returns into the resolved Vite config, so options from that hook can override Catalyst defaults.
Which options take effect depends on the Vite major, as described below.

## Dev Server Options

`buildConfig.js` can also export a `devServer` object that tunes the Vite dev server, for example when the app is served under a sub-path behind a reverse proxy. All fields are optional:

```javascript title="buildConfig.js"
export default {
    clientPlugins: [],
    ssrPlugins: [],
    devServer: {
        base: "/my-app", // dev mount path, must match the proxy prefix. Defaults to "/"
        hmr: { clientPort: 443, path: "__vite_hmr" }, // HMR WebSocket settings
        allowedHosts: ["local.example.com"], // extra Host headers the dev server accepts
    },
}
```

## Legacy Filename Compatibility

Catalyst also looks for `webpackConfig.js` when `buildConfig.js` does not exist. This only
preserves the filename during migration. The file must export the Vite plugin object shown above;
legacy webpack configuration callbacks and webpack plugins do not run under Vite.

Prefer `buildConfig.js` for new and upgraded applications.

## Development And Production

`npm run start` starts Vite middleware mode with SSR and Fast Refresh. From `1.0.2`, Fast Refresh
also covers components written as JSX in `.js` files, which used to trigger a full page reload. `npm
run build` creates the client and server production outputs, and `npm run serve` runs the built
renderer.

`devBuild` and `devServe` are legacy Catalyst `0.2.x` commands and are not available in current versions.

## Vite 6 to 8

Run [`catalyst migrate check`](../16-CLI.md#catalyst-migrate-check) from the app root before changing Vite versions. It reads source files without importing plugins or changing files. Plugin API and config matches are heuristic: computed options and plugins in `node_modules` can escape the scan. After upgrading, run `catalyst build` too. On a successful Vite 8 build, Catalyst shows Vite and Rolldown's warnings for the migration-related config options below, including warnings from dependency plugins. It doesn't rewrite your config. Vite 6 build and dev behavior is unchanged.

| Pattern | Vite 6 | Vite 8 | What to change |
| --- | --- | --- | --- |
| `transformWithEsbuild` | Works with Vite's esbuild dependency. | Deprecated; throws if Vite itself can't resolve `esbuild`. A copy nested under Catalyst may not be visible to Vite. | Use `transformWithOxc` (`lang` replaces `loader`). For a dual-version plugin use `import * as vite from "vite"` and branch on `version`. A named import of `transformWithOxc` fails to load on Vite 6. |
| `ModuleInfo#ast` (including `getModuleInfo(id).ast` and `moduleParsed(info)`) | Available in Rollup builds, but not supported in the dev server. | Reading it in a build throws `UNSUPPORTED: ModuleInfo#ast`. | Use `this.parse(code)` in a `transform` hook on either major. |
| `esbuild.drop` | Drops the requested `console.*` calls or `debugger` statements. | Not applied with the default Oxc minifier. `console.*` calls stay; Vite 8 already strips `debugger` by default. | Set `build.rolldownOptions.output.minify.compress.dropConsole` or `dropDebugger` explicitly. |
| `esbuild.legalComments` | `"inline"` keeps legal comments. | Not applied. | For inline comments, use `build.rolldownOptions.output.comments.legal: true`. |
| `output.legalComments` | Not a Rollup output option; use `esbuild.legalComments`. | Deprecated; Vite's `comments.legal` setting takes precedence. | Use `build.rolldownOptions.output.comments.legal`. |
| `esbuild.banner` / `esbuild.footer` | Applied per transformed module. | Deprecated, but the compatibility path still applies them on Vite 8.4.2. | Use `build.rolldownOptions.output.postBanner` / `postFooter` for text added to each chunk after minification, or a `transform` hook for per-module text. |
| `build.rollupOptions.output.manualChunks` | Both forms work. An app's setting replaces Catalyst's vendor chunking. | Function form is ignored in Catalyst's client build because it sets `codeSplitting`. Rolldown doesn't support the object form. | Use `build.rolldownOptions.output.codeSplitting.groups`. Vite appends your groups to Catalyst's vendor groups. |
| `optimizeDeps.esbuildOptions` | Configures esbuild's dependency optimizer. | Deprecated. Vite currently converts `define`, `loader` and `plugins`; not all options are converted. | Use `optimizeDeps.rolldownOptions` (`transform.define`, `moduleTypes` and `plugins`). |
| Stray `>` or `}` in JSX text, including `>>`, `=>` and `->` | esbuild's JSX loader accepts these with a warning; its TSX loader rejects them. | Oxc rejects them. | Use `{">"}` or `&gt;`, and `{"}"}` or `&rbrace;`. |
| Direct `eval(...)` | Bundling and minification can change which variables the string can see. | Results can differ from Vite 6. The scanner reports this as info, not a failure. | Use an explicit lookup or `new Function(args, body)` with values passed as arguments. |

If your plugin has to work on both majors, return only the configuration for the installed Vite. When a plugin returns both `rollupOptions` and `rolldownOptions`, Vite 8 warns and ignores that plugin's `rollupOptions`.

```javascript title="buildConfig.js"
import { version } from "vite"

const isVite8 = Number.parseInt(version, 10) >= 8
const custom = /utils[\\/]markers/

export default {
    clientPlugins: [{
        name: "app-build-options",
        config() {
            if (isVite8) {
                return {
                    build: {
                        rolldownOptions: {
                            output: {
                                minify: { compress: { dropConsole: true, dropDebugger: true } },
                                codeSplitting: { groups: [{ name: "custom", test: custom, priority: 100 }] },
                            },
                        },
                    },
                }
            }
            return {
                esbuild: { drop: ["console", "debugger"] },
                build: {
                    rollupOptions: {
                        output: { manualChunks: (id) => (custom.test(id) ? "custom" : undefined) },
                    },
                },
            }
        },
    }],
}
```

## Web Workers

Create a worker with a URL relative to the file, and Vite builds it and everything it imports:

```javascript
const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
```

From `1.9.0`, workers are written to `build/client/assets` with the other browser files, so `catalyst serve` serves them.

Browsers do not start a worker from another origin. When `PUBLIC_STATIC_ASSET_URL` points to a CDN, put the worker inside the bundle instead:

```javascript
import SearchWorker from "./worker.js?worker&inline";

const worker = new SearchWorker();
```

An inline worker starts from a `blob:` URL, so a Content Security Policy has to allow `blob:` in `worker-src`.

## Output Layout

The default production layout is:

```text
build/
├── client/
│   └── assets/
├── server/
│   └── index.js
├── .vite/
├── catalyst-offline-manifest.json
├── catalyst-sw.js
└── offline.html
```

`offline.html` is present only when the application provides `public/offline.html`.
