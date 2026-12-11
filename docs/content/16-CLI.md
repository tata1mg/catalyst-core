---
title: "Catalyst CLI Reference"
sidebar_label: "CLI Reference"
description: "Reference for the Catalyst CLI and generated npm scripts: create-catalyst-app, catalyst start, build and serve, plus Android and iOS commands."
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

From `1.0.2`, every command prints output in the same shape: a short header, one line per step with its timing, and a final result line that names the next command to run. When something fails, the command prints one diagnostic block on stderr and exits non-zero. The block has the error code, the file and line when known, a code frame, a hint, and a link to the error's page in the [error reference](/errors).

Two options add detail to any command:

| Option | Effect |
|--------|--------|
| `--verbose` | Show every step and the full tool output, such as the complete Vite or Gradle log on a failed build |
| `--debug` | Everything `--verbose` shows, plus stacks and the environment |

Through npm scripts, pass the option after `--`, for example `npm run build -- --verbose`. You can also set `CATALYST_OUTPUT_MODE=verbose` or `CATALYST_OUTPUT_MODE=debug` in the environment.

`catalyst serve` is the exception to the formatted output. Once the production server is up, everything the app writes reaches stdout and stderr unchanged, so log shippers such as PM2, Docker or Datadog read the app's own lines.

## Vite 8 (opt-in)

`catalyst build`, `catalyst start` and `catalyst serve` run on Vite 6 by default. To run an app on Vite 8 (Rolldown and Oxc) instead, add `--vite8` to the build and start scripts. There is nothing extra to install: `catalyst-core` installs Vite 8 and its React plugin next to Vite 6, as optional dependencies.

```json title="package.json"
{
  "scripts": {
    "start": "catalyst start --vite8",
    "build": "catalyst build --vite8",
    "serve": "catalyst serve"
  }
}
```

For a single run, pass the flag after `--`, for example `npm run build -- --vite8`. The flag works before or after the command. It is the only switch: a `CATALYST_VITE` in the environment, as an argument or in `config/config.json` is ignored.

- Without the flag nothing changes: Vite 6 builds and serves the app, and the Vite 8 packages are never loaded.
- With the flag and without the two Vite 8 packages, which happens when an install skips optional dependencies, the command stops and says so before it touches the previous build. If the packages are installed but Rolldown's native binary for your platform is not (npm can leave it out when the lockfile came from another platform), the bundler fails to start after the previous build was cleaned, and the cause shows with `--verbose`. Run `npm install` on the machine that builds, without `--omit=optional`.
- To go back to Vite 6, remove the flag and build again.
- A run uses one Vite. Plugins in your own Vite config follow the flag: when they `import`, `import()`, `require`, `require.resolve` or `createRequire` `vite` or `@vitejs/plugin-react`, they get Vite 8 with `--vite8` and Vite 6 without it, never a mix of the two. This covers the Node processes the command starts. It does not cover a preload from your own `NODE_OPTIONS` (`--require`, or `--import` with `start` and `serve`) that loads Vite first, a process or worker your code starts with other Node options, or a lookup that skips Node's module resolution, such as `module.findPackageJSON` or a hard-coded path into `node_modules/vite`.
- The Vite 8 packages add about 30 to 40 MB to `node_modules`, most of it Rolldown's native binary.

`catalyst serve` runs a finished build, so it works without the flag whichever Vite built it.

`buildApp` with `--vite8` starts its dev server on Vite 8. A dev server that is already running is reused as it is. Vite 8 keeps its dependency cache in `node_modules/.vite8`, apart from Vite 6's `node_modules/.vite`.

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
