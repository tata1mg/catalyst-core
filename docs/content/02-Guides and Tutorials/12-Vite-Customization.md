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

Catalyst owns the rest of the Vite configuration, including aliases, React transformation, SSR
externals, output directories, manifests, split-component cache keys, and asset categorization.
The application hook is intentionally limited to plugins and `devServer` tuning so project customization cannot replace
those runtime contracts.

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
