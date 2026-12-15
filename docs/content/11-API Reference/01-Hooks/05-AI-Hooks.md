---
title: "Catalyst useAI Hook API"
sidebar_label: "AI Hooks (useAI)"
description: "Reference for Catalyst useAI hook across openai, gemini, native, litert, foundation-models, and transformers providers with stateful sessions."
slug: ai-hooks
id: ai-hooks
---

# AI Hooks

Import `useAI` from `"catalyst-core/hooks"`. It requires the optional `catalyst-ai` package to be installed (`npm install catalyst-ai`) and delegates its return and error shape to `catalyst-ai` (outside the native bridge `CatalystError` contract).

## `useAI`

Routes requests to cloud, on-device native, or in-browser inference based on `provider` (per-call `useAI({ provider })` or `AI_CONFIG.browser.provider` in `config/config.json`):

| `provider` | Engine / Mode | Where It Runs |
|------------|---------------|---------------|
| `"openai"` \| `"gemini"` (default) | `cloud` (`useCloudAI`) | Express server routes (`POST /ai/:provider/stream` or `/generate`) |
| `"native"` | `native` (`useNativeAI`, falls back to cloud if bridge unavailable) | Platform auto-picks engine (iOS: LiteRT-LM if downloaded else Apple Foundation Models else LiteRT-LM; Android: LiteRT-LM via local Ktor server) |
| `"litert"` | `native` (`useNativeAI` pinned `engine: "litert"`, falls back to cloud if bridge unavailable) | Forces on-device LiteRT-LM when the native bridge is available |
| `"foundation-models"` | `native` (`useNativeAI` pinned `engine: "foundation-models"`, falls back to cloud if bridge unavailable) | Forces Apple Foundation Models on iOS when the native bridge is available |
| `"transformers"` | `local` (`useWebAI`, **experimental**) | In-browser Web Worker via Transformers.js |

> **Privacy note:** `"native"`, `"litert"`, and `"foundation-models"` select the native engine when `WebBridge` / native AI is available, **not** local-only execution — if the bridge is unavailable (such as on web or unsupported devices), `useAI` falls back to `useCloudAI`. Check `isNative` before sending sensitive prompts if cloud fallback is unacceptable.

For native Android/iOS bundling of `catalyst-ai`, set `WEBVIEW_CONFIG.ai.enabled: true` in `config/config.json`.

### Options

| Option | Type | Description |
|--------|------|-------------|
| `provider` | `string` | `"openai"`, `"gemini"`, `"native"`, `"litert"`, `"foundation-models"`, or `"transformers"` |
| `engine` | `string` | Explicit native engine override (priority: `options.engine` -> provider alias `litert`/`foundation-models` -> `AI_CONFIG.browser.engine`) |
| `model` | `string` | Model identifier (required for `"transformers"`, optional override elsewhere) |
| `genConfig` | `object` | `{ temperature, maxTokens, topP, repetitionPenalty, noRepeatNgramSize, stream }` |
| `systemPrompt` | `string` | System prompt prepended to requests |
| `sessionMode` | `"stateless" \| "stateful"` | Conversation mode (`"stateless"` by default) |
| `attachmentComponents` | `object` | Map of `ComponentName -> { attrs, hint }` instructing the model to emit structured component tags |

### Return Value

| Property | Type | Description |
|----------|------|-------------|
| `output` | `string` | Accumulated text output |
| `streaming` | `boolean` | `true` while SSE tokens are actively streaming |
| `loading` | `boolean` | `true` while a generation request is in flight |
| `error` | `Error \| null` | Last generation error, if any |
| `generate` | `({ messages, genConfig? }) => void` | Trigger generation (`messages` is `[{ role, content }]`) |
| `cancel` / `reset` / `clearError` | `() => void` | Abort request, reset session state, or clear error |
| `conversationId` | `string \| null` | Session continuation handle when `sessionMode: "stateful"` |
| `isLocal` / `isNative` / `isWeb` | `boolean` | Runtime provider indicators |
| `modelReady` | `boolean` | Readiness status for `"native"` / `"transformers"` models |
| `downloadProgress` | `object \| null` | Web model progress `{ file, percent, status }` |
| `nativeDownloadProgress` | `object \| null` | Native progress `{ phase, percent, detail }` |
| `nativeLogs` | `string[]` | Recent native engine logs |
| `metrics` / `getSessionMetrics` / `resetSessionMetrics` | `object / fn` | Per-call and session aggregate latency/token/cost metrics |

```javascript
import { useAI } from "catalyst-core/hooks";

function Summarizer({ doc }) {
  const { generate, output, streaming, loading, error } = useAI({
    provider: "native",
    genConfig: { temperature: 0.3, maxTokens: 512 },
  });

  const handleSummarize = () => {
    generate({ messages: [{ role: "user", content: `Summarize: ${doc}` }] });
  };

  return (
    <div>
      <button onClick={handleSummarize} disabled={loading}>Summarize</button>
      {streaming && <span>Streaming...</span>}
      {error && <p>{error.message}</p>}
      {output && <p>{output}</p>}
    </div>
  );
}
```

> Without `catalyst-ai` installed, `useAI` logs an install message and returns an inert hook (`loading: false`, no-op handlers, `error: null`) so routes continue rendering safely.
