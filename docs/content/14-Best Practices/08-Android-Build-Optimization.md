---
title: "Android Build Optimization in Catalyst"
sidebar_label: "Android Build Optimization"
description: "Preload selected static assets from device storage with buildOptimisation and cachePattern to cut first-load latency in the Android WebView."
slug: android-build-optimization
id: android-build-optimization
---

# Android Build Optimization

Android build optimization is meant to preload static assets from device storage to reduce first-load latency inside the WebView. It is a release-oriented optimisation, not a default switch to turn on everywhere. In the current version it adds the web build to the app without serving it; see [How it works today](#how-it-works-today) before you turn it on.

## Configuration

```json
{
  "WEBVIEW_CONFIG": {
    "android": {
      "buildOptimisation": true,
      "cachePattern": ["*.png", "*.jpg", "*.css", "*.js"]
    }
  }
}
```

`buildOptimisation` only applies to release builds (`npm run android:release`). Debug builds always run with it off. `cachePattern` takes an array or a comma-separated string.

## How it works today

- With `buildOptimisation` on, the release copies the whole `build/` folder, client and server output alike, into the app's assets. The AAB grows by the size of your web build.
- Until the first page has loaded, the app looks up requests for `.js`, `.css`, images and fonts in those assets. It only does this for files that do not match `cachePattern`, and it looks for them at `build/public/<file name>`. Current web builds write client files to `build/client/assets/`, so the lookup finds nothing and the request goes to the network.
- `cachePattern` does not choose what goes into the app. It chooses which responses the runtime cache keeps; see [Cache Management](/content/Guides%20and%20Tutorials/First%20Universal%20App/Cache-Management).

So, for now, `buildOptimisation` makes the AAB larger without making startup faster. Leave it off and use `cachePattern` for runtime caching.

## When To Use It

Once bundled assets are served, enable it when:

- startup time is materially affected by repeated loading of JS, CSS, or image assets
- the app has a stable release asset set
- you can measure startup before and after the change

Avoid treating it as a blanket performance feature for development or for fast-changing assets.

## Asset Selection

`cachePattern` should target high-value static resources only, for example:

- `*.js`
- `*.css`
- `*.png`
- `*.jpg`

Be conservative. Caching low-value assets fills the runtime cache (100 MB by default) and can make debugging harder.

## Release Checklist

- set `WEBVIEW_CONFIG.url` to the production address
- back up the upload key with `npx catalyst credentials:export android`; the same value is the `CATALYST_ANDROID_CREDENTIALS` CI secret
- with `buildOptimisation` on, run `catalyst build` before the Android release build (`npm run android:release`)
- check the AAB size after turning `buildOptimisation` on
- test cold start performance on a real device, not just an emulator

## Measurement Guidance

- compare cold start time before and after enabling `buildOptimisation`
- compare final AAB size before and after enabling `buildOptimisation`
- watch for regressions in stale asset behavior after releases

## Common Mistakes

- enabling it in debug flows and expecting HMR-friendly behavior
- expecting `cachePattern` to decide what is packaged into the AAB
- leaving the upload key and its backup as a late-stage release task
- assuming release build success without validating the signed AAB on device

## Recommendations

- Keep it off until you have measured a startup gain on a real device.
- Cache only high-impact static assets with `cachePattern`.
- Validate AAB size impact.
- Track startup metrics before and after enabling it.
