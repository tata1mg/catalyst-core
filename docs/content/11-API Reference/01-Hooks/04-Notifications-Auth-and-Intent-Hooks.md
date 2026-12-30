---
title: "Catalyst Notifications, Auth & Intent Hooks"
sidebar_label: "Notifications, Auth & Intent"
description: "Reference for Catalyst native hooks: useNotification, useNotificationPermission, requestNotificationPermission, useGoogleSignIn, and useIntent."
slug: notifications-auth-and-intent-hooks
id: notifications-auth-and-intent-hooks
---

# Notifications, Auth, and Intent Hooks

Import these native-only hooks (`Web = No`) and helpers from `"catalyst-core/hooks"`.

## `useNotification`

Multi-action hook for local notifications, push token registration, topic subscriptions, badge counts, and permission prompts (`WEBVIEW_CONFIG.notifications.enabled: true` required for push features). Does not use `execute` as a pattern (kept alongside `schedule` only as frozen deprecated aliases of `scheduleLocal`). For Firebase setup (`google-services.json`), the `/notification` route, FCM HTTP v1 payloads, and Android tap handling, see [Android Google Sign-In & Push Setup](/content/Guides%20and%20Tutorials/android-google-sign-in-and-push).

| Property | Type | Description |
|----------|------|-------------|
| `data` / `loading` / `progress` / `error` | `HookState` | Latest notification result, loading state, progress, and `CatalystError` |
| `permissionStatus` | `string \| null` | Latest notification permission status |
| `pushToken` | `string \| null` | Device FCM/APNs push token when registered |
| `badges` | `number` | Current badge count |
| `lastNotification` | `any` | Last received notification payload |
| `subscribedTopics` | `any[]` | Current subscribed topic list |
| `scheduleLocal` | `(config) => void` | Canonical local notification scheduler |
| `cancelLocal` | `(notificationId: string) => void` | Cancel a scheduled local notification |
| `registerForPush` | `() => void` | Request push registration token |
| `updateBadge` | `(count: number) => void` | Exposed by the hook API, but currently not wired to a native bridge handler on Android or iOS |
| `subscribeToTopic` / `unsubscribeFromTopic` | `(topic: string) => void` | Manage FCM topic subscriptions |
| `getSubscribedTopics` | `() => void` | Refresh `subscribedTopics` from native |
| `requestPermission` | `() => void` | Trigger native permission prompt |
| `clear` / `clearError` | `() => void` | Reset hook state |

```javascript
import { useNotification } from "catalyst-core/hooks";

function NotificationPanel() {
  const { scheduleLocal, registerForPush, pushToken, loading, error } = useNotification();

  return (
    <div>
      <button onClick={() => scheduleLocal({ title: "Order shipped", body: "Arriving today" })} disabled={loading}>
        Schedule Local
      </button>
      <button onClick={() => registerForPush()} disabled={loading}>
        Enable Push
      </button>
      {pushToken && <span>Token ready</span>}
      {error && <p>{error.message}</p>}
    </div>
  );
}
```

## `useNotificationPermission`

Checks/requests native notification permission on mount (`Web = No`; returns `"NOT_DETERMINED"` on web). Native values are uppercase: `"GRANTED"`, `"DENIED"`, or `"NOT_DETERMINED"`.

| Property | Type | Description |
|----------|------|-------------|
| `data` | `string \| null` | Permission status (`permission` deprecated alias) |
| `loading` | `boolean` | `true` while resolving (`isLoading` deprecated alias) |
| `error` | `CatalystError \| null` | Standardized error if permission request fails |
| `isNative` / `isWeb` | `boolean` | Runtime environment flags |

```javascript
import { useNotificationPermission } from "catalyst-core/hooks";

function PermissionStatus() {
  const { data, loading } = useNotificationPermission();
  return <span>Notification status: {loading ? "checking..." : data || "unknown"}</span>;
}
```

## `requestNotificationPermission`

Standalone SSR-safe imperative function exported from `"catalyst-core/hooks"`. Shares the `WebBridge` `NOTIFICATION_PERMISSION_STATUS` listener set with `useNotification`; avoid mounting `useNotificationPermission` while a `requestNotificationPermission()` call is in flight because `useNotificationPermission` registers and unregisters `NOTIFICATION_PERMISSION_STATUS` directly on `WebBridge` (which holds one handler per callback name).

- Returns `Promise<null>` during SSR (`typeof window === "undefined"`).
- Attaches the native bridge itself if it is not attached yet, so `WebBridge.init()` is not required.
- Rejects with `"Native bridge not available"` on plain web, resolves to `"GRANTED"` on approval, and rejects with `"Notification permission <status>"` on denial.

```javascript
import { requestNotificationPermission } from "catalyst-core/hooks";

async function askNotificationAccess() {
  const status = await requestNotificationPermission();
  return status;
}
```

## `useGoogleSignIn`

Single-action hook (`execute` / alias `signIn`, `Web = No`) triggering native Google Sign-In (`WEBVIEW_CONFIG.googleSignIn` required). Optionally accepts default options passed to `useGoogleSignIn(defaultOptions)` merged with per-call options in `signIn(options)`. For Android OAuth clients, SHA-1 fingerprints, and server ID token verification, see [Android Google Sign-In & Push Setup](/content/Guides%20and%20Tutorials/android-google-sign-in-and-push).

| Property | Type | Description |
|----------|------|-------------|
| `data` | `object \| null` | Native Google Sign-In user/token payload |
| `loading` / `progress` / `error` | `HookState` | Standard state (cancellation emits `OPERATION_CANCELLED` `CatalystError`) |
| `signIn` / `execute` | `(options?) => void` | Trigger native sign-in (returns `undefined`; read `data` / `error`) |
| `clear` / `clearError` | `() => void` | Reset sign-in state |
| `isNative` / `isWeb` | `boolean` | Runtime environment flags |

```javascript
import { useGoogleSignIn } from "catalyst-core/hooks";

function GoogleSignInButton() {
  const { signIn, loading, data, error } = useGoogleSignIn();

  return (
    <div>
      <button onClick={() => signIn()} disabled={loading}>Continue with Google</button>
      {error && <p>{error.message}</p>}
      {data && <span>Signed in</span>}
    </div>
  );
}
```

## `useIntent`

Single-action hook (`execute` / alias `openFile`, `Web = No`) for opening files in external native apps or launching `http`/`https` links in the device browser (`openInBrowser`).

| Property | Type | Description |
|----------|------|-------------|
| `data` / `success` | `object \| null / boolean \| null` | `{ result, success: true }` when opened (`success` shorthand) |
| `loading` / `progress` / `processingState` / `error` | `HookState` | Flow state (`isLoading` deprecated) |
| `openFile` / `execute` | `(fileUrl: string, mimeType?: string \| null) => void` | Open a file externally |
| `openInBrowser` | `(url: string) => void` | Open an `http` or `https` URL outside the WebView |
| `clear` / `clearError` | `() => void` | Reset intent state (`reset` deprecated) |
| `isNative` / `isWeb` | `boolean` | Runtime environment flags |

`openInBrowser` accepts only `http` and `https` URLs natively; on plain web, render a standard `<a href>` tag instead.

```javascript
import { useIntent } from "catalyst-core/hooks";

function DocumentActions({ pdfUrl }) {
  const { openFile, openInBrowser, isNative, loading } = useIntent();

  if (!isNative) return <a href="https://example.com/terms">Terms</a>;
  return (
    <div>
      <button onClick={() => openFile(pdfUrl, "application/pdf")} disabled={loading}>Open PDF</button>
      <button onClick={() => openInBrowser("https://example.com/terms")}>Terms</button>
    </div>
  );
}
```
