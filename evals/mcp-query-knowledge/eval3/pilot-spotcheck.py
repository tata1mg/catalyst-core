"""Author spot check of the frozen 37-item native pilot sample."""
import json
from pathlib import Path

root=Path(__file__).resolve().parent
ids=json.loads((root/'judge-spot-check-ids.json').read_text())
review=[
 ('irrelevant','Covers simulator, signing and project generation without Core NFC or its background entitlement.'),
 ('irrelevant','Documents haptic feedback and vibration; neither is NFC tag reading.'),
 ('relevant','Lists bridge, localhost and browser transports in priority order and states that hooks select automatically.'),
 ('irrelevant','Lists initialization and device/open-camera methods without StoreKit, receipts or transaction history.'),
 ('irrelevant','Describes native asset caches and cachePattern, which do not configure iOS entitlements.'),
 ('irrelevant','Explains replacing handwritten WebView callbacks with existing hooks and offers no calendar or CalDAV method.'),
 ('irrelevant','Describes capturing a photo and browser fallback; it does not identify the Apple request handler.'),
 ('irrelevant','Shows environment detection using isNative and platform, which is unrelated to Core NFC.'),
 ('irrelevant','Gives a migration from 0.3.x to 1.0.0 already assuming its source generation, without a general installed-generation lookup.'),
 ('irrelevant','Describes opening disallowed URLs with the system browser rather than iOS entitlement support.'),
 ('irrelevant','Prescribes current React and router dependency ranges; it does not distinguish the installed Catalyst runtime generations.'),
 ('irrelevant','Gives production snapshot setup and matching rules but does not say what happens on reconnect or retry.'),
 ('irrelevant','Maps starter files and scripts but does not explain the dependency range or nested React copies causing hook errors.'),
 ('irrelevant','Distinguishes native and browser environments but offers no interface for calendar sync.'),
 ('relevant','Explains that retry, reload or navigation returns to network-first behavior and may refresh the route snapshot.'),
 ('irrelevant','Explains why fetchers fail to start; it does not expose refetch or its third-argument payload.'),
 ('irrelevant','Defines Vite plugin arrays, not native iOS entitlements.'),
 ('irrelevant','Explains bundle-identifier validation; it does not support creating or registering extension targets.'),
 ('relevant','Identifies the top-level appInfo key and explicitly says missing appInfo is written as an empty iOS string.'),
 ('irrelevant','Describes the AI-specific plugin and transport rather than the general iOS WKScriptMessageHandler being sought.'),
 ('irrelevant','Gives a few migration examples rather than an inventory or a calendar-sync API.'),
 ('irrelevant','Shows the imperative device-info API, not the Swift page-message handling flow.'),
 ('irrelevant','Explains an optional appInfo string rather than app asset caching and WebView storage.'),
 ('irrelevant','Explains phone-versus-emulator selection and has no dev-mode offline route guidance.'),
 ('irrelevant','Determines camera permission, not Core NFC access.'),
 ('irrelevant','Lists package pins and duplicate React checks; it does not determine which Catalyst generation is installed.'),
 ('irrelevant','Shows query-string pagination rather than distinguishing runtime and router generations.'),
 ('relevant','Places onRouteMatch, onFetcherSuccess/onFetcherError and App.serverSideFunction at explicit points in the server sequence.'),
 ('relevant','Explains the payload thresholds that send an operation from direct Intent to larger-file transports.'),
 ('irrelevant','Names takePhoto as the camera action but omits the fileSrc field that the caller asked to read.'),
 ('irrelevant','Mentions handler entry points used for a migration without locating the Swift native message handler.'),
 ('irrelevant','Explains a React ErrorBoundary, not Sentry initialization for both runtimes.'),
 ('irrelevant','Describes common hook behavior and does not document StoreKit or App Store history access.'),
 ('relevant','Shows route tool metadata, useTool registration, schema and execution handlers.'),
 ('irrelevant','Configures the targeted device family and icon checks rather than adding an extension target.'),
 ('irrelevant','Configures Android notification permission, not launcher artwork.'),
 ('irrelevant','Locates the lifecycle file but does not name the lifecycle callbacks or state when each runs.'),
]
assert len(ids)==len(review)==37
payload=[dict(id=id,judge='codex-spot-check',label=label,evidence=evidence)
         for id,(label,evidence) in zip(ids,review)]
out=root/'judge-ratings.jsonl'
known=[json.loads(line) for line in out.read_text().splitlines()] if out.exists() else []
with out.open('a') as f:
    for row in payload:
        if not any(a['id']==row['id'] and a['judge']==row['judge'] for a in known):
            f.write(json.dumps(row,ensure_ascii=False)+'\n')
print(len(payload),sum(r['label']=='relevant' for r in payload),'rated relevant')
