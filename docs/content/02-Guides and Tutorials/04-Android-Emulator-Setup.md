---
title: "Android Emulator Setup: SDK, API 36 & CLI"
sidebar_label: "Android Emulator Setup"
description: "Install the Android SDK, accept licenses with sdkmanager, create an API 36 emulator, and run Catalyst Android apps from the CLI without Android Studio."
slug: android-emulator-setup
id: android-emulator-setup
---

# Android Emulator Setup

`npm run android` sets up what an Android build needs by itself: a JDK, the Android SDK packages and an emulator. Android Studio is not required. If you already have it, Catalyst reuses its SDK, its bundled JDK and your existing emulators.

---

## Prerequisites

- macOS, Linux or Windows
- About 10 GB of free disk space for the SDK and a system image
- Homebrew on macOS if you have no JDK yet. On Linux, install a JDK 17 or 21 package (for example `openjdk-17-jdk`) yourself. On Windows, Android Studio's bundled JDK is enough; without Android Studio, install one with `winget install Microsoft.OpenJDK.17`

---

## What gets installed

Every `npm run android` and `npm run android:release` checks the toolchain and installs only what is missing. Each install asks first; press Enter to accept the default answer.

1. Java. Catalyst looks for JDK 17 to 23 in `JAVA_HOME`, then `/usr/libexec/java_home` on macOS, then the runtime bundled with Android Studio, then (on Linux and Windows) the `java` on your `PATH`, and prefers 21, then 17. A JDK 24 or newer is skipped, because Gradle 8.13 cannot run on it. On macOS with none found, it offers to run `brew install --cask zulu@17`. Your shell profile is never edited; the JDK is passed to Gradle and the SDK tools directly.
2. Android SDK. It uses `WEBVIEW_CONFIG.android.sdkPath`, then `ANDROID_HOME`, then `ANDROID_SDK_ROOT`, then `~/Library/Android/sdk` (macOS), `%LOCALAPPDATA%\Android\Sdk` (Windows) or `~/Android/Sdk` (Linux). It never asks for a path and never writes one to `config/config.json`. When packages are missing it downloads the Android command-line tools, checks them against their published SHA-256, and installs `platform-tools`, `platforms;android-36` and `build-tools;36.0.0`, plus `emulator` when the app runs on one.
3. Licences. The first install shows the Android SDK licences for you to review and accept.
4. Emulator. An existing emulator is reused: `android.emulatorName` when it is set, else the one you used last, else `catalyst-api36`, else the first one found. With none, Catalyst installs the API 36 Google APIs system image for your CPU (arm64 on Apple silicon, x86_64 elsewhere, about 1.5 GB) and creates `catalyst-api36` with a Pixel 7 profile.

A release build or a run on a connected phone skips the emulator and its system image.

---

## Without a terminal

In CI, or when an agent runs the command, nothing is asked. A step that needs an answer fails at once with [NATIVE-005](/errors/NATIVE/NATIVE-005), and the message names the flag that answers it:

```bash
npx catalyst buildApp:android --yes --accept-licenses
```

- `--yes` allows the downloads and installs: the JDK through Homebrew, the SDK packages and the emulator.
- `--accept-licenses` accepts the Android SDK licences.

Commands also run without prompts when the `CI` environment variable is set. A declined install fails with [ANDROID-008](/errors/ANDROID/ANDROID-008), and a missing JDK with [ANDROID-007](/errors/ANDROID/ANDROID-007).

---

## Set up a machine ahead of time

```bash
npx catalyst setupEmulator:android
```

`setupEmulator:android` runs the same checks and installs, then starts the emulator. It changes nothing in the app: it does not write `config/config.json` and does not start the dev server. It takes `--yes` and `--accept-licenses` as well. You only need it to prepare a machine before the first build.

---

## Configuration

All of these are optional:

```json
{
  "WEBVIEW_CONFIG": {
    "android": {
      "emulatorName": "Pixel_8_API_36",
      "sdkPath": "~/Android/Sdk"
    }
  }
}
```

| Property | Description |
|----------|-------------|
| `emulatorName` | Emulator (AVD) to use. If it does not exist, Catalyst warns and uses another one, or creates `catalyst-api36` |
| `sdkPath` | Android SDK location, when it is not in one of the places above |

### Windows

The SDK is usually at `C:\Users\yourname\AppData\Local\Android\Sdk`. In `config.json`, double the backslashes or use forward slashes:

```json
{
  "WEBVIEW_CONFIG": {
    "android": {
      "sdkPath": "C:/Users/yourname/AppData/Local/Android/Sdk"
    }
  }
}
```

The emulator needs the Windows Hypervisor Platform. If it does not start, run `emulator -accel-check` from the SDK's `emulator` folder. It reports what is missing.

Gradle writes long paths under `node_modules`. If a build fails with a path that is too long, move the app closer to the root of the drive, for example `C:\dev\my-app`, or [enable long paths in Windows](https://learn.microsoft.com/en-us/windows/win32/fileio/maximum-file-path-limitation#enable-long-paths-in-windows-10-version-1607-and-later).

---

## Run the app

```bash
npm run android
```

This starts the dev server if it is not already running, boots the emulator if needed, then installs and opens the app. [Running Universal Apps](/content/Guides%20and%20Tutorials/First%20Universal%20App/RunUniversalApp) covers connected phones and how the app reaches the dev server.

To set the app icon, replace `public/icon.png` with a square PNG of at least 1024x1024 pixels. Per-density icons in `public/android/appIcons` take precedence when present.

---

## Useful SDK and emulator commands

If you need to accept licenses, install API 36 packages manually, or verify an emulator or device:

```bash
# Review and accept pending Android SDK licenses
sdkmanager --licenses

# Install the API 36 SDK packages Catalyst targets
sdkmanager "platform-tools" "platforms;android-36" "build-tools;36.0.0" "emulator"

# List available Android Virtual Devices (AVDs)
emulator -list-avds

# Check connected phones and running emulators
adb devices
```

Setting up Google Sign-In or FCM push notifications on Android (including `~/.android/debug.keystore` SHA-1 fingerprints and `google-services.json`)? See [Android Google Sign-In & Push Setup](/content/Guides%20and%20Tutorials/android-google-sign-in-and-push).

---

## Troubleshooting

| Issue | Solution |
|-------|----------|
| [ANDROID-007](/errors/ANDROID/ANDROID-007) No JDK 17 to 23 found | Install JDK 17 or 21 (`brew install --cask zulu@17` or `openjdk-17-jdk`) and set `JAVA_HOME`, or run again in a terminal or with `--yes` |
| [ANDROID-008](/errors/ANDROID/ANDROID-008) Android SDK setup was declined | Run again and answer yes, or pass `--yes` and `--accept-licenses` |
| [ANDROID-009](/errors/ANDROID/ANDROID-009) Command-line tools did not install | Check your network or proxy, then retry |
| [ANDROID-011](/errors/ANDROID/ANDROID-011) No Android phone connected | Turn on USB debugging, accept the prompt on the phone and check `adb devices`, or drop `--device` |
| SDK licenses not accepted | Run `sdkmanager --licenses`, or pass `--accept-licenses` to `npx catalyst buildApp:android` |
| Slow first boot | The first boot of a new emulator takes a few minutes |
