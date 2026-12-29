---
title: "Catalyst Hooks API Overview"
sidebar_label: "Hooks Overview"
description: "Overview of Catalyst route and universal hooks, platform matrix, webFallback behavior, CatalystError contract, aliases, and legacy #anchor index."
slug: /API Reference/hooks
id: hooks
---

# Hooks Overview

Catalyst hooks fall into three import groups:

- **Route & router-context hooks** (`useRouterData`, `useCurrentRouteData`, `useRouterState`) exported from `"catalyst-core"`
- **Native / universal bridge hooks and helpers** exported from `"catalyst-core/hooks"`
- **Direct WebBridge device info** (`WebBridge.getDeviceInfo()`) exported from `"catalyst-core/WebBridge"`

Loading `catalyst-core/hooks` in the browser attaches the native bridge (`window.WebBridge`), so an app does not need to call `WebBridge.init()` before using a hook. `WebBridge.init()` from `catalyst-core/WebBridge` still works and is optional; call it when you want its return value, `{ bridge, platform, getDeviceInfo }`.

Standard React Router hooks (`useNavigate`, `useParams`, `useLocation`) are re-exported by your `react-router` peer dependency (`^7.18.2`).

## Family Pages

| Family | Exports Covered | Guide |
|--------|-----------------|-------|
| Route Hooks | `useRouterData`, `useCurrentRouteData`, `useRouterState` (and link to `useTool`) | [Route Hooks](/content/11-API%20Reference/01-Hooks/01-Route-Hooks.md) |
| Media & Files Hooks | `useCamera`, `useCameraPermission`, `requestCameraPermission`, `useVideoStream`, `useFilePicker`, `useMicrophone`, `useSpeechRecognition`, `requestMicrophonePermission` | [Media and Files Hooks](/content/11-API%20Reference/01-Hooks/02-Media-and-Files-Hooks.md) |
| Device & Platform Hooks | `useDeviceInfo`, `WebBridge.getDeviceInfo`, `useNetworkStatus`, `useSafeArea`, `useHapticFeedback`, `requestHapticFeedback`, `useNativeTransition`, `useDataProtection` | [Device and Platform Hooks](/content/11-API%20Reference/01-Hooks/03-Device-and-Platform-Hooks.md) |
| Notifications, Sign-In & Intent | `useNotification`, `useNotificationPermission`, `requestNotificationPermission`, `useGoogleSignIn`, `useIntent` | [Notifications, Auth, and Intent Hooks](/content/11-API%20Reference/01-Hooks/04-Notifications-Auth-and-Intent-Hooks.md) |
| AI Hooks | `useAI`, `useVision`, `useTranscribe`, `useAgent`, `usePipeline`, `useImageGen`, `useSpeech`, `useLiveTranscribe`, `requestImage`, `requestSpeech` | [AI Hooks](/content/11-API%20Reference/01-Hooks/05-AI-Hooks.md) |

## Platform Support Matrix

| Hook / Helper | Package | Web | iOS | Android |
|---------------|---------|-----|-----|---------|
| `useRouterData` | `catalyst-core` | Yes | Yes | Yes |
| `useCurrentRouteData` | `catalyst-core` | Yes | Yes | Yes |
| `useRouterState` | `catalyst-core` | Yes | Yes | Yes |
| `useCamera` | `catalyst-core/hooks` | Partial | Yes | Yes |
| `useCameraPermission` | `catalyst-core/hooks` | Partial | Yes | Yes |
| `requestCameraPermission` | `catalyst-core/hooks` | No | Yes | Yes |
| `useVideoStream` | `catalyst-core/hooks` | Partial | Yes | Yes |
| `useFilePicker` | `catalyst-core/hooks` | Partial | Yes | Yes |
| `useDeviceInfo` | `catalyst-core/hooks` | Yes | Yes | Yes |
| `WebBridge.getDeviceInfo` | `catalyst-core/WebBridge` | Yes | Yes | Yes |
| `useNetworkStatus` | `catalyst-core/hooks` | Yes | Yes | Yes |
| `useSafeArea` | `catalyst-core/hooks` | Yes | Yes | Yes |
| `useHapticFeedback` | `catalyst-core/hooks` | Partial | Yes | Yes |
| `requestHapticFeedback` | `catalyst-core/hooks` | No | Yes | Yes |
| `useNativeTransition` | `catalyst-core/hooks` | Yes | Yes | Yes |
| `useDataProtection` | `catalyst-core/hooks` | Partial | Yes | Yes |
| `useNotification` | `catalyst-core/hooks` | No | Yes | Yes |
| `useNotificationPermission` | `catalyst-core/hooks` | No | Yes | Yes |
| `requestNotificationPermission` | `catalyst-core/hooks` | No | Yes | Yes |
| `useGoogleSignIn` | `catalyst-core/hooks` | No | Yes | Yes |
| `useIntent` | `catalyst-core/hooks` | No | Yes | Yes |
| `useMicrophone` | `catalyst-core/hooks` | Partial | Yes | Yes |
| `useSpeechRecognition` | `catalyst-core/hooks` | No | Yes | Yes |
| `requestMicrophonePermission` | `catalyst-core/hooks` | No | Yes | Yes |
| `useAI` | `catalyst-core/hooks` | Partial | Yes | Yes |
| `useVision` | `catalyst-core/hooks` | Partial | Yes | Yes |
| `useTranscribe` | `catalyst-core/hooks` | Partial | Yes | Yes |
| `useAgent` | `catalyst-core/hooks` | Partial | Yes | Yes |
| `usePipeline` | `catalyst-core/hooks` | Partial | Yes | Yes |

`Partial` indicates browser fallback behavior that differs from native hardware or has browser API caveats (for example `<input type="file">` capture, `navigator.vibrate`, visibility-change blackout, or browser `getUserMedia` secure-context rules).

### Requirements and fallbacks

What each hook needs, what you get when it is missing, and what it falls back to. Loading `catalyst-core/hooks` attaches `WebBridge` automatically; hooks marked "renders" never throw when the native bridge is absent and report `isNative: false` / `isWeb: true`.

| Hook | Needs | Without it | Web fallback |
|------|-------|------------|--------------|
| `useCamera`, `useCameraPermission` | Native bridge for the native camera | Renders; `isWeb: true`, native calls dispatch nothing | Browser capture where supported (`Partial`) |
| `useFilePicker` | Native bridge for the native picker | Renders; `isWeb: true` | Hidden file input; `fileSrc` is an object URL |
| `useHapticFeedback` | Native bridge | Renders; `isAvailable: false`; `execute` rejects `Native bridge not available` | None |
| `useIntent`, `useGoogleSignIn` | Native shell and `WebBridge` | Renders (`isWeb: true`); native calls fail if shell is absent | None |
| `useNotification`, `useNotificationPermission` | Native shell and `WebBridge` | Renders (`isWeb: true`); native calls fail if shell is absent | None |
| `useNetworkStatus` | Nothing (native adds the network type) | Renders; uses the browser's online state | Browser online state |
| `useDeviceInfo` | Nothing (native adds device details) | Renders; `isWeb: true` | Browser-derived info, can be turned off with `setWebFallback` |
| `useDataProtection` | Native bridge | Renders; calls do nothing on web | None |
| `useSafeArea` | Native bridge with edge-to-edge on | Renders; insets are `0` | `0` insets |
| `useVideoStream` | Native bridge for native preview | Renders; `isWeb: true` | Browser camera stream (`mediaStream`) |
| `useNativeTransition` | A router (`<Router>`) | Throws if there is no router | Plain navigation |
| `useMicrophone` | Microphone permission; the native shell adds the permission prompt | Renders; `supported: false` when the browser cannot record | Browser `getUserMedia` |
| `useSpeechRecognition` | The native app | Renders; `supported: false` | None |
| `useAI`, `useVision`, `useTranscribe`, `useAgent` | `catalyst-ai` | `error` is a registry error with code `AI-010` that says `npm install catalyst-ai`. `generate` resolves `{ output: "", error }` and `run` resolves an error result with it; `scan` and `transcribe` resolve `null` and the hook's `error` holds it | Depends on the provider: see [Choosing a Hook](/content/Catalyst%20AI/choosing-a-hook) |
| `useImageGen`, `useSpeech`, `useLiveTranscribe` | `catalyst-ai` | `error` is a plain string that says `npm install catalyst-ai`; `generate` / `speak` resolve with that string in `error` | Depends on the provider |
| `requestImage`, `requestSpeech` | `catalyst-ai` | The call rejects with the `AI-010` error | None |

A missing requirement is either a documented throw (the rows above that throw) or an `error` value with a message that says what to do.

## Shared Hook Contract & Categories

Universal bridge hooks follow three structural categories (`src/native/bridge/useBaseHook.ts`):

1. **Single-action hooks**: expose canonical `data`, `loading`, `error`, `progress`, `isWeb`, `isNative`, `clear`, `clearError`, plus `execute` and one semantic alias:
   - `useCamera` (`takePhoto`)
   - `useFilePicker` (`pickFile`)
   - `useIntent` (`openFile`)
   - `useGoogleSignIn` (`signIn`)
   - `useHapticFeedback` (`trigger`, `triggerHaptic`, plus feedback shortcuts)
   - `useCameraPermission` (`request`)
2. **Multi-action hooks**: expose named operation functions instead of `execute`:
   - `useNotification` (`scheduleLocal`, `cancelLocal`, `registerForPush`, `updateBadge`, `subscribeToTopic`, `unsubscribeFromTopic`, `getSubscribedTopics`, `requestPermission`)
   - `useVideoStream` (`start`, `stop`, `sendCommand`, `flip`)
   - `useDataProtection` (`setScreenSecure`, `clearWebData`)
   - `useNativeTransition` (`navigate`, `cancelTransition`)
3. **Read-only state hooks**: `useDeviceInfo`, `useNetworkStatus`, and `useSafeArea` return ambient device state with no action functions.

## Web Fallback Opt-Out (`{ webFallback }`)

Hooks with a browser implementation (`useCamera`, `useCameraPermission`, `useVideoStream`, `useFilePicker`, `useDeviceInfo`, `useNetworkStatus`, `useSafeArea`, `useHapticFeedback`, `useDataProtection`) accept `{ webFallback?: boolean }` (`true` by default on web) and return three control fields:

- `webFallbackActive`: `true` when running on web with fallback enabled.
- `webFallbackDisabled`: `true` when running on web with fallback turned off (`{ webFallback: false }` or `setWebFallback(false)`).
- `setWebFallback(enabled)`: imperatively enable or disable fallback behavior on web.

```javascript
import { useHapticFeedback } from "catalyst-core/hooks";

function NativeOnlyHaptics() {
  const { medium, webFallbackDisabled } = useHapticFeedback({ webFallback: false });
  return <button onClick={medium} disabled={webFallbackDisabled}>Tap</button>;
}
```

## Error Contract (`CatalystError`)

Most native bridge hooks return a `CatalystError` object (`code`, `category`, `message`, `details`, `suggestedAction`, `docUrl`, `cause`) in `error`. Three exceptions exist until Catalyst `2.0`:

- `useDeviceInfo` and `useNetworkStatus` expose `error` as `string | null`.
- `useNativeTransition` and `useSafeArea` omit `error` (transitions fall back cleanly; insets default to numeric `0`).
- `useAI` delegates its return and error shape to the optional `catalyst-ai` package.

## Aliases and Deprecations

Prefer canonical keys (`data`, `loading`, `execute`, `clear`) in new code; deprecated aliases remain until `2.0`:

| Deprecated Alias | Canonical Key | Hooks |
|------------------|---------------|-------|
| `isLoading` | `loading` | `useCamera`, `useFilePicker`, `useIntent`, `useCameraPermission`, `useNotificationPermission` |
| `transitioning` | `loading` | `useNativeTransition` |
| `deviceInfo` | `data` | `useDeviceInfo` |
| `permission` | `data` | `useCameraPermission`, `useNotificationPermission` |
| `request` | `execute` | `useCameraPermission` |
| `photo` / `clearPhoto` | `data` / `clear` | `useCamera` |
| `clearFile` | `clear` | `useFilePicker` |
| `reset` | `clear` | `useIntent` |
| `execute` / `schedule` | `scheduleLocal` | `useNotification` (kept frozen for compatibility only) |

## Legacy Anchor Jump Index

Links targeting earlier `#hookName` fragments on `/content/API Reference/hooks` map to the new family pages below:

- <span id="userouterdata"></span>[`#useRouterData`](/content/11-API%20Reference/01-Hooks/01-Route-Hooks.md#userouterdata)
- <span id="usecurrentroutedata"></span>[`#useCurrentRouteData`](/content/11-API%20Reference/01-Hooks/01-Route-Hooks.md#usecurrentroutedata)
- <span id="userouterstate"></span>[`#useRouterState`](/content/11-API%20Reference/01-Hooks/01-Route-Hooks.md#userouterstate)
- <span id="getdeviceinfo"></span>[`#getDeviceInfo`](/content/11-API%20Reference/01-Hooks/03-Device-and-Platform-Hooks.md#getdeviceinfo)
- <span id="usecamera"></span>[`#useCamera`](/content/11-API%20Reference/01-Hooks/02-Media-and-Files-Hooks.md#usecamera)
- <span id="usecamerapermission"></span>[`#useCameraPermission`](/content/11-API%20Reference/01-Hooks/02-Media-and-Files-Hooks.md#usecamerapermission)
- <span id="requestcamerapermission"></span>[`#requestCameraPermission`](/content/11-API%20Reference/01-Hooks/02-Media-and-Files-Hooks.md#requestcamerapermission)
- <span id="usevideostream"></span>[`#useVideoStream`](/content/11-API%20Reference/01-Hooks/02-Media-and-Files-Hooks.md#usevideostream)
- <span id="usefilepicker"></span>[`#useFilePicker`](/content/11-API%20Reference/01-Hooks/02-Media-and-Files-Hooks.md#usefilepicker)
- <span id="usedeviceinfo"></span>[`#useDeviceInfo`](/content/11-API%20Reference/01-Hooks/03-Device-and-Platform-Hooks.md#usedeviceinfo)
- <span id="usenetworkstatus"></span>[`#useNetworkStatus`](/content/11-API%20Reference/01-Hooks/03-Device-and-Platform-Hooks.md#usenetworkstatus)
- <span id="usesafearea"></span>[`#useSafeArea`](/content/11-API%20Reference/01-Hooks/03-Device-and-Platform-Hooks.md#usesafearea)
- <span id="usehapticfeedback"></span>[`#useHapticFeedback`](/content/11-API%20Reference/01-Hooks/03-Device-and-Platform-Hooks.md#usehapticfeedback)
- <span id="requesthapticfeedback"></span>[`#requestHapticFeedback`](/content/11-API%20Reference/01-Hooks/03-Device-and-Platform-Hooks.md#requesthapticfeedback)
- <span id="usenativetransition"></span>[`#useNativeTransition`](/content/11-API%20Reference/01-Hooks/03-Device-and-Platform-Hooks.md#usenativetransition)
- <span id="usedataprotection"></span>[`#useDataProtection`](/content/11-API%20Reference/01-Hooks/03-Device-and-Platform-Hooks.md#usedataprotection)
- <span id="usenotification"></span>[`#useNotification`](/content/11-API%20Reference/01-Hooks/04-Notifications-Auth-and-Intent-Hooks.md#usenotification)
- <span id="usenotificationpermission"></span>[`#useNotificationPermission`](/content/11-API%20Reference/01-Hooks/04-Notifications-Auth-and-Intent-Hooks.md#usenotificationpermission)
- <span id="requestnotificationpermission"></span>[`#requestNotificationPermission`](/content/11-API%20Reference/01-Hooks/04-Notifications-Auth-and-Intent-Hooks.md#requestnotificationpermission)
- <span id="usegooglesignin"></span>[`#useGoogleSignIn`](/content/11-API%20Reference/01-Hooks/04-Notifications-Auth-and-Intent-Hooks.md#usegooglesignin)
- <span id="useintent"></span>[`#useIntent`](/content/11-API%20Reference/01-Hooks/04-Notifications-Auth-and-Intent-Hooks.md#useintent)
- <span id="useai"></span>[`#useAI`](/content/11-API%20Reference/01-Hooks/05-AI-Hooks.md#useai)
