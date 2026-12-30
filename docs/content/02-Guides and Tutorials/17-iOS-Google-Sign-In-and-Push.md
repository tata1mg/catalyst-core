---
title: "iOS Google Sign-In & APNs Push Setup"
sidebar_label: "iOS Google Sign-In & Push"
description: "Configure Google Sign-In and APNs/FCM push notifications in Catalyst iOS apps with GoogleService-Info.plist, REVERSED_CLIENT_ID, and SwiftPM."
slug: ios-google-sign-in-and-push
id: ios-google-sign-in-and-push
---

# iOS Google Sign-In & APNs Push Setup

Catalyst's iOS shell uses **pure Swift Package Manager (SwiftPM)** — zero CocoaPods required — pulling `CatalystNotifications`, `GoogleSignIn-iOS` (`7.0.0`), and `firebase-ios-sdk` (`12.3.0`) automatically when configured in `config/config.json`.

## 1. Enable Both Features in `config/config.json`

```json title="config/config.json"
{
  "WEBVIEW_CONFIG": {
    "appId": "com.acme.shop",
    "googleSignIn": {
      "enabled": true,
      "iosClientId": "1234567890-abc.apps.googleusercontent.com",
      "webClientId": "1234567890-web.apps.googleusercontent.com"
    },
    "notifications": {
      "enabled": true
    }
  }
}
```

| Field | Purpose |
| --- | --- |
| `googleSignIn.iosClientId` | Merged into `CFBundleURLTypes` (`REVERSED_CLIENT_ID` URL scheme) and `ConfigConstants.GoogleSignIn` |
| `googleSignIn.webClientId` | Audience used when verifying returned ID tokens on your backend |
| `notifications.enabled` | Adds the `aps-environment` entitlement and initializes the push notification delegate |

## 2. Add `GoogleService-Info.plist`

Download `GoogleService-Info.plist` from your Firebase project's iOS app (matching `WEBVIEW_CONFIG.ios.bundleIdentifier` or `WEBVIEW_CONFIG.appId`) and confirm it includes your `REVERSED_CLIENT_ID` value for OAuth callback routing.

## 3. Configure APNs & Provisioning Profiles

- Upload your **APNs Authentication Key (`.p8`)** in Firebase Console → Project Settings → Cloud Messaging → Apple app configuration.
- For store releases (`npm run ios:release`), Catalyst writes `aps-environment = production` when signing with a distribution profile and skips profiles that lack Push Notifications capability. See [Release a Catalyst iOS App](/content/Deployment/ios-production-release).

## 4. Call the Hooks from React

```jsx
import { useGoogleSignIn, useNotification } from "catalyst-core/hooks";

export function AccountSetup() {
  const { signIn, data: user, error: authError } = useGoogleSignIn();
  const { registerForPush, pushToken, error: pushError } = useNotification();

  return (
    <div>
      <button onClick={() => signIn()}>Continue with Google</button>
      <button onClick={() => registerForPush()}>Enable Push Notifications</button>
      {user && <p>Signed in</p>}
      {pushToken && <p>APNs/FCM token registered</p>}
      {(authError || pushError) && <p role="alert">{(authError || pushError).message}</p>}
    </div>
  );
}
```

> Note: `useNotification().updateBadge` is exposed in the JS hook surface but is not currently wired to a native bridge handler on Android or iOS.

## Related Docs

- [Android Google Sign-In & Push Setup](/content/Guides%20and%20Tutorials/android-google-sign-in-and-push)
- [Notifications, Auth & Intent Hooks](/content/API%20Reference/Hooks/notifications-auth-and-intent-hooks)
- [iOS Simulator Setup](/content/Guides%20and%20Tutorials/ios-emulator-setup)
