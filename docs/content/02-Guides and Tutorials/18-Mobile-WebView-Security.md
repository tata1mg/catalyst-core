---
title: "Mobile WebView Security: Root & Frida"
sidebar_label: "Mobile WebView Security"
description: "Harden Catalyst Android and iOS WebView shells with built-in RootBeer root detection, Frida and emulator checks, allowBackup=false, and FLAG_SECURE."
slug: mobile-webview-security
id: mobile-webview-security
---

# Mobile WebView Security: Root & Frida

Catalyst's Android and iOS shells ship built-in runtime defenses so teams do not have to assemble third-party tampering plugins by hand.

## Android Runtime Checks (`SecurityCheckManager`)

In release builds, Catalyst runs three checks on launch:

- **Root detection:** Powered by **RootBeer (`0.1.2`)**.
- **Dynamic instrumentation:** **`FridaDetector`** checks for common Frida hooks and artifacts.
- **Emulator detection:** **`EmulatorDetector`** detects virtualized release devices.

By default (`"default"` mode), failing checks show a native **Security Alert** dialog instead of opening the WebView. The manifest also sets **`allowBackup="false"`** to prevent ADB extraction of app data.

### Configuring `WEBVIEW_CONFIG.android.security.mode`

```json title="config/config.json"
{
  "WEBVIEW_CONFIG": {
    "android": {
      "security": {
        "mode": "default"
      }
    }
  }
}
```

| Mode | Behavior |
| --- | --- |
| `"default"` | Blocks the app with a Security Alert on rooted devices, Frida instrumentation, or emulators in release builds |
| `"custom"` | Skips the blocking dialog and exposes results through `WebBridge.getDeviceInfo()` (`data.security`) so your app decides how to respond |

> Remove `"custom"` before publishing to Google Play if you want Catalyst's default blocking behavior.

## Screen Capture & Web Data Protection (`useDataProtection`)

```jsx
import { useDataProtection } from "catalyst-core/hooks";

export function SensitiveScreen({ children }) {
  const { setScreenSecure, clearWebData } = useDataProtection();

  return (
    <div>
      <button onClick={() => setScreenSecure(true)}>Protect Screen</button>
      <button onClick={() => clearWebData()}>Wipe App Data</button>
      {children}
    </div>
  );
}
```

- **Android:** `setScreenSecure(true)` sets `FLAG_SECURE`, blocking screenshots, screen recordings, and app-switcher previews.
- **iOS:** OS screenshot prevention is not supported; `setScreenSecure(true)` obscures the app-switcher snapshot only.
- **Web fallback:** Renders a blackout overlay when `document.hidden` fires on `visibilitychange`.

## WebView Origin Allowlisting (`accessControl`)

Always use explicit origin-prefix rules (`https://shop.acme.com/*`) rather than substring wildcards (`*.acme.com*`), which also match lookalike hosts. Explicit origin prefixes also gate native plugin bridge calls, camera capture, and microphone commands on iOS and Android.

## Related Docs

- [Security Best Practices](/content/Best%20Practices/security)
- [Device & Platform Hooks](/content/API%20Reference/Hooks/device-and-platform-hooks)
- [Configuration API (`WEBVIEW_CONFIG`)](/content/11-API%20Reference/02-Configuration.mdx)
