# Author spot check

Manually reviewed this fixed sample against the KB before freezing the report. Seed 241688 selected seven rows from each positive style, plus six from each negative cohort. This covers 56/1,048 positives and 68/1,358 questions overall. This is a self-review of intent, wording and labels. Some strict or vague queries remain ambiguous, as noted below.

The source-title/body token exclusions were also checked mechanically across all 131 no-overlap queries and all 131 synonym queries. Label changes and stem-independent lexical checks happen before scoring. The full results preserve any residual ambiguity rather than discarding hard questions.

| ID | Query | Relevant IDs | Review |
| --- | --- | --- | --- |
| p108-howto | How do I set up WebMCP with the shim and provider in the app shell? | 108, 109 | Checked that the requested action and named API match the labeled document. |
| p121-howto | What does useCurrentRouteData return and how do I refetch or clear cached data? | 121 | Checked that the requested action and named API match the labeled document. |
| p024-howto | Why do RootBeer, emulator and Frida security checks only run in release builds? | 24 | Checked that the requested action and named API match the labeled document. |
| p124-howto | What is the folder and entry-point structure of a current Catalyst starter? | 124 | Checked that the requested action and named API match the labeled document. |
| p110-howto | What changes when upgrading catalyst-core 1.0.x to version 1.0.2? | 110 | Checked that the requested action and named API match the labeled document. |
| p053-howto | How do I use useFilePicker and turn picked items into File objects? | 53 | Checked that the requested action and named API match the labeled document. |
| p056-howto | How do I trigger light or success haptic feedback and test capabilities? | 56 | Checked that the requested action and named API match the labeled document. |
| p120-no_overlap | How should screen declare initial navigation loaders consume their payload | 120, 45 | Kept both initial and navigation hints. Migration example also shows both loaders and how to read results. |
| p050-no_overlap | Handset adapters initialization uniform invocation contract | 50, 77 | Rewrote as handset adapter initialization and common invocation. The overview and full list both explain the contract. |
| p053-no_overlap | How does attachment chooser documents into uploadable | 53 | Reworded around an attachment chooser and uploadable objects. The browser-object detail is harder to convey under zero overlap. |
| p027-no_overlap | Which dependency floor the newer handset memory granularity | 27, 36 | Kept the dependency floor and handset memory granularity. The naming and version restrictions leave this query underspecified. |
| p093-no_overlap | Can saved screens appear during disconnection after deployment | 93 | Rewrote around saved screens during disconnection; all source tokens remain excluded. |
| p047-no_overlap | Which named callbacks surround selection data retrieval | 47, 70 | Route selection and data callback phrasing also admits the full SSR flow. The broader lifecycle how-to retains the lifecycle document alone. |
| p004-no_overlap | What ladder links calls loopback transfers substitutes | 4 | Loopback transfers plus substitute paths identify the transport ladder, with weak wording around handset calls. |
| p051-synonym | still photo capture result | 51 | Checked the shorthand points at the intended feature; boilerplate title vocabulary excluded. |
| p059-synonym | connection observer wifi cellular | 59 | Checked the shorthand points at the intended feature; boilerplate title vocabulary excluded. |
| p054-synonym | launch external file viewer | 54 | Checked the shorthand points at the intended feature; boilerplate title vocabulary excluded. |
| p020-synonym | Android app cloud toggle | 20 | Checked the shorthand points at the intended feature; boilerplate title vocabulary excluded. |
| p006-synonym | maximum Android payload | 6, 5 | Kept the operation-selection document as secondary; the silent-failure note alone does not cover all size thresholds. |
| p019-synonym | blank app switch preview | 19, 34 | Checked the shorthand points at the intended feature; boilerplate title vocabulary excluded. |
| p084-synonym | AAPT missing audio | 84 | Checked the shorthand points at the intended feature; boilerplate title vocabulary excluded. |
| p061-symptom | Reading window.NativeBridge is unreliable as a platform check. | 61, 4 | Checked the failure or observed behavior against the corresponding documentation. |
| p066-symptom | A cached page is on screen after reconnecting. How will it refresh? | 66 | Checked the failure or observed behavior against the corresponding documentation. |
| p004-symptom | A small hardware action and a huge download take different paths. Why? | 4, 5, 6 | Added the operation selection and payload size documents, which explain alternate large transfer paths. |
| p062-symptom | I need to prompt for hardware permission in a plain helper module. | 62 | Checked the failure or observed behavior against the corresponding documentation. |
| p071-symptom | I need screen dimensions and device details outside a React component. | 71 | Checked the failure or observed behavior against the corresponding documentation. |
| p088-symptom | The legacy devServe command is not recognized. | 88 | Checked the failure or observed behavior against the corresponding documentation. |
| p079-symptom | The device-info hook is read-only and I need to know which property holds the result. | 79 | Removed the imperative-device API as a secondary label. This question asks for the React hook result. |
| p082-vague | legacy hook property replacements help | 82 | Intended topic is recognizable, though the short question permits related answers. |
| p037-vague | sample native settings object help | 37, 12 | Intended topic is recognizable, though the short question permits related answers. |
| p110-vague | initial stable patch migration help | 110 | Versionless wording can fit more than one patch note. Retained the intended label and flagged ambiguity. |
| p054-vague | launch external file viewer help | 54 | Intended topic is recognizable, though the short question permits related answers. |
| p012-vague | native wrapper settings file help | 12, 39 | Intended topic is recognizable, though the short question permits related answers. |
| p013-vague | android handset emulator target help | 13 | Kept Android debug pipeline as the primary target. Device-selection troubleshooting may partially help. |
| p034-vague | screenshots still work on emulator help | 34, 19 | Expected emulator-specific entry and general FLAG_SECURE behavior both document the emulator exception. |
| p105-rambling | I’m wiring up a page and have been jumping between examples. How do I choose Gemma 4 E2B versus Apple Foundation Models and configure the default? I’m trying to leave a note for the next person who has to maintain it. | 105 | Verified the core question is preserved inside the added context. |
| p048-rambling | I’ve been going around in circles on this and I might be missing something simple. How do I register Express middleware with server/server.js addMiddlewares? Can you point me at the part of the framework that explains it? | 48, 46 | Verified the core question is preserved inside the added context. |
| p104-rambling | I need to get a clear answer before I can finish the change. How do I install and enable catalyst-ai and use its on-device engines? I’d rather understand the default behavior before adding a workaround. | 104 | Verified the core question is preserved inside the added context. |
| p085-rambling | I’m wiring up a page and have been jumping between examples. What WEBVIEW_CONFIG keys enable Google Sign-In and set its client ID? I’m trying to leave a note for the next person who has to maintain it. | 85, 55 | Verified the core question is preserved inside the added context. |
| p095-rambling | I’m wiring up a page and have been jumping between examples. Why does an offline route fall back during catalyst start? I’m trying to leave a note for the next person who has to maintain it. | 95, 93 | Verified the core question is preserved inside the added context. |
| p098-rambling | I’ve been going around in circles on this and I might be missing something simple. How do I fix NATIVE-003 for a placeholder release app id? Can you point me at the part of the framework that explains it? | 98, 15, 39 | Verified the core question is preserved inside the added context. |
| p051-rambling | I’m picking up a ticket in an app I didn’t set up. How do I call useCamera and read the resulting file source? I’d like enough detail to tell whether I need to change the app or its configuration. | 51 | Verified the core question is preserved inside the added context. |
| p020-typo | where do i disable android cloud backups with alolwbackup pls | 20 | Verified the transposition leaves the user intent and remaining keywords interpretable. |
| p046-typo | which files and exoprts does the starter need in its server folder pls | 46, 124 | Verified the transposition leaves the user intent and remaining keywords interpretable. |
| p013-typo | how does npm run anrdoid choose a target and build a debug app pls | 13 | Transposition keeps the debug target question legible; the full build pipeline is the direct answer. |
| p054-typo | how does usientent open a pdf in an external app and report success pls | 54 | Verified the transposition leaves the user intent and remaining keywords interpretable. |
| p130-typo | why are webmcp usetool tools inivsible to browser agents pls | 130, 109, 108 | Verified the transposition leaves the user intent and remaining keywords interpretable. |
| p062-typo | how do i request camera permission, noitfication permission, or haptics outside react hooks pls | 62 | Verified the transposition leaves the user intent and remaining keywords interpretable. |
| p001-typo | can a catalyst app use react native jsi or tubromodules pls | 1 | The mangled TurboModules token leaves JSI and React Native as usable context. |
| p093-agent | Find the relevant framework guidance. I marked a route offline and need to know which production outputs to expect. | 93 | Checked the hand-authored hint and symptom still map to production route-snapshot setup. |
| p060-agent | Find the relevant framework guidance. The hook returns zero insets when edge-to-edge is off. | 60 | Checked the symptom and attached hint describe the same intent. |
| p034-agent | Find the relevant framework guidance. My emulator shows a live app-switch preview even though screenshot protection is on. | 34, 19 | Checked the symptom and attached hint describe the same intent. |
| p027-agent | Find the relevant framework guidance. Older RootBeer breaks after moving to Android 15. | 27, 36 | Checked the symptom and attached hint describe the same intent. |
| p086-agent | Find the relevant framework guidance. Different migration docs list different router imports. Which generation is installed? | 86 | Version-generation question can overlap migration guidance; retained the generation entry as direct match. |
| p024-agent | Find the relevant framework guidance. I see no device security checks in a debug build. Is that intentional? | 24 | Checked the symptom and attached hint describe the same intent. |
| p082-agent | Find the relevant framework guidance. Old code still reads isLoading or deviceInfo. Which names should it use now? | 82 | Checked the symptom and attached hint describe the same intent. |
| nq-0358 | name the four major layers of the earth in order | — | Reviewed the question as open-domain trivia outside the frozen KB. |
| nq-0333 | the fertile crescent is located between what two bodies of water | — | Reviewed the question as open-domain trivia outside the frozen KB. |
| nq-0115 | when does the champions league quarter finals start | — | Reviewed the question as open-domain trivia outside the frozen KB. |
| nq-0181 | who is the king and queen of the netherlands | — | Reviewed the question as open-domain trivia outside the frozen KB. |
| nq-0089 | when did the royal proclamation of 1763 end | — | Reviewed the question as open-domain trivia outside the frozen KB. |
| nq-0159 | what is the baby elephants name in jungle book | — | Reviewed the question as open-domain trivia outside the frozen KB. |
| adj-043 | How do I install an Angular standalone component into a Catalyst route as a native hook? | — | Checked the frozen KB for Angular and standalone component integration; no entry provides it. |
| adj-024 | What hook checks enrollment of biometric credentials before showing a login button? | — | No biometric enrollment capability appears in the KB; Google sign-in is distinct. |
| adj-045 | How can I use an Ionic Capacitor push plugin directly in Catalyst as an interchangeable module? | — | Checked for Capacitor and plugin interoperability. The KB does not document this integration. |
| adj-037 | How can a Catalyst service enforce persisted-query allowlisting by operation hash? | — | GraphQL persisted operations are absent; WebMCP names and URL allowlists are different capabilities. |
| adj-094 | Does Catalyst expose Android Enterprise managed configuration values per work profile? | — | Android Enterprise work-profile settings are absent; generic config references do not answer it. |
| adj-070 | What native hook lets a Catalyst app pick a contact with limited access on iOS? | — | No contact picker appears in the KB. The file picker documentation does not cover contacts. |
