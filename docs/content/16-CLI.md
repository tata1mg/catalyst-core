---
title: "Catalyst CLI: Build Android, iOS and Web Apps"
sidebar_label: "CLI Reference"
description: "Catalyst CLI reference: create-catalyst-app, start, build and serve for the web, plus the commands that build and run your universal app on Android and iOS."
slug: cli-reference
id: cli-reference
sidebar_position: 35
---

# CLI Reference

Catalyst workflows are split between the framework CLI and project-level npm scripts. The generated app wraps the web and native commands in scripts.

## Core Commands

These commands apply to Catalyst `0.3.x` and `1.x`:

| Command | Purpose |
|---------|---------|
| `npx create-catalyst-app@latest` | Create a new Catalyst project |
| `catalyst start` | Start the local development environment |
| `catalyst build` | Create a production web build |
| `catalyst serve` | Serve the production build |
| `catalyst serve:inspect` | Serve the production build with the Node inspector attached |
| `catalyst plugins` | Turn native plugins on or off |

Run `catalyst --help` for the full list, or `catalyst --version` to print the installed version. A mistyped command suggests the closest match.

## Terminal Output

From `1.0.2`, every command prints output in the same shape: a short header, one line per step with its timing, and a final result line that names the next command to run. When something fails, the command prints a diagnostic on stderr and exits non-zero. A diagnostic includes the error code and a link to the [error reference](/errors), plus the file, line, code frame and hint when available.

A production build reports distinct causes separately. On Vite 6 (Rollup) and Vite 8 (Rolldown) alike: missing exports (`BUNDLE-001`) and unresolved imports (`BUNDLE-002`). On Vite 8 only: syntax or transform errors (`BUNDLE-003`) and plugin errors such as Sass failures (`BUNDLE-004`). `BUNDLE-000` is the fallback for an unrecognized upstream failure. See [Build errors](#build-errors). If both bundles succeed but the offline manifest fails, the build reports `PROCESS-003` with the original cause.

Two options add detail to any command:

| Option | Effect |
|--------|--------|
| `--verbose` | Show every step and the full tool output, such as the complete Vite or Gradle log on a failed build |
| `--debug` | Everything `--verbose` shows, plus stacks and the environment |

Through npm scripts, pass the option after `--`, for example `npm run build -- --verbose`. You can also set `CATALYST_OUTPUT_MODE=verbose` or `CATALYST_OUTPUT_MODE=debug` in the environment.

`catalyst serve` is the exception to the formatted output. Once the production server is up, everything the app writes reaches stdout and stderr unchanged, so log shippers such as PM2, Docker or Datadog read the app's own lines.

### Build errors

A failed `catalyst build` prints the bundler's own message under an error code, with a link to that code's page:

| Code | Meaning | What the output shows |
|------|---------|-----------------------|
| `BUNDLE-001` | An import names something its module does not export | The file, the line and a code frame pointing at the name |
| `BUNDLE-002` | An import could not be resolved: a wrong path, a missing alias, or a package that is not installed | The file, the line and a code frame pointing at the import |
| `BUNDLE-003` | A source file could not be parsed or transformed. Vite 8 only | The file, and the line and code frame when the bundler names them |
| `BUNDLE-004` | A Vite plugin reported an error, such as a Sass failure. Vite 8 only | The file, and the line and code frame when the bundler names them |
| `BUNDLE-000` | Any other bundler error | The bundler's message as it is |

`BUNDLE-001` and `BUNDLE-002` are new in `1.4.0`. Before it, both cases were reported as `BUNDLE-000`. Every code has a page under [`errors/`](https://github.com/tata1mg/catalyst-core/tree/main/errors) in the repository, and the [MCP](/content/mcp-integration) `debug_issue` tool looks codes up there.

## Choosing Vite

`catalyst build` and `catalyst start` use the Vite and `@vitejs/plugin-react` your app declares. Put both in the app's `devDependencies`. New apps use the Vite 6 pair:

```json title="package.json"
{
  "devDependencies": {
    "vite": "^6.4.5",
    "@vitejs/plugin-react": "^4.4.1"
  }
}
```

To opt in to Vite 8 (Rolldown and Oxc), replace both versions:

```json title="package.json"
{
  "devDependencies": {
    "vite": "^8.4.2",
    "@vitejs/plugin-react": "^6.3.1"
  }
}
```

Run `npm install` and rebuild before serving. To switch back, restore the Vite 6 pair and rebuild. No flag or environment variable is needed.

- The app has to declare `vite`. For a project that does not, npm can install the newest Vite it finds for the peer, which is Vite 8, so `catalyst build` and `catalyst start` stop with the options to add before they change anything. Apps from `create-catalyst-app` declare Vite 6 and its plugin.
- Only those two pairs work: Vite `^6.4.5` with `@vitejs/plugin-react@^4.4.1`, and Vite `^8.4.2` with `@vitejs/plugin-react@^6.3.1`. The plugin has one major per Vite. npm refuses every other pair with an `ERESOLVE` error: Vite 6 with plugin 6.x, Vite 8 with plugin 4.x, plugin 5.x with either, Vite 7, and any version below those ranges. A fresh install of a project that declares Vite 6 without the plugin fails the same way, because npm picks the newest plugin, whose peer is Vite 8. Declare the plugin next to `vite`.
- If a pair npm refuses gets installed anyway (`npm install --force`, say, or `--legacy-peer-deps`), `catalyst build` and `catalyst start` stop before they clean or spawn anything. The message names the version they found and the plugin or Vite to install. `catalyst serve` runs no such check: it serves a build that `catalyst build` already made.
- Plugins in your own Vite config that `import`, `import()`, `require`, `require.resolve` or `createRequire` `vite` get the same copy `catalyst-core` runs on, in ESM or CommonJS, as long as the project has one copy of Vite. Two physical copies of one version still differ to Vite's `instanceof` checks, so keep them deduplicated (`npm ls vite` shows them).
- Install dev dependencies for development and builds (`npm ci --include=dev` in CI). `catalyst serve` serves the built output without loading Vite or the React plugin. npm can still include both packages in a production-only install because they are Catalyst peer dependencies.
- Install `catalyst-core` itself, not a link to it. A symlink (`npm link`, or a `file:` path outside the project) makes Node look for `vite` beside the real folder, not in your app.
- In an npm workspace, declare `vite` in the app or in the folder where `catalyst-core` is installed (the workspace root, by default). An app whose own Vite is a different version from the one `catalyst-core` runs on is refused, so the apps of one workspace share one Vite major.
- Vite 8 caches under `node_modules/.vite8`, apart from Vite 6's `node_modules/.vite`; builds add a `-client` or `-ssr` suffix to either.

## Catalyst Migrate Check

Run `catalyst migrate check` from the app root to scan for [Vite 8 migration risks](./02-Guides%20and%20Tutorials/12-Vite-Customization.md#vite-6-to-8). It works before or after changing Vite versions, and even when Vite isn't installed. The scan reads source and reports locations and fixes without running app code or writing files.

Pass `--json` after `check` to print only the JSON findings array on stdout. Exit status is `0` for no errors or warnings (info is allowed), `1` for any error or warning, or `2` for incorrect usage or a scan failure.

## Typical npm Scripts

Most apps wrap the CLI in package scripts:

```json title="package.json"
{
  "scripts": {
    "start": "catalyst start",
    "build": "catalyst build",
    "serve": "catalyst serve",
    "android": "catalyst buildApp:android",
    "ios": "catalyst buildApp:ios",
    "android:release": "catalyst buildApp:android --release",
    "ios:release": "catalyst buildApp:ios --release"
  }
}
```

Your exact script names can differ, but the flow should remain clear and predictable for the team.

### Legacy Catalyst 0.2.x

`devBuild` and `devServe` are webpack-era commands available to legacy `0.2.x` applications. They
were removed in `0.3.x`; use `start` for Vite development and `build` followed by `serve` for a
production-style run.

## Universal App Commands

| Command | Purpose |
|---------|---------|
| `npm run android` (`catalyst buildApp:android`) | Install what is missing, start the dev server if needed, then build and run the Android debug app. Also saves it as an APK in `build-output/android/debug/` |
| `npm run ios` (`catalyst buildApp:ios`) | The same for iOS, on a simulator or connected iPhone |
| `npm run android:release` (`catalyst buildApp:android --release`) | Build the signed Android App Bundle for Google Play and a signed APK for test phones |
| `npm run ios:release` (`catalyst buildApp:ios --release`) | Build the signed iOS IPA for App Store Connect |
| `catalyst credentials:export <android\|ios>` | Print `credentials/<platform>/` as one value, for the CI secret and as a backup |
| `catalyst setupEmulator:android` | Install the Android toolchain and an emulator, then start it. Changes nothing in the app |
| `catalyst setupEmulator:ios` | Finish Xcode setup and install a simulator runtime and a simulator. Changes nothing in the app |

Apps created before 1.2.0 have `buildApp:android` and `buildApp:ios` scripts instead; they run the same commands. For a release there, run `npm run buildApp:android -- --release` or `npm run buildApp:ios -- --release`.

| Option | Effect |
|--------|--------|
| `--release` | Build the signed store release |
| `--device` | Run the debug build on the connected phone instead of the emulator or simulator |
| `--url <url>` | The release's production URL, over `WEBVIEW_CONFIG.url` |
| `--yes` | Allow installs and downloads without asking: JDK, SDK packages, emulator, simulator runtime, simulator, Xcode first launch |
| `--accept-licenses` | Accept the Android SDK licences and the Xcode licence without asking |

Through npm scripts, pass options after `--`, for example `npm run android -- --device`. The options can go before or after the command.

In a terminal, a release asks once for a missing or placeholder app id and a missing `https://` website, and saves them to `config/config.json`. Nothing is asked or saved when stdin and stdout are not both terminals or when `CI` is set. A missing app id or website then fails with [NATIVE-003](/errors/NATIVE/NATIVE-003) or [NATIVE-001](/errors/NATIVE/NATIVE-001) as before, and any other step that needs an answer fails at once with [NATIVE-005](/errors/NATIVE/NATIVE-005), naming the option that answers it. `--yes` never accepts a licence and never creates a signing key; creating the Android upload key always needs a person at a terminal.

| Environment variable | Use |
|----------------------|-----|
| `CATALYST_ANDROID_CREDENTIALS` | `credentials/android/` from `catalyst credentials:export android`, for CI |
| `CATALYST_IOS_CREDENTIALS` | `credentials/ios/` from `catalyst credentials:export ios`, for CI |
| `CATALYST_BUILD_NUMBER` | Override the build number, which otherwise counts the minutes since 2024-01-01 UTC |
| `ANDROID_SERIAL` | Which Android phone `--device` uses when several are connected |

See [Universal App Deployment](/content/Deployment/universal-app-deployment) for the release flow and CI, and [Running Universal Apps](/content/Guides%20and%20Tutorials/First%20Universal%20App/RunUniversalApp) for development.

## Production Web Flow

1. Run `catalyst build`.
2. Start the server with `catalyst serve` or your process manager.
3. In production deployments, teams commonly run the server through PM2 or a container entrypoint.

Before it starts the server, `catalyst serve` checks the build:

- If the build output folder (`BUILD_OUTPUT_PATH`, `build` by default) does not exist, it exits and asks you to run `catalyst build` first.
- If `PUBLIC_STATIC_ASSET_URL`, `PUBLIC_STATIC_ASSET_PATH` or a `CLIENT_ENV_VARIABLES` value in `config/config.json` changed since the build, it refuses to serve with [PREFLIGHT-022](/errors/PREFLIGHT/PREFLIGHT-022) and lists each changed value. These values are inlined into the bundles at build time, so the old build would use the old values. Run `catalyst build` again, then `catalyst serve`.
- If the port is already taken, it names the process that holds it instead of failing inside server startup.

In `0.3.x`, `catalyst build` emits separate Vite client and SSR outputs and generates the offline
manifest. Service workers and route offline snapshots are not enabled by `catalyst start`.

## Related Docs

- [React App Migration](/content/12-Migration/03-React-App-to-Catalyst.md)
- [Configuration API](/content/11-API%20Reference/02-Configuration.mdx)
- [Catalyst App Deployment](/content/08-Deployment/01-Deployment.md)
- [Universal App Deployment](/content/08-Deployment/02-Universal-App-Deployment.md)
