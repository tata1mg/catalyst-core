---
title: "Android Build Optimization in Catalyst"
sidebar_label: "Android Build Optimization"
description: "Bundle production build/ assets into Android releases with buildOptimisation to speed up initial startup before the first page finishes loading."
slug: android-build-optimization
id: android-build-optimization
---

# Android Build Optimization

Android build optimization copies your compiled `build/` web assets into the Android release package (`assets/build/`) so initial static resource requests before `isInitialPageLoaded` can load from device storage instead of the network. It is release-only (forced off in debug builds).

## Configuration

```json
{
  "WEBVIEW_CONFIG": {
    "android": {
      "buildOptimisation": true,
      "cachePattern": "*.woff2"
    }
  }
}
```

Run `catalyst build` before `npm run android:release` so `build/` is up to date.

## How `buildOptimisation` and `cachePattern` Interact

- **`buildOptimisation: true`** copies everything in `build/` (excluding `route-manifest.json.gz` and `route-manifest.json.br`) into the Android assets folder regardless of `cachePattern`. It affects **package size (AAB/APK)**, not `cachePattern`.
- **`cachePattern`** controls runtime HTTP disk/memory caching in `WebCacheManager`. Any static asset URL matching `cachePattern` is intentionally skipped by bundled asset preloading during initial load and routed through the runtime cache instead.
- Do not repeat all `*.js`/`*.css` assets in `cachePattern` if you expect them to load from the bundled `assets/build/` directory on startup.

## When To Use It

Enable it when:

- startup latency is dominated by initial `build/` JS/CSS/media downloads before first paint
- your native release tracks your deployed web build closely
- you can measure cold start and AAB/APK size before and after enabling `buildOptimisation`

Avoid treating it as a blanket feature for rapidly changing web deployments where bundled assets would frequently go stale.

## Release Checklist

- set `WEBVIEW_CONFIG.url` to the production address
- back up the upload key with `npx catalyst credentials:export android`; the same value is the `CATALYST_ANDROID_CREDENTIALS` CI secret
- run `catalyst build` before the Android release build (`npm run android:release`)
- compare final AAB size with `buildOptimisation` enabled vs disabled
- test cold start performance on a real device, not just an emulator

## Common Mistakes

- expecting `buildOptimisation` to run in debug builds (debug Gradle builds force it to `false` so HMR continues to work)
- matching bundled JS/CSS patterns in `cachePattern`, which causes `CustomWebview` to bypass bundled assets in favor of `WebCacheManager`
- forgetting to run `catalyst build` before `npm run android:release`
- leaving the upload key and its backup as a late-stage release task
