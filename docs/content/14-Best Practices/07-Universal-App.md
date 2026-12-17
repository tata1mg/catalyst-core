---
title: "Universal App Best Practices"
sidebar_label: "Universal App"
description: "Best practices for Catalyst universal apps: WEBVIEW_CONFIG discipline, webFallback patterns, offline.html, permissions, and release hygiene."
slug: universal-app-best-practices
id: universal-app-best-practices
---

# Universal App Best Practices

Universal apps are easiest to maintain when the web application stays the single source of truth and native capabilities layer cleanly on top. Most production issues come from config drift, missing web fallbacks, or overly broad URL allowlists.

## Configuration Discipline

- Set `WEBVIEW_CONFIG.appId`, `WEBVIEW_CONFIG.appName`, and `WEBVIEW_CONFIG.url` (HTTPS origin only on port `443`) cleanly in `config/config.json`; keep `LOCAL_IP` as `"localhost"` for local development (`buildApp` resolves the dev server automatically).
- Keep `accessControl.allowedUrls` explicit using Catalyst's prefix patterns (`"https://www.yourdomain.com/*"`, `"https://api.example.com/*"`, `"http://localhost:*"`) — avoid `*domain*` substring rules (which also match attacker hosts like `https://api.yourdomain.com.attacker.invalid/`) and middle wildcards (not expanded).
- Treat signing credentials strictly outside git in `credentials/android/` and `credentials/ios/` (never store keystore passwords in `config.json`).

## Design For Fallbacks (`webFallback` & `isNative`)

Hooks such as `useCamera`, `useFilePicker`, `useHapticFeedback`, `useDataProtection`, `useVideoStream`, `useDeviceInfo`, `useNetworkStatus`, and `useSafeArea` ship built-in web fallbacks (`Web = Yes` or `Partial`). Explicitly check `isNative` or toggle `{ webFallback: false }` when a control makes sense only inside the native shell:

```jsx
import { useHapticFeedback, useIntent } from "catalyst-core/hooks";

export function NativeAwareAction({ documentUrl }) {
  const { medium, isSupported } = useHapticFeedback({ webFallback: true });
  const { openFile, isNative } = useIntent();

  const handleOpen = () => {
    if (isSupported) medium();
    if (isNative) openFile(documentUrl, "application/pdf");
  };

  if (!isNative) {
    return <a href={documentUrl} target="_blank" rel="noreferrer">Open PDF</a>;
  }

  return <button onClick={handleOpen}>Open in App</button>;
}
```

- Ship a lightweight self-contained `public/offline.html` with a `catalyst://retry` control so offline launches stay responsive instead of showing a blank WebView error page.

## Security & Privacy Review

- Enable `WEBVIEW_CONFIG.location.enabled` only if your app calls `navigator.geolocation`.
- Remember that from `1.3.3`, camera and microphone permissions are declared automatically for WebRTC/recording, and test physical iPhone `getUserMedia` over an HTTPS origin (`http://` dev URLs leave `navigator.mediaDevices` undefined).
- On sign-out flows in native builds, invalidate your backend session first, then call `useDataProtection().clearWebData()` to wipe WebView cookies/storage alongside Catalyst's native asset cache and offline route snapshots (`OfflineCacheService.clearAll()` does not cancel in-flight snapshot writes and iOS cache deletion runs asynchronously on its barrier queue, so avoid enabling `offline: true` on authenticated routes).

## Related Docs

- [Universal App Introduction](/content/02-Guides%20and%20Tutorials/02-First%20Universal%20App/01-Introduction.md)
- [Universal App Deployment](/content/08-Deployment/02-Universal-App-Deployment.md)
- [Configuration API](/content/11-API%20Reference/02-Configuration.mdx)
