---
title: "Catalyst useAI Hook API"
sidebar_label: "AI Hooks (useAI)"
description: "Reference for Catalyst AI hooks: useAI, useVision, useTranscribe, useAgent, and usePipeline across openai, gemini, anthropic, native, litert, foundation-models, transformers, prompt-api, and auto routing."
slug: ai-hooks
id: ai-hooks
---

# AI Hooks

Import AI hooks (`useAI`, `useVision`, `useTranscribe`, `useAgent`, `usePipeline`) from `"catalyst-core/hooks"`. Text/cloud inference requires the optional `catalyst-ai` package to be installed (`npm install catalyst-ai`).

## `useAI`

Routes requests to cloud, on-device native, or in-browser inference based on `provider` (per-call `useAI({ provider })` or `AI_CONFIG.browser.provider` in `config/config.json`):

| `provider` | Engine / Mode | Where It Runs |
|------------|---------------|---------------|
| `"openai"` \| `"gemini"` (default) \| `"anthropic"` | `cloud` (`useCloudAI`) | Express server routes (`POST /ai/:provider/stream` or `/generate`) |
| `"native"` | `native` (`useNativeAI`, falls back to cloud if bridge unavailable) | Platform auto-picks engine (iOS: LiteRT-LM if downloaded else Apple Foundation Models else LiteRT-LM; Android: LiteRT-LM via local Ktor server) |
| `"litert"` | `native` (`useNativeAI` pinned `engine: "litert"`, falls back to cloud if bridge unavailable) | Forces on-device LiteRT-LM when the native bridge is available |
| `"foundation-models"` | `native` (`useNativeAI` pinned `engine: "foundation-models"`, falls back to cloud if bridge unavailable) | Forces Apple Foundation Models on iOS when the native bridge is available |
| `"transformers"` | `local` (`useWebAI`, **experimental**) | In-browser Web Worker via Transformers.js |
| `"prompt-api"` | `local` (`usePromptApi`) | Chrome's built-in Prompt API (desktop Chrome only; first `generate()` starts download so call from a user gesture) |
| `"auto"` | Routed (`AI_CONFIG.routing`) | Evaluates on-device (`ios`/`android`/`web-desktop`/`web-mobile`/`web`) and cloud candidates in order of availability, privacy, and preference |

> **Privacy note:** `"native"`, `"litert"`, and `"foundation-models"` select the native engine when `WebBridge` / native AI is available, **not** local-only execution — if the bridge is unavailable (such as on web or unsupported devices), `useAI` falls back to `useCloudAI` for text and refuses media with `cloud-media-not-allowed`. Check `isNative` before sending sensitive prompts if cloud fallback is unacceptable.

For native Android/iOS bundling of `catalyst-ai`, set `WEBVIEW_CONFIG.ai.enabled: true` in `config/config.json`.

### Options

| Option | Type | Description |
|--------|------|-------------|
| `provider` | `string` | `"openai"`, `"gemini"`, `"anthropic"`, `"native"`, `"litert"`, `"foundation-models"`, `"transformers"`, `"prompt-api"`, or `"auto"` |
| `engine` | `string` | Explicit native engine override (priority: `options.engine` -> provider alias `litert`/`foundation-models` -> `AI_CONFIG.browser.engine`) |
| `model` | `string` | Model identifier (required for `"transformers"`, optional override elsewhere) |
| `genConfig` | `object` | `{ temperature, maxTokens, topP, repetitionPenalty, noRepeatNgramSize, stream, responseSchema, responseConstraint }` |
| `systemPrompt` | `string` | System prompt prepended to requests |
| `sessionMode` | `"stateless" \| "stateful"` | Conversation mode (`"stateless"` by default) |
| `attachmentComponents` | `object` | Map of `ComponentName -> { attrs, hint }` instructing the model to emit structured component tags |
| `routing` | `object` | With `provider: "auto"`: overrides `AI_CONFIG.routing.policy` for this hook |
| `task` | `string` | With `provider: "auto"`: `"text.generate"` (default), `"vision.read"`, `"speech.transcribe"`, `"speech.synthesize"`, `"image.generate"`, or `"embed"` |

### Return Value

| Property | Type | Description |
|----------|------|-------------|
| `output` | `string` | Accumulated text output |
| `streaming` | `boolean` | `true` while SSE tokens are actively streaming |
| `loading` | `boolean` | `true` while a generation request is in flight |
| `error` | `Error \| null` | Last generation error, if any |
| `generate` | `({ messages, genConfig?, task? }, consent?) => Promise<{ output, error, route? }>` | Trigger generation (`messages` is `[{ role, content }]`, where `content` is a string or media parts array) |
| `route` | `object \| null` | `provider: "auto"` only: latest routing decision `{ action, candidate, reason, estimate, scores, skipped }` (`action` is `"run"`, `"ask"`, or `"deny"`) |
| `generateWithConsent` | `(args, consent) => Promise` | `provider: "auto"` only: replays a call after `route.action === "ask"` (`{ cloud?, download?, pin? }`) |
| `decide` | `(args, consent?) => object` | `provider: "auto"` only: returns the routing decision without running inference |
| `cancel` / `reset` / `clearError` | `() => void` | Abort request, reset session state, or clear error |
| `conversationId` | `string \| null` | Session continuation handle when `sessionMode: "stateful"` (`null` for Anthropic) |
| `isLocal` / `isNative` / `isWeb` | `boolean` | Runtime provider indicators |
| `modelReady` | `boolean` | Readiness status for `"native"` / `"transformers"` models |
| `downloadProgress` | `object \| null` | Web model progress `{ file, percent, status }` |
| `nativeDownloadProgress` | `object \| null` | Native progress `{ phase, percent, detail }` (`phase` is `"lookup"`, `"cache"`, `"download"`, `"paused"`, or `"engine_init"`) |
| `downloadPaused` / `downloadPauseReason` | `boolean` / `"offline" \| "weak" \| "error" \| null` | True while a weak/offline model download is paused and waiting to auto-resume |
| `nativeLogs` | `string[]` | Recent native engine logs |
| `metrics` / `getSessionMetrics` / `resetSessionMetrics` | `object / fn` | Per-call and session aggregate latency/token/cost metrics (including `audioCostUnknown` on cloud and `cloudEquivalent` on local/native) |

```javascript
import { useAI } from "catalyst-core/hooks";

function Summarizer({ doc }) {
  const { generate, output, streaming, loading, error } = useAI({
    provider: "native",
    genConfig: { temperature: 0.3, maxTokens: 512 },
  });

  const handleSummarize = async () => {
    await generate({ messages: [{ role: "user", content: `Summarize: ${doc}` }] });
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

### Auto Routing & Resumable Downloads (`AI_CONFIG.routing`, `AI_CONFIG.browser.download`)

- **`AI_CONFIG.routing`**: Configure `policy` (`objective`: `"balanced" \| "cost" \| "latency" \| "speed" \| "order"`, `order`, `constraints`: `{ maxLatencyMs, minTps, maxCostUsd }`, `cloud` / `cloudMedia`: `"allow" \| "ask" \| "deny"`, `autoDownload`), `onDevice` per platform (`ios`, `android`, `web-desktop`, `web-mobile`, `web`), `cloud[]`, and `AI_CONFIG.pricing` (also exposed in `AI_PUBLIC_CONFIG`, or managed via `npx catalyst-ai pricing`).
- **Media content parts**: `content` accepts up to 4 images (max 8 MB each) and 2 audio clips (max 10 MB each), 14 MiB decoded total per request (`AI_CONFIG.maxRequestMB`, default 20 MB). On Anthropic, `{ type: "document" }` PDFs are accepted up to 10 MB (2 per request).
- **Resumable downloads**: Both native (`Range` + `If-Range` + `ETag` verification) and browser Transformers.js (`OPFS` + `Range` + `ETag` verification for files >= 8 MB) pause automatically when offline or below `AI_CONFIG.browser.download.minBytesPerSec` and resume when connectivity recovers. Keys: `{ minBytesPerSec, windowSec, resumeDelaySec, maxIdleRetries, heldRetrySec }`.

> Without `catalyst-ai` installed, `useAI` logs a console error and returns a hook whose `error` is registry code [`AI-010`](https://github.com/tata1mg/catalyst-core/blob/main/errors/AI/AI-010.md) (`"useAI requires catalyst-ai, which is not installed. Run: npm install catalyst-ai"`), with `generate()` resolving `{ output: "", error }`. `useVision`, `useTranscribe`, and `useAgent` surface the same error via their `error` field. See [Choosing a Hook](/content/Catalyst%20AI/choosing-a-hook).

## `useVision`

Read an image into typed data validated against a JSON Schema subset (`type`, `properties`, `required`, `items`, `enum`, `nullable`). Uses `useCamera` / file input externally and calls `scan(photo)`. Defaults `provider` to `"auto"` (respects `policy.cloudMedia`). Retries invalid replies up to `maxAttempts` (default `2`) and raises `VisionError` (`VISION_INVALID_OUTPUT`) on failure.

## `useAgent`

Runtime tool-calling loop built on `useAI({ provider: "auto" })`: `useAgent({ instructions, tools, limits: { maxSteps, maxSpendUsd, maxInvalid, maxResultChars } })`. Returns `{ run, status, steps, pendingConfirmation, approve, deny, cancel, output, error, spentUsd, route }`. Tools with `sideEffect: true` pause in `awaiting-confirmation` until `approve()` or `deny()`.

## `usePipeline`

Typed multi-stage composition (`usePipeline(stages, { maxCostUsd, cloudPolicy })` and `runPipeline(stages, input, options)`). Stage factories: `transcribeStage`, `jsonStage`, `imageStage`, `speechStage`, `codeStage` (types: `audio`, `text`, `json`, `image`, `audio-out`). Cloud stages (`{ cloud: true }`) enforce `cloudPolicy` (`"deny"` by default for audio-derived data, `"allow"` otherwise) and `maxCostUsd` before starting each stage.

## `useTranscribe`

Speech-to-text from a recording (`transcribe(source)`) or the microphone (`listen(consent?)`). Inside the iOS/Android apps with `platformSpeech` enabled, defaults to the device's on-device recogniser (`"platform-speech"`) first, then falls back to `"recorder"` routed through `AI_CONFIG.routing` when unavailable or opted out (`routing: { platformSpeech: false }`).

## Image & Speech Generation Helpers

`"catalyst-core/hooks"` also re-exports `useImageGen`, `requestImage`, `useSpeech`, `requestSpeech`, `useLiveTranscribe`, `registerDeviceImageEngine`, `deviceImageSupport`, and `unloadDeviceImage` from `aiGeneration.js`.
