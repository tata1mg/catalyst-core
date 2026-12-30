---
title: "Run a Universal App on iOS and Android"
sidebar_label: "Universal App Setup"
description: "Run your Catalyst universal app on the Android emulator, iOS simulator or a physical phone, then set the app icon and build for release."
slug: RunUniversalApp
id: RunUniversalApp
---

# Running Universal Apps

## Prerequisites

- Node.js 22.12 or later, and npm
- For iOS: macOS with Xcode installed (it never needs to be opened)
- For Android: nothing else; Android Studio is optional

---

## Run the app

```bash
npm run android
npm run ios
```

Each run:

1. Checks the toolchain and installs what is missing, after asking. See [Android Emulator Setup](/content/Guides%20and%20Tutorials/android-emulator-setup) and [iOS Simulator Setup](/content/Guides%20and%20Tutorials/ios-emulator-setup) for what that covers.
2. Picks where to run: the emulator or simulator, or a connected phone.
3. Starts the dev server with `catalyst start` when nothing answers on `NODE_SERVER_PORT`, and waits until it answers. The server keeps running after the build, with its output in a log file whose path is printed. A dev server you started yourself is reused.
4. Builds, installs and opens the app. Edit your code and the dev server reloads it.

On Android, each run also saves the app as an APK in `build-output/android/debug/`. See [Share a test build](#share-a-test-build).

Apps created before Catalyst 1.2.0 have `buildApp:android` and `buildApp:ios` scripts, which run the same commands. To get the short names, add these scripts to `package.json`:

```json title="package.json"
{
  "scripts": {
    "android": "catalyst buildApp:android",
    "ios": "catalyst buildApp:ios",
    "android:release": "catalyst buildApp:android --release",
    "ios:release": "catalyst buildApp:ios --release"
  }
}
```

---

## Emulator, simulator or phone

The app runs on the Android emulator or the iOS simulator by default. When a phone is connected and you run the command in a terminal, it asks which one to use. Your pick is remembered for this machine in `.catalyst/local.json`, which is kept out of git, and offered as the default next time.

To go straight to the phone, pass `--device`:

```bash
npm run android -- --device
npm run ios -- --device
```

- Android: turn on USB debugging in Developer options and accept the "Allow USB debugging" prompt on the phone. With several phones connected and no terminal, set `ANDROID_SERIAL` to the serial `adb devices` shows.
- iPhone: connect it, unlock it, accept "Trust This Computer" and turn on Developer Mode (Settings > Privacy & Security). With several iPhones connected and no terminal, set `WEBVIEW_CONFIG.ios.deviceUDID`.

Without a terminal and without `--device`, the app always runs on the emulator or simulator.

On Windows and Linux, `npm run ios` stops with [IOS-007](/errors/IOS/IOS-007), and `catalyst buildApp` skips iOS and builds Android.

---

## How the app reaches the dev server

A debug build loads the dev server, never `WEBVIEW_CONFIG.url`. Catalyst works out the address for each target and puts it into the build only; `config/config.json` is not changed.

The one exception is `WEBVIEW_CONFIG.LOCAL_IP`. When it is a real host, such as your public site or a staging server on your VPN or office network, a debug build loads that host instead, with `port` and `useHttps`, and prints a line saying so. `localhost`, `127.0.0.1`, `0.0.0.0` and this computer's own addresses mean the dev server.

- Android emulator and USB phone: the app loads `http://localhost:<port>`. After the install and before the launch, Catalyst runs `adb reverse` for `NODE_SERVER_PORT`, the Vite HMR port (24678, or `devServer.hmr.port` from `buildConfig.js`) and every `localhost:<port>` in `config/config.json`, such as `API_URL`. A USB phone needs no Wi-Fi for this.
- iOS simulator: it shares the Mac's network, so the app loads `http://localhost:<port>`.
- iPhone: the app loads the dev server from the Mac's Bonjour name, `<Local Hostname>.local` (System Settings > General > Sharing), or the Mac's LAN IP when it has no Local Hostname. The iPhone and the Mac must be on the same Wi-Fi. Catalyst starts the dev server listening on the network for this. If a dev server is already running for this Mac only, the build stops with [NATIVE-006](https://github.com/tata1mg/catalyst-core/blob/main/errors/NATIVE/NATIVE-006.md): stop that server and run the build again.

A debug build also adds the dev server's address to `accessControl.allowedUrls`, and points an `apiBaseUrl` on localhost or on your production `url` at the dev server.

### Run on a physical iPhone

An iPhone build is signed, even in debug. It signs with what `config/config.json` sets and looks nothing up on its own.

Set `WEBVIEW_CONFIG.ios.developmentTeam` to your 10-character Apple team ID. With a paid account it is under Membership details at developer.apple.com/account. With a free account, open any Xcode project, choose your Personal Team under Signing & Capabilities, and copy `DEVELOPMENT_TEAM` from Build Settings. With Xcode signed in to that team (Xcode > Settings > Accounts), Xcode signs automatically: it creates the development certificate and profile and registers the iPhone.

To sign with a development profile you already installed, also set `ios.provisioningProfile` to its name. The profile must include this iPhone and match the app's bundle ID, and its certificate must be in your keychain. Set `ios.bundleIdentifier` when the profile is for a different ID than `appId`.

```json title="config/config.json"
{
  "WEBVIEW_CONFIG": {
    "ios": {
      "bundleIdentifier": "com.acme.shop",
      "developmentTeam": "ABCDE12345",
      "provisioningProfile": "Acme Shop Development"
    }
  }
}
```

When Xcode cannot sign it, the build stops with [IOS-010](https://github.com/tata1mg/catalyst-core/blob/main/errors/IOS/IOS-010.md), which includes Xcode's line saying why. With a free account, the first install also needs you to trust the developer on the iPhone (Settings > General > VPN & Device Management), and the app stops opening after seven days until you build it again.

macOS Keychain may ask for your login password while the build signs the app. Choose Always Allow so later builds do not ask again.

The iPhone must be on the same Wi-Fi as the Mac, and the app needs Local Network access to reach the dev server. Allow it when iOS asks the first time the app opens, or turn it on later in Settings > Privacy & Security > Local Network.

### Upgrading from an older setup

Before Catalyst 1.2.0, the emulator setup wrote your LAN address into `config/config.json`. The first debug build on 1.2.0 puts `localhost` back where that address was saved: any value equal to one of this machine's current IP addresses (such as `LOCAL_IP`, `NODE_SERVER_HOSTNAME` or `PUBLIC_STATIC_ASSET_URL`), and any `http://` URL on one of those addresses. A private `LOCAL_IP` that `NODE_SERVER_HOSTNAME` also holds counts as a saved address too, even when this machine now has a different one, for example on another Wi-Fi network. It prints each change. Other addresses, such as `0.0.0.0`, `127.0.0.1`, a container's IP or a staging server on your network, are left as they are, and so is `WEBVIEW_CONFIG.url`. It runs once per checkout and records that in `.catalyst/local.json`. It never runs for a release build or when `CI` is set, and apps with `WEBVIEW_CONFIG.allowPrivateHost` set to `true` are left alone. Review the change and commit it. If this checkout already ran a 1.2.0 debug build, for example a canary, the rewrite will not run again: set `LOCAL_IP` and `NODE_SERVER_HOSTNAME` to `localhost` by hand as shown below.

#### Fix a stale LAN address by hand

When `npm run start` cannot bind `NODE_SERVER_HOSTNAME`, or the app cannot reach the dev server after your IP address changed, the config still holds an address this machine no longer has. Set both keys to `localhost`:

```json title="config/config.json"
{
  "NODE_SERVER_HOSTNAME": "localhost",
  "WEBVIEW_CONFIG": {
    "LOCAL_IP": "localhost"
  }
}
```

Debug builds then work out how the emulator, simulator or phone reaches the dev server. If you run the dev server yourself for a phone on the same Wi-Fi, use this machine's current IP address for both keys instead, and update it when the address changes. Change any `PUBLIC_STATIC_ASSET_URL` or `API_URL` on the old address the same way.

---

## Set the app icon

Replace the placeholder `public/icon.png` with a square PNG of at least 1024x1024 pixels. Android uses it as the launcher icon and iOS as a single 1024 AppIcon that Xcode scales. Keep it opaque; the App Store rejects icons with transparency. Per-density icons in `public/android/appIcons` and sized icons in `public/ios/appIcons` take precedence when present.

---

## Mac app

`catalyst buildApp:mac` builds the same app for the Mac and opens it. It needs macOS and Xcode, or only its Command Line Tools (`xcode-select --install`), and nothing else: no simulator, no Apple account and no `config/config.json` change.

```bash
npx catalyst buildApp:mac
npx catalyst buildApp:mac --release
```

- The first starts the dev server when needed, writes `build-output/mac/debug/<App>.app` and opens it. A copy from an earlier run is closed first.
- The second writes `build-output/mac/<version>-<build>/<App>.app`, which loads `WEBVIEW_CONFIG.url`. For a server on this Mac or your network, set `url` to its address, such as `http://localhost:8080`, and `WEBVIEW_CONFIG.allowPrivateHost` to `true`.

The window size, a title bar drawn over the page and a Settings menu item are set in [`WEBVIEW_CONFIG.mac`](/content/API%20Reference/configuration-api#mac-fields):

```json title="config/config.json"
{
  "WEBVIEW_CONFIG": {
    "mac": {
      "window": { "width": 1100, "height": 760, "minWidth": 420 },
      "titleBar": "overlay",
      "settingsPath": "/settings"
    }
  }
}
```

The page can answer Settings (Cmd+,) itself, for example with a dialog. Without this, the app opens `settingsPath`:

```js
window.addEventListener("catalyst:settings", (event) => {
    event.preventDefault()
    openSettingsDialog()
})
```

With `"urlSchemes": ["acme-shop"]`, a link such as `acme-shop://orders/12?from=mail` opens the app on its page `/orders/12?from=mail`. While the app is open, the page can go there itself, without a new load:

```js
window.addEventListener("catalyst:open-url", (event) => {
    event.preventDefault()
    navigate(event.detail.path) // "/orders/12?from=mail"; event.detail.url is the whole link
})
```

Any app or website can open such a link, so a page must not act on it without asking, such as deleting or paying.

The app is a window with the Mac's own web view and the same bridge as on the phones. `getEnvironmentInfo().platform` and `useDeviceInfo` say `mac`. What each hook does there:

| Hook | In the Mac app |
|------|----------------|
| `useDeviceInfo`, `useNetworkStatus`, `useSafeArea` | Native |
| `useIntent` | Native. `openFile` downloads the file with the page's cookies and opens it in the app that owns its type; a program is refused with `UNSUPPORTED_FILE_TYPE` |
| `useMicrophone`, `useTranscribe`, `useSpeechRecognition` | Native permission and on-device speech recognition; recording is the web view's, as on the phones |
| `useNotification` | Native local notifications, with buttons, picture and sound as on iOS, and Dock badge, with `notifications.enabled`. A click brings the window to the front and opens `/notification`, with the button in `action` and the notification's `data` as JSON, as on the phones. Push and topics as on the phones, once the app is [signed for it](#push-on-a-mac); until then `error` says what is missing |
| `useCamera` | Native: a sheet with the picture, a button to take it and a choice of camera. The photo is a data URL |
| `useFilePicker`, `useVideoStream` | Their browser version: the Mac's file dialog, and `getUserMedia`. `useFilePicker` keeps to the count and size limits, and `getFileObject` returns the picked `File` |
| `useAI` | `provider: "auto"` reads `routing.onDevice.mac`, then `web-desktop`, then `web`. In-page models run on WebGPU |
| `useHapticFeedback` | Native, on a trackpad with haptic feedback. macOS has three patterns, plays them only while a finger is on the trackpad, and cannot tell whether one was felt. `isSupported` is `false` without such a trackpad |
| `useDataProtection` | Native. `setScreenSecure` keeps the window out of screenshots, and shows the app's icon instead of the page when it is minimised to the Dock. `clearWebData` clears cookies, storage and caches |
| `useNativeTransition` | Its browser version |
| `useGoogleSignIn` | Native, in the system's sign-in window. Needs `googleSignIn.iosClientId` as well as `clientId`: Google returns to an app only through an iOS client |
| Splash screen | `splashScreen`, `public/ios/splashscreen.*` and `public/splashscreen.html`, as on iOS. Without an image it shows the app's icon |
| `navigator.geolocation` | With `location.enabled`, from macOS 27. Before that the web view refuses it |
| Plugins | Native, for a plugin with a `mac` block (below). A command of any other plugin fails with `PLUGIN_NOT_FOUND`, and the build names the plugin |

Also different on a Mac:

- A clicked link to another site opens in the default browser, and one to your own site stays in the window. A redirect or a script, such as a sign-in, may take the window to another site, unless [access control](/content/Guides%20and%20Tutorials/First%20Universal%20App/universal-app-configuration#whitelisting) is on.
- When the server does not answer, the app shows `public/offline.html` and tries again every two seconds.
- With `titleBar: "overlay"`, the empty part of the top strip moves the window. The page can read its height and the width of the window buttons from the CSS variables `--catalyst-titlebar-height` and `--catalyst-titlebar-buttons-width`.
- An ad hoc signature changes with every build, so macOS asks again for the microphone, the camera and similar permissions after a rebuild. Set `mac.signingIdentity` to a certificate to keep them.
- Another Mac refuses an ad hoc app that was downloaded. For that, sign with a Developer ID certificate and notarize the `.app`; Catalyst does not notarize.

### Native plugins on a Mac

`WEBVIEW_CONFIG.plugins` turns a plugin on for every platform its `manifest.json` lists. For the Mac, add `mac` to `platforms` and a `mac` block with the keys of the `ios` one:

```json title="manifest.json"
{
  "platforms": ["android", "ios", "mac"],
  "ios": { "className": "DeviceInfoPlugin" },
  "mac": { "className": "DeviceInfoPlugin", "sources": "ios" }
}
```

- The Swift files are in the plugin's `mac/` folder. `"sources": "ios"` compiles the ones in `ios/` instead, for a plugin without UIKit. `#if canImport(UIKit)` covers a small difference.
- `dependencies`, `infoPlist`, `urlSchemes`, `entitlements` and `resources` work as for iOS. A Mac needs no `querySchemes`.
- `bridge.viewController` is the view controller of the app's window, so a sheet can be presented from it.
- The same rules decide who may call a plugin: the app's own page, not a frame in it and not another site.
- An entitlement that needs a provisioning profile, such as `keychain-access-groups`, stops an app without `mac.provisioningProfile` from opening. A Swift package that ships a dynamic framework or a resource bundle is not supported yet.

### Push on a Mac

Push needs a paid Apple Developer Program team. A free account, or no account, cannot sign an app for it. Everything else in the Mac app works without one.

1. In your [Apple account](https://developer.apple.com/account/resources), under Identifiers, register an App ID with exactly your `appId`, and turn on Push Notifications. The iOS app uses the same one, if it has the same id.
2. Under Certificates, create a Developer ID Application certificate, to hand the app out yourself. For tests on your own Mac, an Apple Development certificate does.
3. Under Profiles, create a profile of type Developer ID, or macOS App Development, for that App ID and certificate. The development type also asks for your Mac. Download it.
4. Under Keys, create a key with Apple Push Notifications service and download the `.p8` file. It belongs on your server or in Firebase, never in the app or in git.
5. Set the config:

```json title="config/config.json"
{
  "WEBVIEW_CONFIG": {
    "notifications": { "enabled": true },
    "mac": {
      "signingIdentity": "Developer ID Application: Acme (ABCDE12345)",
      "provisioningProfile": "credentials/mac/shop.provisionprofile",
      "push": "apns"
    }
  }
}
```

6. With `"push": "firebase"`, which is the default, also put `GoogleService-Info.plist` in the root of the app, as for iOS, and upload the `.p8` file in the Firebase console under Project settings, Cloud Messaging.

The build checks all of this first, and its summary names the provider or the reason push is off. A profile decides the environment: Developer ID is `production`, development is `development`.

The page is the same on every platform:

```js
const { registerForPush, pushToken, data, error } = useNotification()
// data on a Mac: { token, success: true, provider: "apns", environment: "production" }
```

What the server sends:

```bash
# Firebase: the same message as for the phones
curl https://fcm.googleapis.com/v1/projects/$PROJECT/messages:send \
  -H "Authorization: Bearer $GOOGLE_ACCESS_TOKEN" -H "Content-Type: application/json" \
  -d '{"message":{"token":"'$TOKEN'","notification":{"title":"New message","body":"Hi"},"data":{"data":"{\"chat\":12}"}}}'

# Apple: api.push.apple.com for production, api.sandbox.push.apple.com for development
curl --http2 https://api.push.apple.com/3/device/$TOKEN \
  -H "authorization: bearer $APPLE_JWT" -H "apns-topic: com.acme.shop" -H "apns-push-type: alert" \
  -d '{"aps":{"alert":{"title":"New message","body":"Hi"},"sound":"default"},"data":{"chat":12}}'
```

- `$APPLE_JWT` is signed with the `.p8` file ([how](https://developer.apple.com/documentation/usernotifications/establishing-a-token-based-connection-to-apns)). `apns-topic` is your `appId`.
- A click opens `/notification?data={"chat":12}`, also when the app was closed.
- A push without a title and body reaches the app only while it runs. It may carry a whole notification as JSON in `payload`, with buttons and a picture, which the app then shows.
- A web push server cannot send to the app: the Mac's web view has a `window.pushManager`, but macOS only lets apps with a private Apple entitlement, such as Safari, use its push service. With `"apns"` it needs one more way to send, no Firebase project, and the token stored next to its web push subscriptions.
- Call `registerForPush` at every start: a token can change.

---

## Share a test build

Every `npm run android` saves the app it installed in `build-output/android/debug/`. `<App>` is your app name, and the next run overwrites the file:

- `<App>-debug.apk` when the app loads a real host from `WEBVIEW_CONFIG.LOCAL_IP`. It works on any Android phone that can reach that host.
- `<App>-debug-devserver.apk` when the app loads this computer's dev server. It only works while that dev server runs, so it is not one to share.

These are test builds: they can be debugged and allow plain HTTP, so never upload them to a store. `build-output/` has its own `.gitignore`, so the files stay out of git.

To share a test build with someone:

1. Set `WEBVIEW_CONFIG.LOCAL_IP` to your site, for example a public staging site or one on your VPN, with `port` and `useHttps` to match.
2. Run `npm run android` (`npm run buildApp:android` in apps created before 1.2.0).
3. Send them `build-output/android/debug/<App>-debug.apk`. They open it on the phone and allow the install.

Or build the release with `npm run android:release` and share the `<App>.apk` it writes next to the AAB. That APK loads your production `url`. It will not install over a copy from Google Play, so uninstall that first.

---

## Build for release

```bash
npm run android:release
npm run ios:release
```

In apps created before 1.2.0, run `npm run buildApp:android -- --release` and `npm run buildApp:ios -- --release`.

A release build loads `WEBVIEW_CONFIG.url` and refuses a local or private host. Run in a terminal, it asks once for an app id or website that is missing or still a placeholder, and saves your answer to `config/config.json`. [Universal App Deployment](/content/Deployment/universal-app-deployment) covers signing, version numbers and CI. `buildType: "release"` in `WEBVIEW_CONFIG.android` or `WEBVIEW_CONFIG.ios` still builds a release, with a deprecation warning; use the release scripts instead and set `buildType` back to `debug` or remove it.

---

## Useful commands

```bash
# Ports forwarded to an Android device
adb reverse --list

# List all simulators
xcrun simctl list

# Shut down all simulators
xcrun simctl shutdown all

# List connected iPhones
xcrun devicectl list devices
```

---

## Important notes

- Some corporate networks block the ports an iPhone needs to reach the dev server; use the simulator or a USB Android phone there
- Ensure `WEBVIEW_CONFIG.accessControl.allowedUrls` includes every required API or asset domain when access control is enabled. For a release it must also include the app's own `url`, for example `https://shop.acme.com/*`; only debug builds add the dev server for you. See [Whitelisting](/content/Guides%20and%20Tutorials/First%20Universal%20App/universal-app-configuration#whitelisting) for the pattern rules
- The debug Android app id ends in `.debug`, so a debug and a store build can be installed side by side

For more answers, see the [FAQs](/content/faqs).
