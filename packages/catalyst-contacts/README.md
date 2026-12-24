# catalyst-contacts

Reads the phone's contacts from a catalyst-core app, on iOS and Android, through one React hook.

It is a separate package because of what it brings: an app that contains it declares a contacts permission, and has to justify that in the App Store and the Play Console.

## Setup

1. Install it in the app. It has to be in `dependencies`, which is where the native build looks.

    ```sh
    npm install catalyst-contacts
    ```

2. Turn the plugin on in `config/config.json`, or with `npx catalyst plugins`, and say why the app wants contacts:

    ```json
    {
        "WEBVIEW_CONFIG": {
            "plugins": { "contacts": true },
            "contacts": { "usageDescription": "We use your contacts to show who your meetings are with" }
        }
    }
    ```

3. Rebuild the native apps (`npm run buildApp:ios`, `npm run buildApp:android`). An app installed before that does not contain the plugin, and the hook reports it as unsupported.

The build then adds:

| Platform | What                                               | Text the person sees                                                                                   |
| -------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| iOS      | `NSContactsUsageDescription` in Info.plist         | `WEBVIEW_CONFIG.contacts.usageDescription`. Without it, a generic sentence that App Review may reject. |
| Android  | `android.permission.READ_CONTACTS` in the manifest | Android's own text, which an app cannot change. Explain the reason on screen before calling `readAll`. |

`pick` needs neither, but both are added whenever the plugin is on.

## Use

```jsx
import { useContacts } from "catalyst-contacts"

function People() {
    const { data, loading, error, permission, canPick, canReadAll, pick, readAll } = useContacts()

    return (
        <>
            {canPick && <button onClick={pick}>Choose people</button>}
            {canReadAll && <button onClick={readAll}>Use all contacts</button>}
            {loading && <p>Reading contacts</p>}
            {permission === "limited" && <p>Only the contacts you shared are shown.</p>}
            {permission === "blocked" && <p>Allow contacts for this app in Settings.</p>}
            {error && <p>{error.message}</p>}
            <ul>
                {data?.map((person) => (
                    <li key={person.id}>{person.displayName}</li>
                ))}
            </ul>
        </>
    )
}
```

| Key                       | Meaning                                                                                   |
| ------------------------- | ----------------------------------------------------------------------------------------- |
| `data`                    | The contacts of the last `pick` or `readAll` that finished, or `null` before one has.     |
| `loading`                 | `true` while the picker is open or contacts are being read.                               |
| `error`                   | The last failure as a `CatalystError`, or `null`. Closing the picker is not a failure.    |
| `permission`              | What the last `readAll` found, see below. `null` before one has finished.                 |
| `canPick`, `canReadAll`   | Whether each one works here. Both are `false` during a server render and while hydrating. |
| `isNative`, `isWeb`       | As in the catalyst-core hooks.                                                            |
| `pick()`                  | Opens the system contact picker. Needs no permission.                                     |
| `readAll()`               | Asks for the permission if needed, then reads every contact.                              |
| `clear()`, `clearError()` | Drop the contacts and the error, or only the error.                                       |

One `pick` or `readAll` runs at a time. A call during another is ignored.

### Where it works

|                                            | `pick`                                                              | `readAll` |
| ------------------------------------------ | ------------------------------------------------------------------- | --------- |
| iOS app                                    | One or more contacts                                                | Yes       |
| Android app, Android 17 and later          | Up to 100 contacts                                                  | Yes       |
| Android app, older versions                | One contact at a time                                               | Yes       |
| Chrome on Android                          | One or more contacts, with names, emails, phones and addresses only | No        |
| Other browsers, including Safari on iPhone | No                                                                  | No        |

### Permission

| `permission` | Meaning                                                                                                                                              | `data` and `error`                    |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| `granted`    | Every contact can be read.                                                                                                                           | `data` has them.                      |
| `limited`    | iOS 18 and later: the person chose which contacts to share.                                                                                          | `data` has those.                     |
| `denied`     | Android only: refused, and `readAll` will ask again.                                                                                                 | `error.code` is `RUNTIME-NATIVE-001`. |
| `blocked`    | Refused, and only the phone's settings can change it. iOS never asks twice, and neither does a phone where a parent or employer turned contacts off. | `error.code` is `RUNTIME-NATIVE-001`. |

Android does not say when a person dismissed the first question without answering, so that also reports `blocked`. Calling `readAll` again is always safe: the phone asks if it still can.

## The contact

The same on every platform. Every key is always present: a missing text is `null` and a missing list is `[]`.

```json
{
    "id": "410FE041-5C4E-48DA-B4DE-04C15EA3DBAC",
    "displayName": "Dr. Asha Example",
    "namePrefix": "Dr.",
    "givenName": "Asha",
    "middleName": null,
    "familyName": "Example",
    "nameSuffix": null,
    "nickname": "Ash",
    "organization": "Example Labs",
    "jobTitle": "Engineer",
    "birthday": { "year": 1990, "month": 5, "day": 12 },
    "emails": [{ "label": "work", "value": "asha@example.com" }],
    "phones": [{ "label": "mobile", "value": "+91 98765 43210" }],
    "relations": [{ "label": "mother", "name": "Meera Example" }],
    "addresses": [
        {
            "label": "home",
            "street": "1 Test Street",
            "city": "Pune",
            "region": "Maharashtra",
            "postalCode": "411001",
            "country": "India"
        }
    ]
}
```

- `id` is the phone's own id, for matching contacts between reads on one phone. It can change when contacts are merged or synced again. It is `null` in a browser.
- `birthday.year` is `null` when the contact has no birth year.
- `label` is a lower-case English name for the built-in labels (`mobile`, `home`, `work fax`, `mother`) and the person's own text for the ones they typed.
- Phone numbers are as the person stored them, not reformatted.
- The order of the contacts is not defined.

Notes and photos are never read: iOS allows notes only with a special entitlement, and photos are large. TypeScript types for all of this ship with the package.

## Developing the plugin

`plugins/contacts` has the native code. `swift test` in that directory tests the part that maps contacts to JSON, on a Mac without a simulator.
