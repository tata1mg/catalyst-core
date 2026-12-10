"""Codex second rater for the seeded build/fix audit."""
import json
from pathlib import Path
root=Path(__file__).resolve().parent
ids=json.loads((root/'build16-judge-spot-check-ids.json').read_text())
notes=[
(False,'Lists application module aliases with no MCP anchoring or monorepo resolution.'),
(True,'Specifies the document component’s default export and passing its props to Catalyst Head and Body.'),
(False,'Configures Sentry DSNs and clients; it does not address script integrity.'),
(True,'Explains choosing an on-device engine per hook or via app-wide AI config.'),
(False,'Describes the React haptics hook, while the requested operation must run outside React.'),
(True,'Identifies hydrationReady as a Catalyst export and the correct RouterProvider import for the client entry.'),
(True,'Defines nested children under an Outlet layout and explains how preparedRoutes consumes the component field.'),
(False,'Describes recursive file copying rather than React errors or fallbacks.'),
(True,'Identifies the webpack runtime and the Vite/ESM replacements, including split and hydrationReady.'),
(True,'Lists the promise helpers for permissions and haptics outside React, including how the bridge attaches.'),
(False,'Describes WebMCP provider setup and browser agent actions rather than route or layout declaration.'),
(False,'Explains replacing existing custom callbacks; it gives no background-upload command or URLSession mechanism.'),
(True,'Gives the config file, appId and iOS bundleIdentifier precedence.'),
(False,'Defines route-data state and refetch behavior, not route or layout declarations.'),
(False,'Lists three non-hook helpers for prompts and haptics; it does not establish upload support.'),
(True,'Shows how to obtain the bound getDeviceInfo method from WebBridge.init outside components.'),
(False,'Provides a platform check and does not show the device-information API or its return fields.'),
(False,'Lists general runtime configuration keys without answering the three permission and haptics settings.'),
(False,'Explains platform wrapper configuration but does not address required permission or haptics settings.'),
(True,'Documents converting picked files to browser File objects for ordinary uploads, a concrete part of the broader tool query.'),
(False,'Outlines a different upgrade and includes metadata changes without explaining Head/Body compatibility.'),
(False,'Covers browser-side WebMCP action registration rather than installing the development MCP server in a workspace.'),
(False,'Lists release generations without identifying a Head/Body migration requirement.'),
(False,'Describes native asset caching and does not support a custom error fallback.'),
(False,'Explains file selection and normal upload preparation without addressing pause or native background transfers.'),
(False,'Enables Android push permissions and does not explain device inference engines or catalyst-ai setup.'),
(True,'Directly identifies Outlet’s import source and confirms preparedRoutes retains its structure.'),
(False,'Covers splash HTML and does not address URLSession uploads.'),
(False,'Sets supported Apple device families without covering background tasks, upload, or localhost transport.'),
(False,'Declares WebMCP tools on existing routes and does not explain how to define nested layouts.'),
(False,'Defines route data and refetch; it does not describe preparedRoutes or nested layout rendering.'),
(True,'Places App.serverSideFunction before route fetchers and explains that res.redirect ends the request.'),
(False,'Reports network status through a React hook rather than imperative WebBridge initialization.'),
]
assert len(ids)==len(notes)==33
out=root/'build16-judge-ratings.jsonl'
present={(r['id'],r['judge']) for r in map(json.loads,out.read_text().splitlines())} if out.exists() else set()
with out.open('a') as handle:
    for item,(relevant,evidence) in zip(ids,notes):
        if (item,'codex-spot-check') not in present:
            handle.write(json.dumps(dict(id=item,judge='codex-spot-check',
                label='relevant' if relevant else 'irrelevant',evidence=evidence))+'\n')
print(len(ids),sum(x[0] for x in notes))
