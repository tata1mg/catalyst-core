---
title: "Android Google Sign-In & Push Setup"
sidebar_label: "Android Sign-In & Push"
description: "Configure Android Google Sign-In, SHA-1 fingerprints, server ID token verification, google-services.json, FCM push payloads, and Google Play updates."
slug: android-google-sign-in-and-push
id: android-google-sign-in-and-push
---

# Android Google Sign-In & Push Setup

This guide covers the Android configuration and server-side checks required for `useGoogleSignIn`, `useNotification`, `useNotificationPermission`, and Google Play updates in a Catalyst universal app. For the hook API tables, see [Notifications, Auth, and Intent Hooks](/content/API%20Reference/Hooks/notifications-auth-and-intent-hooks).

## Google Sign-In Setup (OAuth Clients & SHA-1)

`useGoogleSignIn` on Android needs OAuth clients inside **one** Google Cloud project (a Firebase project is also a Google Cloud project):

1. **Web application client:** Pass its client ID as `WEBVIEW_CONFIG.googleSignIn.clientId` or `signIn({ clientId })`. Leave origins and redirect URIs empty. Use the **Web application** client ID even on Android — it identifies the server the ID token is issued for. Never put the client secret in your app.
2. **Android clients:** Create one Android OAuth client per `(package name, SHA-1)` pair. You do not pass Android client IDs in config; Google uses them to authorize the app.

| Build | Package name | Signing key SHA-1 to register |
|-------|--------------|-------------------------------|
| `npm run android` (debug) | `<appId>.debug` | Debug keystore: `keytool -list -v -alias androiddebugkey -keystore ~/.android/debug.keystore -storepass android` |
| Installed from Google Play | `<appId>` | **App signing key** SHA-1 from Play Console → Play App Signing (not the upload key) |
| Release `.apk` installed directly from `build-output/android` | `<appId>` | Upload key SHA-1 from `credentials/android/` |

A build whose `(package name, SHA-1)` pair is missing fails even when other builds succeed, so always test the copy installed from Google Play too. In Firebase (**Project settings → Your apps → Add fingerprint**), add each SHA-1 and verify that the matching Android OAuth client exists in Google Cloud.

On Android, `autoSelect` and `filterByAuthorizedAccounts` are read but have no effect: Catalyst uses the button flow (`GetSignInWithGoogleOption`), which only takes `clientId` and `nonce`.

### Verify the ID Token on Your Server

`useGoogleSignIn` sets `data = { idToken, email, name, photoUrl, provider: "google" }`. Only `idToken` proves the user's identity — never trust the other fields directly on your server because they pass through the client.

1. Your server generates a one-time `nonce` and stores it for the login attempt.
2. The page calls `signIn({ clientId, nonce })`. Because `signIn()` returns `undefined`, watch `data` and `error` from the hook and post `data.idToken` to your server once per token.
3. Your server verifies:
   - the RS256 signature against Google's published keys (`https://www.googleapis.com/oauth2/v3/certs`),
   - `aud` matches your Web application client ID,
   - `iss` is `https://accounts.google.com` or `accounts.google.com`,
   - `exp` has not passed,
   - `nonce` matches the value issued and has not been reused,
   - `email_verified` is `true`.

For email ownership, trust `@gmail.com` addresses or Workspace accounts with an `hd` claim; verify other addresses separately. For **tenant or organization authorization**, never accept an arbitrary `hd` claim — it identifies *some* Google Workspace tenant, not necessarily yours. Normalize `claims.hd` (for example `.toLowerCase()`) and require an exact match against an explicit application-configured domain allowlist (for example `ALLOWED_WORKSPACE_DOMAINS.has(claims.hd?.toLowerCase())`). Never log raw ID tokens. Apps managing their own sessions do not need Firebase Authentication.

### Troubleshooting: `OPERATION_CANCELLED` Without Cancelling

Android reports an unauthorized Credential Manager request with the same exception (`GetCredentialCancellationException`) as a user dismissal, so `signIn()` can report `"Google sign-in cancelled"` (`OPERATION_CANCELLED`) when nobody closed the sheet. Check that:

- the package name matches (debug builds end in `.debug`),
- the SHA-1 matches the key that signed *that* copy (Play App Signing key for Play Store installs),
- `clientId` is the **Web application** client in the same Google Cloud project.

Do not retry automatically; keep an alternative sign-in option on the page.

## Notifications & `google-services.json`

Whenever `WEBVIEW_CONFIG.notifications.enabled` is `true`, Catalyst applies the Google Services Gradle plugin — even if you only use local notifications. The build stops at `processGoogleServices` if `google-services.json` is missing, or at `processDebugGoogleServices` with `"No matching client found for package name"` ending in `.debug`.

Fix: in **one** Firebase project, register **two** Android apps — `<appId>` and `<appId>.debug` — then download `google-services.json` (containing both) and place it in the project root. If git ignores `google-services.json`, supply it in CI before `npm run android:release` (note that `git clean -fdx` deletes it).

### Permission Status Values

`useNotificationPermission()` returns `{ data, loading, error, isNative, isWeb }`. On native, `data` is uppercase: `'GRANTED'`, `'DENIED'`, or `'NOT_DETERMINED'`. On web, it returns `'NOT_DETERMINED'`.

## The `/notification` Route (and the `//notification` Workaround)

When a user taps a notification drawn by Catalyst (`scheduleLocal`, or a push received while the app is open), the native shell opens `/notification?action=<actionId>&data=<URL-encoded JSON>`. Your app must define a `/notification` route or the tap lands on your 404 page.

```jsx
import { Navigate, useLocation } from "react-router"

const ALLOWED = [/^\/orders\/\w+$/, /^\/offers$/]

export default function NotificationOpen() {
    const { search } = useLocation()
    let path = "/"
    try {
        const wanted = JSON.parse(new URLSearchParams(search).get("data") || "{}").path
        if (typeof wanted === "string" && ALLOWED.some((page) => page.test(wanted))) {
            path = wanted
        }
    } catch {
        // Ignore invalid JSON and fall back to home
    }
    return <Navigate to={path} replace />
}
```

Register the component in `src/js/routes/index.js` using Catalyst's route convention (see [Defining Routes](/content/03-Routing/01-Defining-Routes.md)):

```javascript title="src/js/routes/index.js"
import { split } from "catalyst-core"

const NotificationOpen = split(() => import("@containers/NotificationOpen/NotificationOpen"))

const routes = [
    // ...your existing routes
    {
        path: "/notification",
        component: NotificationOpen,
    },
]

export default routes
```

Validate any destination path against an allowlist because it arrives via a URL, and use `replace` so Back does not return to `/notification`. Note that `scheduleLocal` displays immediately (it takes no delay or schedule timestamp); send a push notification for delayed reminders.

### Android `//notification` Workaround (`catalyst-core` 1.4.1 to 1.6.1)

In `catalyst-core` 1.4.1 to 1.6.1, the Android shell joins its trailing-slash start URL to `/notification`, opening `//notification`. Until you upgrade to a fixed shell, add both safeguards (no new Android build needed):

1. In `client/index.js`, right before calling `clientRouter(...)`:

```javascript
const { pathname, search, hash } = window.location
if (pathname.startsWith("//")) {
    window.history.replaceState(
        window.history.state,
        "",
        pathname.replace(/^\/{2,}/, "/") + search + hash
    )
}
```

2. First inside `addMiddlewares` in `server/server.js` (matching only `/notification` so a broad slash-stripper cannot become an open redirect):

```javascript
app.use((req, res, next) => {
    const tap = /^\/{2,}notification(\?.*)?$/.exec(req.originalUrl)
    return tap ? res.redirect("/notification" + (tap[1] || "")) : next()
})
```

The redirect alone is not enough when a proxy collapses repeated slashes before Node sees the request while the WebView keeps `//notification`. If `WEBVIEW_CONFIG.initial_url` is set, the shell opens `<initial_url>/notification` (for example `/home/notification`), so redirect that path too.

## Sending Push Notifications to Android (FCM HTTP v1)

Call `registerForPush()` from `useNotification()` to obtain `pushToken`, post it to your backend, and send through the FCM HTTP v1 API from your server using a Firebase service account stored in a secret manager (never in the app, repository, or `CLIENT_ENV_VARIABLES`):

```json
{
  "message": {
    "token": "<pushToken>",
    "notification": { "title": "Order shipped", "body": "Arriving today" },
    "data": {
      "title": "Order shipped",
      "body": "Arriving today",
      "channel": "default",
      "data": "{\"path\":\"/orders/42\"}"
    },
    "android": {
      "priority": "HIGH",
      "notification": { "channel_id": "default" }
    }
  }
}
```

- Every value under `data` must be a string.
- Put your route payload inside `data.data` as a JSON string. Catalyst forwards only `data.data` to `/notification`; other custom keys are dropped.

How Android handles each app state:

- **App open:** Catalyst draws the notification and updates `lastNotification`. Tapping opens `/notification` with your `data.data` payload.
- **Background or closed, with `notification` block:** Android draws the notification, not Catalyst. Tapping opens the app's start URL instead of `/notification`, so surface important updates on the start page too.
- **App closed, `data`-only message:** Nothing is shown because Catalyst's messaging service forwards messages via a local broadcast that only the open app listens to. Always include the `notification` block.

Common FCM errors:

- **`UNREGISTERED` (404):** The token is no longer valid (for example after uninstall). Delete it and re-run `registerForPush()` on next open.
- **`SENDER_ID_MISMATCH` (403):** Your service account and `google-services.json` belong to different Firebase projects.

## Google Play Updates & Signing Keys

Because a Catalyst release loads your deployed HTTPS site, most web changes ship with a normal web deploy. These changes are baked into the Android binary and require a new `.aab` upload on Google Play:

- `notifications.enabled` and `googleSignIn.enabled`
- `appId`, `appName`, and `url`
- app icon, splash screen, permissions, native plugins, and native updates in a newer `catalyst-core`

Handle older installed builds gracefully: after turning on a native feature and deploying the web app, older Play installs still load the new pages. `signIn()` will fail with `"Google Sign-In is disabled in config"` — prompt users to update and keep another sign-in method available. On builds without `notifications.enabled`, notification permission stays denied.

Keep both signing keys distinct in your checklist:

- **Upload key (`credentials/android/`):** Signs the `.aab` you upload to Play Console. `credentials/` is gitignored, so restore it (or the `npx catalyst credentials:export android` secret) on new machines or CI clones. Never let `npm run android:release` generate a new key for an app already published on Google Play.
- **App signing key (Google Play):** Held by Google and signs the copy users install. Use this key's SHA-1 for Google Sign-In on Play builds.

Recommended rollout order for any new native feature: deploy server endpoints, build the `.aab`, upload to Play Console internal testing, install from Google Play, and test that installed build directly (a debug build uses a different package name and signing key).

See [Universal App Deployment](/content/Deployment/universal-app-deployment) for full release and CI steps.
