# Error Catalog Example (`examples/error-catalog`)

A standalone Catalyst app with scenarios that reproduce developer mistakes and
assert the resulting error code and docs URL. Codes that aren't safe or practical
to reproduce here are tracked in the ledger.

- **`npm run test:error`**: reports one block per registered code: the mistake,
  what the developer sees, and PASS / FAIL / SKIP.
- **`npm run demo`** — interactive walk of the server-reachable scenarios only
  (the `cli` / `http` tiers); other kinds are contract assertions, see
  `test:error`.
- **`npm test`** — the Vitest contract suite (`test/*.test.ts`).

## Coverage

120 / 120 codes accounted for: **79 with a scenario**, **41 in the LEDGER**
as `not-example-reproducible`. The reasons are recorded in [scenarios/index.js](scenarios/index.js),
and the completeness test compares coverage to the generated error index.

### Tiers

| Tier             | Meaning                                                               |
| ---------------- | --------------------------------------------------------------------- |
| `cli (halts)`    | A Catalyst command prints the coded error and exits 1                  |
| `cli (warns)`    | server boots; coded error logged, startup continues                   |
| `no-call-site`   | validator exists, no live framework call site (PR #450 ledger)        |
| `http`           | server boots; a request surfaces the coded error (body or stderr)     |
| `build`          | `catalyst build` fails with the coded error, exit ≠ 0                 |
| `cca-cli`        | `create-catalyst-app` CLI exits with the coded error                  |
| `client (jsdom)` | a hook / `WebBridge` call raises the coded error under jsdom          |
| `mapping`        | native side emits an error string; JS maps it to the coded error      |
| `build-native`   | `catalyst buildApp:*` fails early (bad config), coded error, exit ≠ 0 |

### Known framework findings (surfaced while building this)

1. **`create-catalyst-app` CCA-003 is dead code** — `validateOptions()` checks
   `cmd.lang` (throws CCA-003) but no `--lang` / `-l` Commander option is ever
   registered, so the check is unreachable. → CCA-003 is LEDGER.
2. **`App.serverSideFunction` is an implicit contract** — the SSR handler calls
   it unconditionally; a hand-rolled app that omits it throws a `TypeError` on
   every request. All `create-catalyst-app` templates define it; this example
   now does too. (No preflight validator guards it.)
3. **SSR error mis-attribution** — a `document.js` render failure logs
   `RUNTIME-WEB-001` (correct) but also mis-logs `RUNTIME-WEB-002` (FETCHER) and
   `RUNTIME-WEB-003` (SSF) on the 404-retry path, though no fetcher or
   `serverSideFunction` failed. → `RUNTIME-WEB-002` is LEDGER (its only
   appearance was this mislabel). Fixed in #535: a render failure is reported
   once, so the `RUNTIME-WEB-004` scenario now throws from `configureStore`.
4. **`terminalProgress.js` import casing** — `buildAndroid/index.js`,
   `buildIos/index.js`, `androidSetup.js` and `setupEmulatorIos.js` imported
   `TerminalProgress.js` but the file is `terminalProgress.js`. macOS
   (case-insensitive FS) masks it; on Linux / Docker / CI `require()` fails with
   `MODULE_NOT_FOUND` and `catalyst buildApp:android` / `buildApp:ios` /
   `setupEmulator` crash on load. Fixed in `fix(native): correct
terminalProgress.js import casing` — the ANDROID-000 / IOS-000 scenarios here
   are what surfaced it (first CI exercise of `buildApp:*` on Linux).

## Error code ledger

| Code                 | Dev mistake                                                                  | Tier           | What the dev sees                                                       | Coverage                             |
| -------------------- | ---------------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------- | ------------------------------------ |
| `AI-000`             | valid request, provider returns a non-2xx upstream -> 500, code AI-000       | http           | AI provider request failed                                              | scenario                             |
| `AI-001`             | GET /ai/providers with AI_CONFIG.enabled false -> 403                        | http           | AI is disabled                                                          | scenario                             |
| `AI-002`             | POST /ai/openai/generate, provider has no apiKey -> 404                      | http           | AI provider not configured                                              | scenario                             |
| `AI-003`             | POST /ai/openai/generate body {messages:[]} -> 400                           | http           | Invalid AI request body                                                 | scenario                             |
| `AI-004`             | useNativeAI mounted in a plain web app — no window.NativeBridge              | client (jsdom) | Native AI bridge unavailable                                            | scenario                             |
| `AI-005`             | —                                                                            | —              | Native AI stream not ready                                              | **LEDGER: not-example-reproducible** |
| `AI-006`             | —                                                                            | —              | Native AI request failed                                                | **LEDGER: not-example-reproducible** |
| `AI-007`             | —                                                                            | —              | Native AI reported an error                                             | **LEDGER: not-example-reproducible** |
| `AI-008`             | —                                                                            | —              | Web AI worker unavailable                                               | **LEDGER: not-example-reproducible** |
| `AI-009`             | —                                                                            | —              | Web AI worker crashed                                                   | **LEDGER: not-example-reproducible** |
| `AI-010`             | —                                                                            | —              | catalyst-ai is not installed                                            | **LEDGER: not-example-reproducible** |
| `ANDROID-000`        | Android build failed in upstream toolchain step                              | build-native   | Android build failed in an upstream toolchain step                      | scenario                             |
| `ANDROID-001`        | —                                                                            | —              | Timed out waiting for the Android emulator to boot                      | **LEDGER: not-example-reproducible** |
| `ANDROID-005`        | —                                                                            | —              | No upload key for the release build                                     | **LEDGER: not-example-reproducible** |
| `ANDROID-006`        | —                                                                            | —              | Upload key settings are incomplete or wrong                             | **LEDGER: not-example-reproducible** |
| `ANDROID-007`        | -                                                                            | -              | No JDK 17 to 23 found                                                   | **LEDGER: not-example-reproducible** |
| `ANDROID-008`        | -                                                                            | -              | Android SDK setup was declined                                          | **LEDGER: not-example-reproducible** |
| `ANDROID-009`        | —                                                                            | —              | Could not install the Android command-line tools                        | **LEDGER: not-example-reproducible** |
| `ANDROID-010`        | —                                                                            | —              | App icon is not usable                                                  | **LEDGER: not-example-reproducible** |
| `ANDROID-011`        | -                                                                            | -              | No Android phone connected                                              | **LEDGER: not-example-reproducible** |
| `BUNDLE-000`         | buildConfig.js imports an uninstalled package (Node config-load error)       | build          | The upstream error, without a more specific Catalyst code               | scenario                             |
| `BUNDLE-001`         | A source file imports a name its module does not export                      | build          | Missing export, import location and hint                                | scenario                             |
| `BUNDLE-002`         | A source file imports an uninstalled npm package                             | build          | Unresolved import, import location and install hint                     | scenario                             |
| `BUNDLE-003`         | Malformed JSX in Home.jsx                                                    | build          | Syntax error, source location and hint                                  | scenario                             |
| `BUNDLE-004`         | Sass file uses an undefined variable                                         | build          | Plugin error, Sass location and hint                                    | scenario                             |
| `CCA-000`            | —                                                                            | —              | An upstream command failed                                              | **LEDGER: not-example-reproducible** |
| `CCA-001`            | Invalid project name provided to create-catalyst-app                         | cca-cli        | Invalid project name                                                    | scenario                             |
| `CCA-002`            | Target directory already exists when running create-catalyst-app             | cca-cli        | Target directory already exists                                         | scenario                             |
| `CCA-003`            | —                                                                            | —              | Invalid language option                                                 | **LEDGER: not-example-reproducible** |
| `CCA-004`            | Invalid --state-management option passed to create-catalyst-app              | cca-cli        | Invalid state management option                                         | scenario                             |
| `CCA-005`            | Invalid value passed to --yes flag in create-catalyst-app                    | cca-cli        | Invalid --yes option                                                    | scenario                             |
| `CCA-006`            | —                                                                            | —              | Failed to pack create-catalyst-app                                      | **LEDGER: not-example-reproducible** |
| `CCA-007`            | —                                                                            | —              | Failed to extract template files                                        | **LEDGER: not-example-reproducible** |
| `CCA-008`            | —                                                                            | —              | MCP server setup failed                                                 | **LEDGER: not-example-reproducible** |
| `CCA-009`            | .gitignore file already exists warning in create-catalyst-app                | cca-cli        | .gitignore already exists                                               | scenario                             |
| `IOS-000`            | iOS build failed in upstream toolchain step                                  | build-native   | iOS build failed in an upstream toolchain step                          | scenario                             |
| `IOS-001`            | —                                                                            | —              | Could not find an installed iOS Simulator app                           | **LEDGER: not-example-reproducible** |
| `IOS-002`            | —                                                                            | —              | Full Xcode is not installed or selected                                 | **LEDGER: not-example-reproducible** |
| `IOS-003`            | —                                                                            | —              | Xcode setup is not finished                                             | **LEDGER: not-example-reproducible** |
| `IOS-004`            | —                                                                            | —              | No iOS simulator runtime installed                                      | **LEDGER: not-example-reproducible** |
| `IOS-005`            | —                                                                            | —              | App icon is not usable                                                  | **LEDGER: not-example-reproducible** |
| `IOS-006`            | —                                                                            | —              | App icon has transparency                                               | **LEDGER: not-example-reproducible** |
| `IOS-007`            | iOS build on a machine that is not a Mac                                     | build-native   | iOS builds need macOS and Xcode                                         | scenario (Linux, Windows)            |
| `IOS-010`            | Signed release build with no development team                                | build-native   | iOS code signing is not set up                                          | scenario                             |
| `IOS-011`            | App Store Connect API key in credentials/ios/ with no issuer ID              | build-native   | App Store Connect API key settings are incomplete or wrong              | scenario                             |
| `IOS-012`            | —                                                                            | —              | Manual signing inputs are incomplete or wrong                           | **LEDGER: not-example-reproducible** |
| `IOS-013`            | Unknown ios.exportMethod                                                     | build-native   | Unknown iOS export method                                               | scenario                             |
| `IOS-014`            | -                                                                            | -              | No connected iPhone found                                               | **LEDGER: not-example-reproducible** |
| `IOS-015`            | -                                                                            | -              | No address the iPhone can reach this Mac on                             | **LEDGER: not-example-reproducible** |
| `IOS-016`            | Unknown ios.deviceFamily                                                     | build-native   | Unknown iOS device family                                               | scenario                             |
| `IOS-017`            | -                                                                            | -              | App icons do not cover iPad                                             | **LEDGER: not-example-reproducible** |
| `NATIVE-001`         | Release build whose url is a LAN address                                     | build-native   | Release build points at a local or private host                         | scenario                             |
| `NATIVE-002`         | -                                                                            | -              | Invalid build number                                                    | **LEDGER: not-example-reproducible** |
| `NATIVE-003`         | Release build with the template's app id                                     | build-native   | Release build uses a placeholder app id                                 | scenario                             |
| `NATIVE-004`         | Production url with a path                                                   | build-native   | Invalid production URL                                                  | scenario                             |
| `NATIVE-005`         | -                                                                            | -              | A step needs your answer and there is no terminal to ask on             | **LEDGER: not-example-reproducible** |
| `NATIVE-006`         | -                                                                            | -              | The dev server did not answer                                           | **LEDGER: not-example-reproducible** |
| `NATIVE-007`         | -                                                                            | -              | The credentials secret could not be unpacked                            | **LEDGER: not-example-reproducible** |
| `NATIVE-008`         | -                                                                            | -              | No credentials to export                                                | **LEDGER: not-example-reproducible** |
| `NATIVE-009`         | -                                                                            | -              | Credentials are too large for one secret                                | **LEDGER: not-example-reproducible** |
| `NATIVE-010`         | App id with a Java keyword in it                                             | build-native   | Invalid app id                                                          | scenario                             |
| `NATIVE-011`         | -                                                                            | -              | A release with this version and build number already exists             | **LEDGER: not-example-reproducible** |
| `PREFLIGHT-001`      | config/config.json deleted                                                   | cli (halts)    | config not found in config folder                                       | scenario                             |
| `PREFLIGHT-002`      | config/config.json is a JSON string                                          | cli (halts)    | config export is not an object                                          | scenario                             |
| `PREFLIGHT-003`      | Removed a required key from config/config.json                               | cli (halts)    | required key missing inside config.json                                 | scenario                             |
| `PREFLIGHT-004`      | package.json deleted / wrong dir                                             | cli (halts)    | package.json not found in the project                                   | scenario                             |
| `PREFLIGHT-005`      | package.json malformed                                                       | cli (halts)    | package.json should be defined in project root directory                | scenario                             |
| `PREFLIGHT-006`      | _moduleAliases removed from package.json                                     | cli (halts)    | moduleAliases not found in package.json                                 | scenario                             |
| `PREFLIGHT-007`      | _moduleAliases is a string in package.json                                   | cli (halts)    | moduleAliases named object should be exported from package.json         | scenario                             |
| `PREFLIGHT-008`      | a _moduleAliases key contains 'catalyst'                                     | cli (halts)    | catalyst keyword is restricted for defining aliases                     | scenario                             |
| `PREFLIGHT-009`      | _moduleAliases missing @containers                                           | cli (halts)    | required module alias not defined inside package.json                   | scenario                             |
| `PREFLIGHT-010`      | preServerInit missing from server/index.js                                   | no-call-site   | preServerInit named function should be defined in server/index.js       | scenario                             |
| `PREFLIGHT-011`      | server/index.js exports preServerInit: 123                                   | cli (warns)    | preServerInit should be a function present in server/index.js           | scenario                             |
| `PREFLIGHT-012`      | addMiddlewares missing from server/server.js                                 | no-call-site   | addMiddlewares named function not found in server/server.js             | scenario                             |
| `PREFLIGHT-013`      | middleware export not a function                                             | cli (warns)    | addMiddlewares should be a function present in server/server.js         | scenario                             |
| `PREFLIGHT-014`      | reducer missing from src/js/containers/App/reducer                           | no-call-site   | reducer not found in src/js/containers/App/reducer                      | scenario                             |
| `PREFLIGHT-015`      | reducer export not a function                                                | no-call-site   | reducer should be present in src/js/containers/App/reducer              | scenario                             |
| `PREFLIGHT-016`      | configureStore missing from src/js/store/index.js                            | no-call-site   | configureStore not found in file src/js/store/index.js                  | scenario                             |
| `PREFLIGHT-017`      | store default export not a function                                          | cli (warns)    | configureStore should be a function exported from src/js/store/index.js | scenario                             |
| `PREFLIGHT-018`      | getRoutes missing from src/js/routes/utils.js                                | no-call-site   | getRoutes not found in file src/js/routes/utils.js                      | scenario                             |
| `PREFLIGHT-019`      | getRoutes not a function                                                     | cli (warns)    | getRoutes should be a function exported from src/js/routers/index.js    | scenario                             |
| `PREFLIGHT-020`      | document missing from server/document.js                                     | no-call-site   | document not found in file server/document.js                           | scenario                             |
| `PREFLIGHT-021`      | server/document.js default export not a function                             | cli (warns)    | document should be a react component exported from server/document.js   | scenario                             |
| `PREFLIGHT-022`      | config/config.json changed after the build                                   | cli (halts)    | The build is stale: config/config.json changed since it was built       | scenario                             |
| `PREFLIGHT-023`      | useTool used, WebMcpProvider never mounted                                   | cli (warns)    | useTool is used, but WebMcpProvider is not mounted                      | scenario                             |
| `PREFLIGHT-024`      | WebMcpProvider mounted, WebMCP shim never installed                          | cli (warns)    | WebMCP tools are set up, but the WebMCP shim is not installed           | scenario                             |
| `PREFLIGHT-031`      | Vite is installed but not declared in package.json                           | cli (halts)    | The app does not declare Vite in package.json                           | scenario                             |
| `PREFLIGHT-032`      | —                                                                            | —              | Vite is not installed                                                   | **LEDGER: not-example-reproducible** |
| `PREFLIGHT-033`      | —                                                                            | —              | The installed Vite version is unsupported                               | **LEDGER: not-example-reproducible** |
| `PREFLIGHT-034`      | —                                                                            | —              | @vitejs/plugin-react is not installed                                   | **LEDGER: not-example-reproducible** |
| `PREFLIGHT-035`      | —                                                                            | —              | The React plugin version does not go with Vite                          | **LEDGER: not-example-reproducible** |
| `PREFLIGHT-036`      | —                                                                            | —              | The app and catalyst-core resolve different Vite versions               | **LEDGER: not-example-reproducible** |
| `PROCESS-001`        | preServerInit hook throws during server startup                              | cli (warns)    | preServerInit threw an error during server startup                      | scenario                             |
| `PROCESS-002`        | User-defined hook onRouteMatch throws when invoked                           | cli (warns)    | A user-defined hook threw an error                                      | scenario                             |
| `PROCESS-003`        | getRoutes throws after the bundles build                                     | build          | Offline manifest failure with the original cause, location and hint     | scenario                             |
| `RUNTIME-NATIVE-001` | Native string 'permission denied' maps to RUNTIME-NATIVE-001                 | mapping        | Permission denied                                                       | scenario                             |
| `RUNTIME-NATIVE-002` | Native code RUNTIME-NATIVE-002 (Permission required) error mapping           | mapping        | Permission required                                                     | scenario                             |
| `RUNTIME-NATIVE-003` | Native string 'network unavailable' maps to RUNTIME-NATIVE-003               | mapping        | No internet connection                                                  | scenario                             |
| `RUNTIME-NATIVE-004` | Native code RUNTIME-NATIVE-004 (Download failed) error mapping               | mapping        | Download failed                                                         | scenario                             |
| `RUNTIME-NATIVE-005` | Native string 'file not found' maps to RUNTIME-NATIVE-005                    | mapping        | File not found                                                          | scenario                             |
| `RUNTIME-NATIVE-006` | Native code RUNTIME-NATIVE-006 (File too large) error mapping                | mapping        | File too large                                                          | scenario                             |
| `RUNTIME-NATIVE-007` | Native string 'storage full' maps to RUNTIME-NATIVE-007                      | mapping        | Storage full                                                            | scenario                             |
| `RUNTIME-NATIVE-008` | Native code RUNTIME-NATIVE-008 (File corrupted) error mapping                | mapping        | File corrupted                                                          | scenario                             |
| `RUNTIME-NATIVE-009` | Native string 'operation cancelled' maps to RUNTIME-NATIVE-009               | mapping        | Operation cancelled                                                     | scenario                             |
| `RUNTIME-NATIVE-010` | Native code RUNTIME-NATIVE-010 (No file selected) error mapping              | mapping        | No file selected                                                        | scenario                             |
| `RUNTIME-NATIVE-011` | Native code RUNTIME-NATIVE-011 (Invalid file type) error mapping             | mapping        | Invalid file type                                                       | scenario                             |
| `RUNTIME-NATIVE-012` | Native code RUNTIME-NATIVE-012 (Invalid parameters) error mapping            | mapping        | Invalid parameters                                                      | scenario                             |
| `RUNTIME-NATIVE-013` | Native bridge feature unavailable when hook invoked                          | client (jsdom) | Native feature unavailable                                              | scenario                             |
| `RUNTIME-NATIVE-014` | Native feature not supported on current platform                             | client (jsdom) | Feature not supported                                                   | scenario                             |
| `RUNTIME-NATIVE-015` | Native unrecognized error string maps to RUNTIME-NATIVE-015 (Internal error) | mapping        | An unexpected error occurred                                            | scenario                             |
| `RUNTIME-NATIVE-016` | Native string 'camera unavailable' maps to RUNTIME-NATIVE-016                | mapping        | Camera unavailable                                                      | scenario                             |
| `RUNTIME-NATIVE-017` | Native string 'camera in use' maps to RUNTIME-NATIVE-017                     | mapping        | Camera in use                                                           | scenario                             |
| `RUNTIME-NATIVE-018` | WebBridge.callback() invoked with unregistered interface name                | client (jsdom) | Invalid callback interface                                              | scenario                             |
| `RUNTIME-NATIVE-019` | WebBridge callback received before handler registered                        | client (jsdom) | No handler registered for this bridge interface                         | scenario                             |
| `RUNTIME-NATIVE-020` | Registered WebBridge callback handler throws during execution                | client (jsdom) | A registered bridge callback handler threw                              | scenario                             |
| `RUNTIME-NATIVE-021` | WebBridge.register() called with invalid parameters                          | client (jsdom) | Invalid bridge callback registration                                    | scenario                             |
| `RUNTIME-NATIVE-022` | WebBridge.init() called outside a browser environment                        | client (jsdom) | WebBridge could not be initialized                                      | scenario                             |
| `RUNTIME-WEB-001`    | SSR render fails (document.js throws) — onError fires RUNTIME-WEB-001        | http           | Rendering failed on the server                                          | scenario                             |
| `RUNTIME-WEB-002`    | —                                                                            | —              | serverFetcher failed                                                    | **LEDGER: not-example-reproducible** |
| `RUNTIME-WEB-003`    | App.serverSideFunction throws                                                | http           | App.serverSideFunction failed                                           | scenario                             |
| `RUNTIME-WEB-004`    | configureStore throws while handling a document request                      | http           | Failed to handle document request                                       | scenario                             |

## Running

Run these commands from `examples/error-catalog`. The default pair is Vite
`^6.4.6` with `@vitejs/plugin-react@^4.4.1`. To use Vite 8, run
`npm run toolchain:vite8` to select `vite@^8.4.2` and `@vitejs/plugin-react@^6.3.1`
before installing or syncing. Use `npm run toolchain:vite6` to switch back.
Both runners print the versions they test. CI runs both pairs.

On Vite 6, `BUNDLE-001` and `BUNDLE-002` assert their own codes (since 1.4.0).
`BUNDLE-003` and `BUNDLE-004` assert the legacy `BUNDLE-000` wrapper, and
`PROCESS-003` asserts the uncoded offline manifest error. Vite 6 keeps that
output by design. On Vite 8, all five assert their specific coded diagnostics.

```bash
# After choosing a pair: install, then sync the local framework packages.
npm install
npm run sync-core
npm run sync-packages

# All codes, human-readable (re-syncs local packages before running)
npm run test:error

# One code, reusing the already-synced install
npm run test:error -- --no-sync --only PREFLIGHT-031

# One category
npm run test:error -- --filter CCA

# Interactive walk of the server-reachable scenarios
npm run demo

# Vitest contract suite
npm test
```
