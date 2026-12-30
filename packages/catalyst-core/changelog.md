# Changelog

## [Unreleased]

### Added

- Mac apps: `catalyst buildApp:mac` builds a Mac app around your site and opens it, and `--release` builds one that loads your website. It needs Xcode or its Command Line Tools, but no Apple account. The window, the title bar and a Settings menu item are set in `WEBVIEW_CONFIG.mac`. The page sees the platform `mac`, and a hook the Mac app has no native code for uses its browser version. iOS and Android builds do not change. See [Mac app](https://github.com/tata1mg/catalyst-core/blob/main/docs/content/02-Guides%20and%20Tutorials/02-First%20Universal%20App/02-Running-Universal-Apps.md#mac-app).
- Mac apps run native plugins. A plugin's `manifest.json` lists `mac` and has a `mac` block with the keys of the `ios` one; `"sources": "ios"` shares the Swift files. The device info plugin does. A build names a plugin that is turned on and has no Mac version.
- In a Mac app `useIntent().openFile`, `useHapticFeedback` and `useDataProtection` are native.
- In a Mac app `useCamera` and `useGoogleSignIn` are native, the splash screen of the iOS app shows, local notifications have their buttons, picture and sound and open `/notification` when clicked, and `navigator.geolocation` works from macOS 27.
- Push in the Mac app: `registerForPush` and topics of `useNotification`, through Firebase or, with `mac.push: "apns"`, through Apple without a Firebase project. It needs `mac.provisioningProfile`; without one the hook's error says so.
- `WEBVIEW_CONFIG.mac.urlSchemes`: links such as `acme-shop://orders/12` open a page of the Mac app. An open page can handle them with the `catalyst:open-url` event.
- `useFilePicker` in a browser, and in a Mac app, keeps to `minFiles`, `maxFiles`, `minFileSize` and `maxFileSize`, and `getFileObject` and `getAllFileObjects` return the picked files.
- Catalyst MCP: `query_knowledge` answers upgrade questions for every release from 1.3.4 to 1.8.0. It also has new entries for `usePipeline`, `useLiveTranscribe`, AI size limits, moving to Vite 8, Windows, `AGENTS.md`, and native features on a second address.

### Fixed

- `useHapticFeedback` reported each successful haptic of the iOS app as a failure.
- In the iOS app, `setScreenSecure` with a text other than `true`, `false`, `1` or `0` turned the protection off. It now answers with an error.
- `useCamera` stored an empty photo when the person closed the iOS camera without one. It now reports a cancelled operation.
- A hook error keeps the reason the iOS app gave, instead of "An unexpected error occurred".
- In the iOS app, a clicked notification lost the part of its data after an `&`, and closing a notification with buttons opened `/notification`.
- In the iOS app, a notification with `autoCancel: false` and without `data` left Notification Center when clicked.
- In the iOS app, a clicked push opens `/notification` with its `data`.
- An iOS build with `googleSignIn.enabled` and without `iosClientId` did not compile.

## [1.8.0] - 2026-12-28

### Added

- AI hooks in `catalyst-core/hooks`, powered by the optional `catalyst-ai` package: `useVision` (an image into typed data), `useTranscribe` and `useLiveTranscribe` (speech into text), `useAgent` (a model that calls your functions, within limits you set), `usePipeline` (chained steps), `useImageGen` and `useSpeech`. Everything that is not AI works without the package. See the Catalyst AI section of the docs.
- `useAI` takes images and audio next to text. `provider: "auto"` picks an on-device or a cloud model for each call, following the policy in `AI_CONFIG.routing`.
- Voice input: `useMicrophone` records in the browser and in the apps, and `useSpeechRecognition` uses the phone's own speech recogniser on Android and iOS.
- On-device model downloads resume after a lost connection, a reload or an app restart, instead of starting again.
- `AI_CONFIG.maxRequestMB` sets the largest request the AI route accepts (default 20 MB), and `AI_CONFIG.maxOutputTokens` caps the length of an answer (default 64,000 tokens).

### Behaviour changes

- **Check this if your native app opens pages from more than one address.** In the Android and iOS apps, the camera, the microphone, speech recognition and the plugin bridge now answer only pages from the app's own address. To allow another one, add it to `WEBVIEW_CONFIG.accessControl.allowedUrls` as `https://<host>/*`. Looser patterns such as `*domain*` or `*.domain` still allow navigation but not these features.
- The `catalyst-ai` route answers 400 for a message whose `role` is not `system`, `developer`, `user` or `assistant`, and for a `genConfig.maxTokens` that is not a whole number within the limit. This covers `useAI` with a cloud provider and direct calls to the route.
- The AI route reads request bodies up to 20 MB by default when `catalyst-ai` is installed or `AI_CONFIG` is set. Every other route keeps its limit.

### Changed

- Repository CI and the release workflow now use Node.js 24 through `.nvmrc`. The published package minimum is Node.js 22.12.

### Fixed

- `useDeviceInfo` in two components at once, or under React StrictMode, no longer ends with "Legacy device info request timed out" in an app whose shell does not answer the device info plugin. Both now share one request.
- Running `catalyst start` after `catalyst serve` on the same port no longer leaves the browser with "This site can't be reached". The offline worker saved an HTML answer as its page list and then failed on every page load; it now ignores an answer that is not JSON and keeps the last good list.

## [1.7.0] - 2026-12-28

### Added

- Catalyst MCP: `plan_browser_debug` returns a Catalyst-specific playbook for a problem in the running app (directions, route component, static findings, verify checks). The agent collects the evidence with Chrome DevTools MCP, or the developer does it by hand.
- Catalyst MCP: `performance_check` plans a benchmark, or analyses measured numbers or a Lighthouse / PageSpeed Insights / WebPageTest JSON (a `.json` file inside the project) and returns ranked findings with a Catalyst fix. `compare_with` gives a before/after delta.
- Catalyst MCP: `performance_check` asks which site a report is for. A host that is not local, not in `config.json` and not confirmed returns `needs_confirmation` instead of findings; answer with `confirm_site` or `foreign_report: true`. The response says whether the confirmation was saved.
- Catalyst MCP docs and playbooks: how to choose a separate Chrome instance or attach to your own (remote debugging), and how to allow Chrome DevTools MCP's `evaluate_script` tool.
- WebMCP: dev builds register `get_runtime_snapshot`, which returns route-data keys, fetch errors, data shapes and Web Vitals. It is not registered in production builds.
- WebMCP docs: where to mount `WebMcpProvider` (once, above keyed wrappers), how to check it works, and the `Duplicate tool name` troubleshooting.
- `generateRouteKey` is exported from the router module.

### Behaviour changes

- Catalyst MCP intent classification: runtime queries ("widget not populating", "homepage loading slow") are no longer rejected as out of scope, and the two new tools skip the out-of-scope check.

### Fixed

- WebMCP releases registrations through their abort signals so provider remounts avoid `Duplicate tool name` errors in native WebMCP browsers. Async registration rejections are caught and logged.

## [1.6.1] - 2026-12-23

### Fixed

- `WebBridge.init()` works on Vite 8 in apps with `"type": "module"`. The default import of `catalyst-core/WebBridge` gave the whole module instead of the class, so the call threw `init is not a function` in the browser. TypeScript apps on `node16` or `nodenext` resolution can now call it too. Code that uses `WebBridge.default.init()` as a workaround must switch to `WebBridge.init()`.

## [1.6.0] - 2026-12-22

### Added

- Vite 8. `catalyst build` and `start` run on Vite 8, with Rolldown and Oxc, when the app installs it: declare `vite@^8.4.2` and `@vitejs/plugin-react@^6.3.1` in your app's `devDependencies` in place of `vite@^6.4.6` and `@vitejs/plugin-react@^4.4.1`, run `npm install` and rebuild before `catalyst serve`. There is no flag or environment variable, and going back is the same edit and a rebuild. Vite 8 caches under `node_modules/.vite8`, apart from Vite 6's `node_modules/.vite`. See the CLI reference.
- Vite 8 migration safety. Run `catalyst migrate check` for a read-only scan before upgrading. Successful Vite 8 builds show ignored or deprecated config warnings from Vite and Rolldown with migration hints where available. Vite 6 build and dev behavior is unchanged.
- Stable chunk names (`STABLE_CHUNK_NAMES_ENABLE`) work on Vite 6 only for now. On Vite 8 the build leaves every shared chunk as Vite emits it and warns, which is the same output as without the setting. `STABLE_CHUNK_NAMES_STRICT` fails that build. An app with no shared chunk builds as usual on both.

### Changed

- **Breaking:** `vite` and `@vitejs/plugin-react` are peer dependencies of `catalyst-core` instead of dependencies, so an app runs on the pair it declares: `vite@^6.4.6` with `@vitejs/plugin-react@^4.4.1`, or `vite@^8.4.2` with `@vitejs/plugin-react@^6.3.1`. Declare both in the app's `devDependencies`: the Vite 6 pair keeps what your app runs on today. A fresh install of an app that declares Vite 6 without the plugin fails with `ERESOLVE`, because npm picks the newest plugin, which needs Vite 8. `catalyst build` and `catalyst start` stop and print the options to add when the app does not declare `vite`, because npm can install the newest peer it finds, which is Vite 8, for an app that does not choose. Apps from `create-catalyst-app` declare the Vite 6 pair. Only those two pairs work: npm refuses any other with `ERESOLVE`, and if one is installed anyway (`--force`, `--legacy-peer-deps`), `catalyst build` and `catalyst start` stop before they clean or spawn anything, naming the version they found and the one to install. `--legacy-peer-deps` also skips every peer dependency, so declare `vite`, `@vitejs/plugin-react` and `react-router` in your `package.json` yourself.
- `catalyst serve` no longer loads Vite. It runs the built app without Vite or `@vitejs/plugin-react` installed.
- `catalyst-core` depends on `esbuild`, which its module loader uses. Vite 6 brought one with it; Vite 8 does not.

### Fixed

- On Vite 8, a vendor chunk that the entry reaches only through the `app` chunk, such as `vendor-network` (axios), gets its `modulepreload` and script tags again, as on Vite 6. Vite 8 does not copy an entry's indirect imports into the entry the way Vite 6 does, so the build left that chunk out and the browser found it late. The built JS and the Vite 6 output are unchanged.
- The module loader no longer treats an ESM app file as CommonJS when it defines its own `__commonJS` helper, as esbuild-bundled code can. Before, such a file could fail to load with `Identifier '.default' has already been declared`.

## [1.5.0] - 2026-12-21

### Windows support

Catalyst now runs natively on Windows, in PowerShell, Command Prompt and Git Bash, without WSL. `create-catalyst-app`, `catalyst start`, `build`, `serve`, `plugins`, `setupEmulator:android` and `buildApp:android`, including signed release bundles, all work there.

iOS still needs macOS and Xcode. On Windows and Linux, `catalyst buildApp` and `catalyst setupEmulator` skip iOS and run Android, and the `:ios` commands exit with the new error [IOS-007](https://github.com/tata1mg/catalyst-core/blob/main/errors/IOS/IOS-007.md).

### Fixes

- `buildApp:android` no longer depends on `rsync`, `find`, `mv` or `sh`, and an SDK or app path with spaces no longer breaks it, on any platform.
- `new-route` exits non-zero when it fails. It used to exit 0 with nothing created.
- `create-catalyst-app` removes its `temp-*` folder when it fails.
- `vite` is now `^6.4.6`, which fixes CVE-2026-140097.
- Unpacking `CATALYST_ANDROID_CREDENTIALS` also refuses archive entries with a backslash path or a drive letter.

## [1.4.1] - 2026-12-16

This release makes Catalyst easier for AI coding agents to build on. There are no breaking changes to the public API. Three behaviour changes are listed under Changed.

### Added

- Native hooks need no setup call. A hook from `catalyst-core/hooks` starts the web half of the native bridge when it loads, so an app no longer has to call `WebBridge.init()` in `client/index.js`. `WebBridge.init()` still works and still returns `{ bridge, platform, getDeviceInfo }`. Before, a hook used without it did nothing inside the Android or iOS app, and four hooks threw while rendering.
- `setMetaData` receives the page's own data. It is now called as `setMetaData(routeData, { data, error, isFetching, isFetched, params, location })`, where the second argument is the entry of the route the function belongs to. The first argument, the route-data map, is unchanged.
- Agent instructions in new apps. `create-catalyst-app` writes a short `AGENTS.md`, and a `CLAUDE.md` that points to it, telling an AI coding agent to ask the Catalyst MCP server before it builds something and to run the build and the linter before it stops. `npx create-catalyst-app catalyst-mcp` writes the same files into an existing app: an `AGENTS.md` that is already there is kept with the Catalyst section added at the end, and an existing `CLAUDE.md` is never changed.
- WebMCP setup warnings. `catalyst build` and `catalyst start` print `PREFLIGHT-023` when a page uses `useTool` and no file imports `WebMcpProvider`, and `PREFLIGHT-024` when the provider is used and no file imports `installShim`. Both are warnings and do not stop the command.
- Lint rules in new apps. A plain `<a href>` to a path inside the app and an assignment to `document.title` are reported as errors, with the Catalyst way named in the message. `react/prop-types` is off.

### Changed

- A change to only the query string runs `clientFetcher`. A client-side navigation from `/list?page=1` to `/list?page=2` now loads data for the new URL, cached per path and query string. Before, the page was left with no data. An app that keeps UI state in the query string, such as `?tab=reviews`, now runs the page's `clientFetcher` and the `clientFetcher` of its layout routes on each change, and `isFetching` is true meanwhile.
- `disableCaching` takes effect after a server render. On a route or in the `RouterDataProvider` config, it now makes `clientFetcher` run on every visit after the first. Before, it was ignored whenever the page had data from the server, so an app that set it will see more requests.
- MCP server. `query_knowledge` matches a plain question: it searches the question's words where it used to search the whole question as one phrase. Answers for legacy 0.2.x are returned only for upgrade questions, and an answer about a feature carries the setup it needs. The server uses Node's built-in SQLite and needs Node 22.16 or later for it; on Node 22.12 to 22.15 the setup still installs a native module. Setup no longer replaces the bundled knowledge base with the copy on `main`.
- `create-catalyst-app`: an explicit `-s` is no longer overridden by `-y`, a `-s` with no value reports `CCA-004`, and the value is matched without regard to case.

### Fixes

- `refetch()` from `useCurrentRouteData()` runs `clientFetcher` when the current URL has no stored data yet. Before, it did nothing.
- Route data for URLs with encoded or repeated query params. The server and the browser now store it under the same key, so such a page uses the server's data and does not fetch again after hydration.
- A `serverFetcher` that throws now sets the response status on a URL with two or more query params or an encoded path segment. Before, the response was 200.
- `clientRouter()` passes everything it is given to `preparedRoutes`, so the store reaches `clientFetcher` in the Redux and Redux Toolkit templates. Before, `{ store }` was `undefined` in the browser.
- `npx create-catalyst-app new-route` registers the new page with `split()`, so its fetchers run, and the Redux and Redux Toolkit files it writes no longer fail on load.

## [1.4.0] - 2026-12-15

### Added

- Partial prerendering (`Component.renderMode = "ppr"`, behind `PPR_ENABLE`) and a static full-page cache (`renderMode = "static"`, bounded by `STATIC_PAGE_CACHE_MAX` / `STATIC_PAGE_CACHE_MAX_BYTES`, optional expiry with `STATIC_PAGE_CACHE_TTL_MS`). See Rendering Modes.
- PPR learned LCP image preloads are opt-in per route (`Component.pprLearnPreloads = true`), for routes whose priority image is the same for every visitor. `usePPRRouteData` results are keyed by path and query.
- Early Hints. With `CLOUDFLARE_EARLY_HINTS_ENABLE: true` in `config/config.json`, server-rendered responses carry a `Link` header with the route's scripts and app-supplied preconnect/preload entries (`EARLY_HINTS_LINKS`, the `getEarlyHintLinks` hook in `server/index.js`), so a CDN with Early Hints can replay it as a `103`. The header is added to every 2xx page, whatever path writes it, and not to redirects or error pages. With `SCRIPT_INTEGRITY_ENABLE`, script entries carry the scripts' `integrity` hashes. See Configuration.
- `PRELOAD_STATIC_IMPORTS_ENABLE` (opt-in, default off): render a route's static imports as `<link rel="modulepreload">` in the head, so the browser fetches them alongside the route chunk instead of after it. Only the route chunk gets a `<script type="module">`. The Early Hints `Link` header always lists them, whatever this flag says.
- Stable chunk names. With `STABLE_CHUNK_NAMES_ENABLE: true`, a change to one lazily loaded page or widget no longer renames the shared chunks that load it and every chunk that imports them, so returning visitors keep those files in cache after a release. It acts on a shared chunk that 20 or more chunks import statically; an app with no such chunk builds as before. `STABLE_CHUNK_NAMES_STRICT` fails the build when a shared chunk could not be rewritten. See Configuration.
- Fetcher edits in development. The dev server applies an edit to the fetcher of a page loaded with `split()` without a restart: an edited `clientFetcher` runs again without reloading the page, an edited `serverFetcher` reloads the page when its data is on screen, and an edit to a page's JSX keeps the route data on screen.
- Build error codes. A failed build reports an import of a name its module does not export as `BUNDLE-001` and an import that could not be resolved, a package that is not installed included, as `BUNDLE-002`, each with the file, the line and a code frame. Both were reported as `BUNDLE-000` before.

### Changed

- `react` and `react-dom` are now peer dependencies (`^19.0.0`) instead of exact dependencies, so an app's own React is the only copy. PPR needs React 19.2 or newer: on an older React, PPR routes render on the streaming path and the server logs one error saying so. New apps are created with React 19.2.9.
- New apps wrap the hydrated root in `<PPRHydrationBoundary>`. On a PPR response without it, the browser console shows an error naming the fix.

## [1.3.4] - 2026-12-11

### Fixes

- `split()` routes on the first server request. A route registered with `split()` now renders in the shell the first time the server is asked for it, so the title and the tags from `setMetaData` are in the `<head>` of that response. Before, the first request for each route after the server started rendered the route late, and its tags arrived in the body.

## [1.3.3] - 2026-12-08

### Added

- Native: microphone access for web content. Pages in the universal app can record audio with `getUserMedia({ audio: true })`, and `MediaRecorder` works on the stream. iOS apps carry `NSMicrophoneUsageDescription` and the Android manifest declares `RECORD_AUDIO` and `MODIFY_AUDIO_SETTINGS`, the same way the camera is declared for every app. On Android, a page's camera or microphone request asks for the runtime permission the first time and is granted once the user allows every permission it needs. The microphone is an optional Android feature, like the camera, so Google Play still lists the app on devices without one.
- Native: `<input type="file">` works on Android. The app opens the system file picker for the page, filtered by the MIME types in `accept`, with `multiple` supported. An `accept` list that includes an extension such as `.pdf` shows all files, because the system picker filters only by MIME type. Before, tapping a file input on Android did nothing. iOS already showed its own picker.

### Changed

- Native: on Android, a page that asks for the camera with `getUserMedia` now gets the runtime permission prompt. Before, the request was denied unless the app already held the permission.
- The npm package no longer includes tests and test config.

## [1.3.2] - 2026-12-01

### Added

- iOS device family. `WEBVIEW_CONFIG.ios.deviceFamily` sets the devices the iOS app runs on: `iphone`, `ipad` or `universal`. A config without the key stays universal, as every build was before, and new apps from `create-catalyst-app` start as `iphone`. Any other value stops the build with IOS-016. Apple does not let a published app drop iPad support, so decide before the first store release.
- iPad icon check. The sized icons in `public/ios/appIcons` cover iPhone sizes only, and App Store Connect rejects an upload that targets iPad without iPad icons. An App Store release (`ios.exportMethod` `app-store-connect`, the default) that targets iPad with sized icons now stops before the archive with IOS-017. Set `ios.deviceFamily` to `iphone`, or replace the sized icons with the single `public/icon.png`. Other export methods get a warning, and debug builds are not checked.

### Fixes

- CSP nonce. With `CSP_NONCE_ENABLE: true`, `res.locals.cspNonce` is set before the app's middlewares run, so a middleware from `addMiddlewares` can read it and put it in the `Content-Security-Policy` header. In 1.3.0 and 1.3.1 the value was set after those middlewares, so the header carried `'nonce-undefined'` and the browser blocked Catalyst's inline scripts. A middleware that sets its own nonce must assign `res.locals.cspNonce` every time, because the value is no longer empty when the middleware runs.

## [1.3.1] - 2026-11-27

### Added

- Script integrity. With `SCRIPT_INTEGRITY_ENABLE: true` in `config/config.json`, `catalyst build` writes a sha384 hash of every built JS file to `build/.vite/integrity.json`, and the production server adds `integrity` and `crossorigin="anonymous"` to the script and modulepreload tags it renders. Rebuild after turning it on: a server that starts with the flag on and no hashes logs a warning and serves the scripts without `integrity`. Only the tags in the document are checked. Scripts those files load through a static `import` or `import()` are not, and neither is CSS. It has no effect in `catalyst start`.

## [1.3.0] - 2026-11-25

This release adds the server features that 1mg's mweb app ran on its own branch, and fixes `preServerInit` being skipped for some apps since 1.1.0. There are no breaking changes to the public API. Three behaviour changes are listed below.

### Added

- CSP nonce. With `CSP_NONCE_ENABLE: true` in `config/config.json`, every script and modulepreload link Catalyst renders carries a per-request nonce. Set `res.locals.cspNonce` in a middleware to use your own; a value outside the base64 alphabet is replaced with a generated one. Styles are not nonced.
- OpenTelemetry error sampling. `Otel.init({ errorSampling: { ENABLED: true } })` keeps unsampled traces in memory until the request ends and exports the ones that failed. While it is on, the server logs a memory heartbeat. See the Observability guide for the options.
- `OFFLINE_SNAPSHOTS_ENABLE: false` turns off Catalyst's service worker and offline manifest, for apps that ship their own worker.
- `App.serverSideFunction` receives `runInParallel(...promises)`. Work passed to it runs alongside the route's `serverFetcher`, and both finish before the store is serialized.
- Native: `WEBVIEW_CONFIG.location.enabled` adds the Android location permissions and the WebView geolocation prompt, and `NSLocationWhenInUseUsageDescription` on iOS (`location.usageDescription` sets the text).

### Fixes

- `preServerInit` runs again for apps whose `server/index.js` imports an alias from `_moduleAliases`. Since 1.1.0 the module loader was registered after `server/index.js` was imported, so the import failed and the hook was skipped without a message.
- `MetaTag` is the only owner of the tags from `setMetaData`, apart from the title. The server no longer renders them twice, and the previous page's description and canonical no longer stay after a client navigation.
- A failed `catalyst build` prints the bundler's own error (missing package, missing export, Sass error and so on) instead of only `BUNDLE-000` and stack frames.
- SSR builds resolve the `module-sync` condition, which fixes two copies of react-router being loaded on Node 22.

### Behaviour changes

- A `server/index.js` that exists but fails to import now stops startup with the import error. It used to be skipped.
- `<script type="application/ld+json">` from `setMetaData` renders in the page body, where `MetaTag` sits, instead of in `<head>`.
- Route-data cache keys are HTML-escaped (`&` becomes `&amp;`). Server and client compute them the same way, so this matters only to code that builds a key by hand.

## [1.2.1] - 2026-11-17

- `useIntent()` adds `openInBrowser(url)`, which opens a link outside the WebView: in the default browser, or in the app that owns the link when one is installed. Only `http` and `https` URLs are accepted; any other scheme fails with an error.
- The Android and iOS apps send `WEBVIEW_CONFIG.appInfo` in an `X-App-Info` request header, next to the `X-Safe-Area-*` headers. The header is left out when `appInfo` is empty.
- iOS: with `edgeToEdge.enabled`, the WebView no longer adds the safe-area insets itself, matching Android. Pages draw under the status bar and home indicator, so pad them with `useSafeArea()`. Apps that relied on the automatic inset will see their content move up.

## [1.2.0] - 2026-11-13

This release builds, runs and releases the Android and iOS apps from the CLI, without opening Android Studio or Xcode. The web runtime has no breaking changes. Universal apps should read the breaking changes below and the 1.1.x to 1.2.0 section of the Version Upgrades guide. After upgrading, run `npm audit fix`: the `body-parser` floor is raised to `^1.20.9`.

### One command to run, one to release

New apps have four scripts. `npm run android` and `npm run ios` check the toolchain and install what is missing after asking, start the dev server when nothing answers on `NODE_SERVER_PORT`, and build, install and open the app on an emulator, simulator or phone. Android also saves the app as a debug APK in `build-output/android/debug/` that can be shared. `npm run android:release` writes a signed App Bundle, a signed APK and `upload_certificate.pem` to `build-output/android/<version>-<build>/`, and `npm run ios:release` writes a signed IPA and a zip of its dSYMs to `build-output/ios/<version>-<build>/`. The scripts run `catalyst buildApp:android` and `catalyst buildApp:ios`, with `--release` for the store builds, so older apps keep `buildApp:<platform>` and build a release with `npm run buildApp:<platform> -- --release`. `setupEmulator:android` and `setupEmulator:ios` still work and are no longer needed.

### App config

A native app needs `WEBVIEW_CONFIG.appId`, `appName` and `url`. `appId` is the Android application id and the iOS bundle id, and `android.packageName` and `ios.bundleIdentifier` (then `ios.appBundleId`) win over it. `url` is the deployed site a release opens; debug builds load the dev server. New apps get `appId` and `appName` from the project name. A release run in a terminal asks once for an app id or website that is missing or a placeholder, and saves the answer to `config/config.json`.

### Signing

Signing files live in `credentials/android/` and `credentials/ios/`, which new apps keep out of git. The first Android release in a terminal creates one upload key per app after asking; back it up, because Google Play only accepts updates signed with it. `npx catalyst credentials:export <platform>` prints the folder as one value for the `CATALYST_ANDROID_CREDENTIALS` or `CATALYST_IOS_CREDENTIALS` CI secret. On a Mac signed in to Xcode, an iOS release signs with the Apple account or an installed App Store profile and needs no files; the order the build tries is in the iOS release guide. The version comes from `package.json`, and the build number is `CATALYST_BUILD_NUMBER` or the minutes since 2024-01-01 UTC. Android apps target API 36 and align their native libraries for 16 KB memory pages.

### Breaking changes

- An iOS bundle id with an underscore fails with `NATIVE-010`. Set `ios.bundleIdentifier` to an id without one.
- A release with a placeholder app id (any `com.example.` id or a template id) fails with `NATIVE-003`. A release whose start URL is `localhost`, a private or link-local address, a `.local` name or this machine fails with `NATIVE-001`, unless `WEBVIEW_CONFIG.allowPrivateHost` is `true`. Run in a terminal, the build asks for the value instead.
- A debug build no longer installs on a connected phone by itself. A terminal run asks once where to run the app and remembers the answer in `.catalyst/local.json`; without a terminal the emulator or simulator is used. Pass `--device` for the phone.
- The first debug build rewrites `config/config.json` once: a value equal to this machine's LAN address, and a private `LOCAL_IP` that `NODE_SERVER_HOSTNAME` also holds, go back to `localhost`. Each change is printed. It never runs for a release, in CI or with `allowPrivateHost: true`.
- Keystore passwords in `android.keystoreConfig` and `android.keystore` are no longer used. Apps that uploaded a build signed with the keystore shipped in the template, or with a key generated by an earlier release build, need an upload key reset in Play Console.

### create-catalyst-app

New apps get a new starter page, an animated HTML splash screen that is on by default (`splashScreen.minDuration` `7000`), a restyled offline page, a placeholder `public/icon.png`, and a `server/index.js` with an empty stub for `preServerInit` and each per-request hook. Their `.gitignore` covers `credentials/`, `.catalyst/` and `build-output/`.

### Fixes

- `MetaTag` waits for a `split()` route's chunk before it replaces the head tags, so the server's tags are no longer removed before the route's `setMetaData` is available.
- Startup warns when `server/index.js` puts a lifecycle hook inside `export default { ... }`, where Catalyst never calls it. Export each hook by name.
- `npm run start` prints a hint when `NODE_SERVER_HOSTNAME` is not an address of this machine.

## [1.1.0] - 2026-10-22

This release contains everything in 1.0.2, namely the HTML splash screen, experimental WebMCP support and the new CLI output, plus one fix. There are no breaking API changes.

### Fixes

- `WebMcpProvider` no longer throws `useRouterState must be used within a RouterDataProvider` on every page under `catalyst serve`. A production build can load Catalyst's router context twice, once inlined in the app's server bundle and once from `catalyst-core/webmcp`, and the two copies did not share state. The context is now shared across copies.

## [1.0.2] - 2026-10-22

This release adds two opt-in features, an animated HTML splash screen for universal apps and experimental WebMCP support, and gives every CLI command the same terminal output. There are no breaking API changes.

### HTML splash screen

A universal app can ship `public/splashscreen.html`. When `WEBVIEW_CONFIG.splashScreen` is set, the native splash image hands over to that page, which stays up until the app's first page has loaded. The new optional `splashScreen.minDuration` keeps it on screen for at least that many milliseconds, and it is dismissed after 10 seconds regardless. The file must be self-contained, and on Android it cannot make network requests. Without the file, the splash works as before.

### WebMCP (experimental)

The new `catalyst-core/webmcp` subpath lets an app expose its actions to AI agents running in the browser. `useTool()` registers a tool from a component, a `tool` field on a route derives one from the route, and `WebMcpProvider` adds the built-in `navigate`, `get_current_route` and `get_page_info` tools. `catalyst-core/webmcp/shim` installs an opt-in `document.modelContext` shim. The API may change in a minor release.

### New root export

The root entry of `catalyst-core` adds `useRouterState`, which returns `{ location, params, navigate, matchedRoutes }` through Catalyst's router context. `catalyst-core/webmcp` uses it to read router state without importing `react-router` from a subpath. The root entry now exports nine names; nothing was removed.

### CLI output

`catalyst start`, `build`, `serve`, the native build and setup commands, and `create-catalyst-app` now print a short header, one line per step with its timing, and one diagnostic block on failure with the error code, location, hint and docs link. The full bundler and native build output moved behind `--verbose`, and `--debug` adds stacks and the environment. `catalyst --help`, `--version` and a "did you mean" suggestion for mistyped commands are new. Once `catalyst serve` has started the production server, the app's own output passes through unchanged.

### Fixes

- `catalyst serve` refuses to serve a build whose inlined values (`PUBLIC_STATIC_ASSET_URL`, `PUBLIC_STATIC_ASSET_PATH`, `CLIENT_ENV_VARIABLES`) differ from the current `config/config.json`, with `PREFLIGHT-022`. It also reports a missing build or a taken port before starting.
- Fast Refresh now works for components written as JSX in `.js` files instead of reloading the page.
- `MetaTag` no longer depends on `react-helmet-async`, which is removed from the dependencies. Route metadata from `setMetaData` renders through React 19's `<head>` support, and server-rendered head tags no longer outlive their page after client navigation.
- `catalyst-core` no longer imports `prop-types` at runtime without declaring it.
- `Otel.init()` no longer throws `ReferenceError: logger is not defined` when the app has not called `configureLogger()`. It logs to `console` until a global logger is set.
- Signing passwords are redacted from the output of a failed signed build or `keytool` run.
- File logs written by `configureLogger()` keep structured fields for plain objects again.

### create-catalyst-app

New apps declare `"type": "module"`, and the Tailwind template's config is `postcss.config.cjs`. `catalyst-core` loads either `postcss.config.cjs` or `postcss.config.js`, so existing apps need no change. `create-catalyst-app` declares `node >= 20.12.0` and runs across that range.

## [1.0.1] - 2026-10-08

This release fixes Android edge-to-edge and brings on-device AI to iOS through `catalyst-ai` 1.0.1. There are no breaking API changes, but apps that converted safe-area insets from device pixels should read the edge-to-edge section.

### On-device AI on iOS

`useNativeAI` and `useAI({ provider: "native" })` now run on-device on iOS. Set `ai.enabled: true` in `WEBVIEW_CONFIG`, install `catalyst-ai`, and build the iOS app as usual. Two engines sit behind the same hook. LiteRT-LM runs Gemma 4 E2B by default and downloads the model, about 2.6 GB, once. Apple Foundation Models needs no download and runs on iOS 26 or later on Apple Intelligence devices. The default `engine: "auto"` uses LiteRT-LM if its model is already downloaded, then Foundation Models if it is available, and otherwise LiteRT-LM with a download. The providers `litert` and `foundation-models` pin one engine. Installing `catalyst-ai` without `ai.enabled` adds nothing to the iOS build. Device requirements are in the `catalyst-ai` README.

### Android edge-to-edge

With `WEBVIEW_CONFIG.edgeToEdge.enabled`, the WebView now draws under transparent system bars instead of opaque ones, and the bottom inset stays stable while the keyboard is open. `useSafeArea()` and the `X-Safe-Area-*` headers report insets in CSS pixels, and 0 when edge-to-edge is disabled. Apps that divided the insets by `devicePixelRatio` should remove that. The new `edgeToEdge.statusBarStyle` option (`auto`, `dark-content`, `light-content`) sets the system bar icon colour.

### Fixes

- Dependency updates clear security advisories in `compression`, `proxy-addr` (through `express`) and `source-map-js`.
- `catalyst-core` can be installed from a git branch. Its `prepare` script no longer reads files outside the package.
- The 0.3 to 1.0 upgrade guide and the MCP server's upgrade context are corrected.

## [1.0.0] - 2026-09-29

This release freezes the public API. The root entry of `catalyst-core` now exports exactly eight names and nothing else: `RouterDataProvider`, `useCurrentRouteData`, `useRouterData`, `MetaTag`, `split`, `hydrationReady`, `Head`, and `Body`. Anything previously reachable through the root entry but not in that list is no longer public. Applications that import a removed name will fail at build time rather than silently resolving to `undefined`.

### React Router is no longer re-exported

`catalyst-core` used to re-export the whole of React Router from its root entry, so `Link`, `Outlet`, `RouterProvider`, `useParams`, `useNavigate` and every other router name could be imported from `catalyst-core`. That re-export is gone.

React Router is now a peer dependency (`^7.18.2`). Install it in the application:

```bash
npm install react-router@^7.18.2
```

Then import router names from `react-router` directly. An import line that mixed both sources splits into two:

```js
// before
import { useCurrentRouteData, useParams, Link } from "catalyst-core"

// after
import { useCurrentRouteData } from "catalyst-core"
import { useParams, Link } from "react-router"
```

One exception: `client/index.js` imports `RouterProvider` from `react-router/dom`, not from `react-router`. The `react-router/dom` build passes React DOM's `flushSync` into the router, which view transitions and `flushSync` navigations depend on. The `react-router` export renders the same tree but silently skips that.

Because the version is now declared by the application, npm will report a peer dependency conflict if the installed React Router major does not satisfy `^7.18.2`. The server also verifies the resolved version at startup and exits with a clear error if React Router is missing or outside the supported range.

### Removed export paths

- `catalyst-core/caching` — removed. The caching feature was withdrawn and has no replacement.
- `catalyst-core/document` — removed. Import `Head` and `Body` from the `catalyst-core` root entry instead.

### No default export from the root entry

`split` was previously exported both as a named export and as the default. The default export is gone; use the named one.

```js
// before
import split from "catalyst-core"

// after
import { split } from "catalyst-core"
```

### Names that are no longer public

These were reachable from the root entry and are now internal: `RouterContext`, `serverDataFetcher`, `mergeHeadElements`, `deleteHeadTagsByDataAttribute`, `getMetaData`, and `useNavigateWithTransition`. In addition, `sanitizeFilePickerOptions` is no longer exported from `catalyst-core/hooks`. None of these have a supported replacement. If an application depends on one of them, open an issue describing the use case before upgrading.

### Native hooks: canonical keys

The native hooks now agree on one set of key names. Every change in this section is additive: no key that a hook returned before has been removed or repointed, so existing components keep working.

Several hooks were missing keys that the rest of the surface already had. `useNotificationPermission` gained `loading`, `data`, `error`, `isNative`, and `isWeb`, and it now reports permission failures as a standard error object instead of only logging them. `useCameraPermission` gained `loading`, `data`, `error`, `execute`, `isNative`, and `isWeb` on the same pattern. `useDeviceInfo` gained `data` alongside its existing `deviceInfo`. `useNativeTransition` gained `loading` alongside `transitioning`. The SSR stub returned by `useAI` reported `isWeb: false`, which was wrong on both counts; it now reports `isWeb: true`.

Where a hook had two names for one value, the shorter one is canonical and the older one is a deprecated alias that will be removed at 2.0: `loading` over `isLoading` and `transitioning`, `data` over `deviceInfo` and `permission`, and `execute` over `request`.

Hooks fall into three categories, and the category decides whether a hook has `execute`. A hook that wraps a single native operation exposes it as `execute` plus a domain-specific alias — `takePhoto`, `pickFile`, `openFile`, `signIn`, `trigger`, `request`. A hook that wraps several distinct operations has no single action to name, so its named functions are the API and it has no `execute` at all: `useVideoStream`, `useDataProtection`, and `useNativeTransition` work this way. A read-only hook reports ambient device state and has no action functions at all: `useNetworkStatus`, `useDeviceInfo`, and `useSafeArea` return state plus the runtime-context keys. `useNotification` is the one exception. It carries `execute` and `schedule` as aliases of `scheduleLocal` for backward compatibility. Both are frozen, both are discouraged, and neither should be read as the pattern for multi-action hooks. `execute` never takes an operation name as a string argument; it takes the arguments of the operation itself.

Hook errors are `CatalystError` values from the framework-wide error registry introduced in this release, carrying a `RUNTIME-NATIVE-*` code, a message, a category, a suggested action, a documentation link, and the originating platform error as `cause`. `useVideoStream` in particular used to report seventeen failures as bare `{ message }` objects with no code at all; those now carry real codes, and a camera denial reports the same code whether it comes from the permission hook or the stream. The error object's fields changed with it: `action` is now `suggestedAction`, `nativeError` is now `cause`, `recoverable` and `timestamp` are gone, and `code` values are registry codes such as `RUNTIME-NATIVE-001` instead of names such as `PERMISSION_DENIED`, so compare against `ERROR_CODES` from `catalyst-core/errors` rather than string literals.

One consequence for error logging: `CatalystError` extends `Error`, so `message` now lives on the prototype rather than as an own property. Reading `error.message` is unaffected, but `JSON.stringify(error)` no longer includes it. Log `error.message` explicitly, or use the `code` and `docUrl` fields.

Two hooks are exempt from the error contract. `useNativeTransition` and `useSafeArea` return no `error` key, because transition failures self-heal into a plain navigation and safe-area insets always resolve to numeric defaults. Two others carry the right key with the wrong type: `error` on `useDeviceInfo` and `useNetworkStatus` is still a plain string rather than an error object, and stays a string until 2.0. The shape of `useAI` is owned by the `catalyst-ai` package and sits outside this contract entirely.

`requestHapticFeedback` and `requestCameraPermission` remain available both as `catalyst-core/hooks` exports and as `WebBridge` methods, and the two versions still differ in their defaults and return types. The hooks exports are the ones to prefer in application code: they are SSR-safe and treat a denied permission as a rejection. The two surfaces are unified at 2.0.

### Node 22.12 is now the minimum

The error registry is loaded from the native bridge, which is built as CommonJS, so the package relies on `require()` of an ES module. That is unflagged only from Node 22.12 onward, and `engines` now declares `>=22.12`. Node 20 installs will warn, and importing `catalyst-core/hooks` or `catalyst-core/WebBridge` there fails with `ERR_REQUIRE_ESM`.

### App contract violations are reported at startup

The app contract validators in `server/utils/validator.js` used to log a bare message and return `undefined` when an app was missing a required export, which pushed the real failure into an unrelated `TypeError` deep inside a render. They now report through the shared error reporter instead, naming the specific file and export and what the app must provide, with detail governed by the output mode. Reporting is not fatal: startup continues, so an app that is only partly misconfigured still boots and the startup output explains what will fail.

The route and store checks moved out of the per-request path. `validateGetRoutes` and `validateConfigureStore` now run once when the renderer module loads — at server startup in production, and on the first SSR request in development, where the handler is loaded lazily — rather than once per request inside the handler's `try`/`catch`. The shape of `addMiddlewares` from `server/server.js` is checked during server setup.

Separately, `catalyst start`, `build` and `serve` now check `config/config.json` and `package.json` before starting and exit with a coded error when either is missing, a required config key is missing, or a required module alias is missing. An application that satisfies the contract sees no change. The full contract — the files Catalyst imports by fixed path and the required module aliases — is documented under File Conventions.
The webpack-era keys `WEBPACK_DEV_SERVER_HOSTNAME`, `WEBPACK_DEV_SERVER_PORT` and `ANALYZE_BUNDLE` are no longer required or read; remove them from `config/config.json`.

## [0.3.0-beta.5] - 2026-08-18

- Upgrade react-router-dom v6 to v7.18.2 (CVE fixes) (#399).
- Docs: clarify setMetaData must return array of JSX elements (#327).

## [0.3.0-beta.4] - 2026-08-10

- Detect CommonJS by parsing, not by matching source text (#397).
- Sub-path base + HMR config for reverse-proxy dev setups (#379).

## [0.3.0-beta.3] - 2026-08-04

- Resolve semgrep and dependency findings from security scan (#375).

## [0.3.0-beta.2] - 2026-08-03

- @catalyst/cloud-ai — multi-provider AI integration with useAI hook (#288).
- Eliminate SSR streaming race between onShellReady and onAllReady (#323).
- Update iOS release docs and MCP guidance (#324).
- Patch @tailwindcss/postcss base so Vite scans the whole app (#326).

## [0.3.0-beta.1] - 2026-07-15

- Replaced the Webpack build and SSR pipeline with Vite and ESM.
- Added React 19 Suspense-aware routing, split components, and manifest-based asset loading.
- Added opt-in request, compression, flush, and bot-aware OpenTelemetry spans.
- Preserved native application builds, internal plugins, Sentry exports, and safe-area SSR hydration.
- Removed the legacy `devBuild` and `devServe` commands.

## [0.2.0-beta.3] - 2026-07-14

- Catalyst Profiler Runtime (#274).

## [0.2.0-beta.2] - 2026-07-09

- Route Caching (#287).
- Android build fixes (#303).

## [0.2.0-beta.1] - 2026-07-08

- Catalyst react + rendering update (#293).
- Add GitHub feedback integration to Catalyst MCP v2 (#272).
- Sync MCP v2: extract seeding, delegate docs sync, add FTS + initial sync (#295).

## [0.1.0-beta.7] - 2026-06-29

- Syncing dweb branch with main (#283).

## [0.1.0-beta.6] - 2026-06-11

- Add examples folder with local testing app for catalyst-core (#246).

## [0.1.0-beta.5] - 2026-06-09

- Semgrep Plugin Fixes (#266).

## [0.1.0-beta.4] - 2026-06-03

- Merge video hook, web fallback, and plugin system into monorepo (#258).

## [0.1.0-beta.3] - 2026-06-02

- Security Fixes (semgrep) (#259).
- Catalyst Docs Mismatches Fix (#244).

## [0.1.0-beta.2] - 2026-05-06

- Moved Catalyst into a monorepo structure with `catalyst-core`, `create-catalyst-app`, the Catalyst docs app, and the Catalyst core test app managed from one repository.
- Replaced the internal-package pre-release flow with a local release sandbox that scaffolds a real app using current-branch CCA and a locally packed current-branch `catalyst-core`.

## [0.1.0-canary.9] - 2026-05-06

- Changelog-only update; same code as 0.1.0-beta.2.

## [0.1.0-canary.8] - 2026-04-15

- Introduced Catalyst’s internal plugin architecture, adding the `PluginBridge` web API, native plugin runtimes for Android and iOS, and manifest-driven build composition for modular native capabilities.
- Added config-based plugin enablement through `WEBVIEW_CONFIG.plugins` and a `catalyst plugins` CLI for discovering and managing internal framework plugins from the app layer.
- Shipped the first cross-platform migrated plugin, `device_info`

## [0.1.0-beta.1] - 2026-04-15

- Promoted `0.1.0-canary.7` to the first proper beta release after stabilization.
- No code changes from `0.1.0-canary.7`; this release marks the same build as production-ready beta.

## [0.1.0-canary.7] - 2026-03-31

- Introduced Catalyst MCP v2 with a new setup flow, database schema, knowledge base, and source-aware migration tooling for stronger project guidance and conversion workflows.
- Expanded MCP/framework knowledge coverage across SEO, observability, webpack, React Compiler, CLI, file conventions, and native hooks, while improving setup and verification messaging across supported MCP clients.

## [0.1.0-canary.6] - 2026-03-09

- Hardened URL whitelisting with thread-safety improvements, broader test coverage, and related iOS build fixes to make access-control behavior more reliable.
- Improved compatibility and runtime resilience by softening bridge environment mismatch failures and preserving backward compatibility for `useDataProtection` on older native binaries.

## [0.1.0-canary.5] - 2026-02-27

- Strengthened native app security with backup restrictions, screen-capture protection, web data clearing, and related Android/iOS test coverage.
- Improved universal app runtime behavior with safe-area inset support, edge-to-edge rendering, and notification permission override fixes.
- Expanded platform support with offline fallback handling, notification/access-control refinements, localhost HTTP allowances for local development, and file-picker/HTTPS server improvements.

## [0.1.0-canary.4] - 2026-02-16

- Added Google Sign-In support for both Android and iOS in Catalyst, enabling a unified native authentication experience for apps built on the framework.
- Improved release/build reliability with related bridge and CI updates, making integration smoother and more consistent across platforms.

## [0.1.0-canary.3] - 2026-02-04

- Android device security: added root, emulator, and Frida detection with launch-time checks and a Material Design 3 bottom sheet threat alert UI

## [0.1.0-canary.2] - 2026-01-28

- Adds mono-repository support for catalyst
- Notifications sound channel bug fix

## [0.1.0-canary.1] - 2026-01-12

- Universal Merge

## [0.0.3-canary.20] - 2025-12-12

- Patch: Allow localhost traffic to be served from http

## [0.0.3-canary.19] - 2025-12-09

- Offline fallback support: packages `public/offline.html` into Android/iOS bundles and shows it automatically when connectivity drops (with retry handling)
- Notification refactor: streamlined config toggle for local vs push, centralized permission/asset handling, and simpler routing into the web app
- Access control: combined access control config for ios

## [0.0.3-canary.18] - 2025-11-25

- Configuration Files
- Android Native WebView - MainActivity.kt
- Android Native WebView - CustomWebview.kt

## [0.0.3-canary.17] - 2025-11-21

- Added complete notification system (local & push)
- New useNotification() React hook
- Firebase Cloud Messaging conditional build support
- Android notification handling in MainActivity
- 5 new notification commands + 5 callbacks in NativeBridge
- Auto-processing of notification icons & sounds
- Conditional dependencies based on notification config
- Updated .gitignore & .npmignore
- Enhanced build process with automatic permission injection
- Deep link integration with notifications

## [0.0.3-canary.16] - 2025-11-20

- FeaturesGallery Support for File Picker: Enhanced file picker to open native gallery for selecting images and videos
- HTTPS Framework Server: Enabled HTTPS support for the framework server with self-signed SSL certificate
- MIME Type Handling: Fixed and improved MIME type detection and handling in the file picker

## [0.0.3-canary.15] - 2025-11-19

- Adding Android release support and appInfo key

## [0.0.3-canary.14] - 2025-10-29

- Android custom splashscreen

## [0.0.3-canary.13] - 2025-10-28

- Multi file support in useFilePicker hook
- Android multiple app icon support
- Android whitelisting toggle support

## [0.0.3-canary.12] - 2025-10-13

- Universal App Context: Added comprehensive context support for building universal mobile applications
- OpenTelemetry SDK Integration: Built-in support for observability and performance monitoring with Otel SDK

## [0.0.3-canary.11] - 2025-09-26

- Build organization: Store APKs and iOS builds organized by generation date and time for better tracking and management
- Enhanced Android native support: Add support for native keyboard and webview resizing in Android
- Device info API web support: Web support in device info API

## [0.0.3-canary.10] - 2025-09-17

- Sentry import bug fix.
- Open telemetry SDK.

## [0.0.3-canary.9] - 2025-09-11

- App name configuration.
- Device Info API.
- Access control configuration.

## [0.0.3-canary.8] - 2025-08-08

- App icon configuration.
- Splash screen integration.
- Url Whitelisting.

## [0.0.3-canary.7] - 2025-08-06

- Native API Integration: Enhanced native module integration for better performance
- Automated IP Resolution: Intelligent network detection eliminates manual IP configuration
- Universal Build System: Streamlined one-command builds for both Android and iOS platforms
- Enhanced CLI Interface: Improved command-line tools for better developer experience
- Fixed IP address detection issues on development environments
- Resolved build configuration conflicts between platforms
- Improved error handling and recovery mechanisms
- Performance: Optimized native module loading and execution
- Developer Experience: Enhanced CLI with better error messages and debugging info
- Configuration: Dynamic config updates without requiring restarts
- Build Process: Faster and more reliable build pipeline
- Android Build: Verified APK generation, installation, and runtime behavior
- iOS Build: Tested build process and device compatibility
- IP Detection: Validated automatic network resolution across platforms
- Native Modules: Confirmed API integration and performance benchmarks
- CLI Operations: Tested enhanced command-line workflows and error handling
- Improved native API bridge for better cross-platform communication
- Enhanced error reporting with detailed stack traces and suggestions
- Optimized build configuration for faster development cycles
- Added comprehensive logging for debugging and monitoring
