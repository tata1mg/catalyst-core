---
title: "Custom Native Plugins for iOS & Android"
sidebar_label: "Custom Native Plugins"
description: "Extend Catalyst's Android and iOS WebView shells using CatalystPlugin, PluginBridge, manifest.json, window.CatalystPlugins, and the catalyst plugin CLI."
slug: custom-native-plugins
id: custom-native-plugins
---

# Custom Native Plugins for iOS & Android

When your app needs a native SDK or hardware API beyond the built-in `catalyst-core/hooks` suite, Catalyst lets you compose internal native plugins directly into the Android and iOS shells without ejecting.

## Architecture Overview

| Layer | Component | Purpose |
| --- | --- | --- |
| **Plugin definition** | `manifest.json` | Declares plugin metadata, config key (`WEBVIEW_CONFIG.plugins.<key>`), and Android/iOS sources |
| **Native implementation** | `CatalystPlugin` | Kotlin / Swift class implementing plugin commands and lifecycle hooks |
| **Native dispatcher** | `PluginBridge` | Routes JSON calls from the WebView to enabled plugins (enforcing origin gates) |
| **JavaScript surface** | `window.CatalystPlugins` | Exposes enabled plugins to your React web code |
| **Configuration CLI** | `catalyst plugin` / `plugins` | Interactive TUI to toggle plugins in `config/config.json` |

## Managing Enabled Plugins

Run the interactive plugin manager from your project root:

```bash
npx catalyst plugin
```

Keyboard controls: `up`/`down` move, `space`/`enter` toggle, `a` enable all, `n` disable all, `s` save (writes `WEBVIEW_CONFIG.plugins` and removes stale keys), `q` exit without saving. In non-TTY environments (such as CI), it prints the current state cleanly without editing `config/config.json`.

```json title="config/config.json"
{
  "WEBVIEW_CONFIG": {
    "plugins": {
      "myPlugin": true
    }
  }
}
```

## Security & Origin Gating

Plugin bridge calls on both Android and iOS honor `WEBVIEW_CONFIG.accessControl.allowedUrls` origin-prefix entries (for example `"https://shop.acme.com/*"`) alongside the app's own origin. Substring, suffix, and wildcard-host patterns are ignored by the native capability gate.

## Calling a Plugin from React

Guard access to `window.CatalystPlugins` so server-side renders and plain browsers degrade safely:

```javascript
export async function invokeCustomPlugin(pluginName, method, payload) {
  if (typeof window === "undefined") return null;
  const plugin = window.CatalystPlugins?.[pluginName];
  if (!plugin || typeof plugin[method] !== "function") {
    return null;
  }
  return plugin[method](payload);
}
```

## Related Docs

- [CLI Reference (`catalyst plugin`)](/content/cli-reference)
- [Configuration API (`WEBVIEW_CONFIG.plugins`)](/content/11-API%20Reference/02-Configuration.mdx)
- [Mobile WebView Security](/content/Guides%20and%20Tutorials/mobile-webview-security)
