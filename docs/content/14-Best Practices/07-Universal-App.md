---
title: "Universal App Best Practices"
sidebar_label: "Universal App"
description: "Keep Catalyst universal apps maintainable: complete WEBVIEW_CONFIG, aligned environments, access control, graceful fallbacks and an offline page."
slug: universal-app
id: universal-app-best-practices
---

# Universal App

Universal apps are easiest to maintain when the web app remains the source of truth and native behavior is added only where it materially improves the product. The biggest failures in Catalyst universal apps usually come from config drift, over-broad permissions, or weak offline and error handling.

## Configuration Discipline

- Keep `WEBVIEW_CONFIG` complete and explicit.
- Keep `LOCAL_IP` as `localhost` and put the production address in `url`; debug builds reach the dev server on their own.
- Keep web and native environment targets aligned so the app does not point to different APIs by platform.
- Treat `accessControl.allowedUrls` as a release checklist, not a casual config detail. A release needs the app's own `url` in the list, and patterns follow the [whitelisting rules](/content/Guides%20and%20Tutorials/First%20Universal%20App/universal-app-configuration#whitelisting): `*.example.com` alone does not allow `https://api.example.com/v1`.

## Design For Fallbacks

- Every native capability should fail gracefully on both web and mobile.
- If a hook depends on `WebBridge`, provide a browser or no-op fallback where possible.
- Add `public/offline.html` so the native shell has a meaningful offline experience instead of a blank screen.
- Keep startup payload small so the WebView becomes interactive quickly.

## Route And Data Parity

- Validate deep links and route handling on web, Android, and iOS.
- Keep route-level data logic shared unless a platform genuinely needs different behavior.
- Ensure API domains used by the app are whitelisted. On Android a request to a host that is not listed gets an empty response.

## Permission And Release Hygiene

- request only the native permissions the feature actually needs
- review camera, files, and notifications before each release
- set `appId` early, create the Android upload key with the first release build, and back up `credentials/` right away
- test both debug and release behavior because caching and signing flows differ

## Observability

- tag startup, bridge, and hook errors by platform
- measure startup time before and after enabling native caching features
- monitor offline recovery and cache hit behavior on real devices

## Related Docs

- [Universal App Deployment](/content/08-Deployment/02-Universal-App-Deployment.md)
- [Configuration API](/content/11-API%20Reference/02-Configuration.mdx)
