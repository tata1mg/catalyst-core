---
title: "Catalyst useAI Hook API"
sidebar_label: "AI Hooks (useAI)"
description: "Catalyst AI hook reference for model routing, vision, transcription, agents, pipelines, image generation, and speech synthesis."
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

> Without `catalyst-ai` installed, `useAI` logs a console error and returns a hook whose `error` is registry code [`AI-010`](/errors/AI/AI-010) (`"useAI requires catalyst-ai, which is not installed. Run: npm install catalyst-ai"`), with `generate()` resolving `{ output: "", error }`. `useVision`, `useTranscribe`, and `useAgent` surface the same error via their `error` field. See [Choosing a Hook](/content/Catalyst%20AI/choosing-a-hook).

## `useVision`

Use `useVision<T>({ schema, instructions?, maxAttempts?, ...aiOptions })` to read an image into typed data validated against a JSON Schema subset (`type`, `properties`, `required`, `items`, `enum`, `nullable`). Images are resized to `1536 px` JPEG before inference, and `provider` defaults to `"auto"` (respects `policy.cloudMedia`).

| Option / Return | Type | Notes |
| --- | --- | --- |
| `schema` | `Schema` | JSON Schema subset used to validate model output |
| `instructions` | `string?` | Additional prompt guidance for extraction |
| `maxAttempts` | `number?` | Retry ceiling for invalid JSON replies (default `2`) |
| `scan(source, consent?)` | `Promise<T \| null>` | Runs inference on a `File`, `Blob`, or image URL |
| `error` | `VisionError \| null` | `VISION_SOURCE`, `VISION_UNAVAILABLE`, or `VISION_INVALID_OUTPUT` (with `.problems`) |

See [Image Generation & Structured Vision](/content/Catalyst%20AI/image-generation-and-vision).

## `useAgent`

Runtime tool-calling loop built on `useAI({ provider: "auto" })` with randomized `DATA-<hex>` boundary fencing around tool results.

| Option / Return | Type | Notes |
| --- | --- | --- |
| `instructions` | `string` | System instructions for the agent loop |
| `tools` | `AgentTool[]` | Tool definitions (`name`, `description`, `schema`, `run`, optional `sideEffect: true`) |
| `limits` | `object?` | `{ maxSteps: 8, maxInvalid: 2, maxResultChars: 4000, maxSpendUsd? }` |
| `run(goal)` / `cancel()` | `fn` | Start or abort an agent run |
| `status` | `string` | `"idle"`, `"running"`, `"awaiting-confirmation"`, `"done"`, `"error"` |
| `steps` / `output` / `spentUsd` / `route` | `array / string / number / object` | Step trace, final response, accumulated USD spend, and route decision |
| `pendingConfirmation` / `approve(id)` / `deny(id)` | `object / fn` | Human-in-the-loop gate for `sideEffect: true` tools |

See [AI Agents & Typed Pipelines](/content/Catalyst%20AI/agents-and-pipelines).

## `usePipeline`

Typed multi-stage composition (`usePipeline(stages, { maxCostUsd, cloudPolicy })` and `runPipeline(stages, input, options)`). Stage factories: `transcribeStage`, `jsonStage`, `imageStage`, `speechStage`, `codeStage` (types: `audio`, `text`, `json`, `image`, `audio-out`).

| Option / Return | Type | Notes |
| --- | --- | --- |
| `maxCostUsd` | `number?` | Budget guard checked before each stage |
| `cloudPolicy` | `"allow" \| "deny"` | Defaults to `"deny"` for audio-tainted stages, `"allow"` otherwise |
| `run(input)` | `Promise<PipelineResult>` | Executes the stage list and tracks `steps` and `spentUsd` |
| `status` / `error` | `string / Error \| null` | Execution status and stage/policy failure details |

## `useTranscribe`

Use `useTranscribe({ language, chunkSeconds, maxSeconds, ...aiOptions } = {})` for speech-to-text from a recording (`transcribe(source)`) or the microphone (`listen(consent?)`). Inside iOS/Android shells with `platformSpeech` enabled, defaults to the OS on-device recognizer before falling back to `"recorder"` routed through `AI_CONFIG.routing` (opt out with `routing: { platformSpeech: false }`).

| Option / Return | Type | Notes |
| --- | --- | --- |
| `language` / `chunkSeconds` / `maxSeconds` | `string / number` | Recognition locale and recording chunking limits |
| `transcribe(source)` / `listen(consent?)` | `fn` | Transcribe an audio file/blob or capture live mic input |
| `text` / `result` / `error` | `string / TranscribeResult / TranscribeError` | Output text, structured result, and typed failure |

See [Voice & Speech AI](/content/Catalyst%20AI/voice-and-speech).

## `VisionError`

`new VisionError(message, code, problems = [])` creates an `Error` with a machine-readable `code` and a list of schema problems. Codes are `VISION_SOURCE`, `VISION_UNAVAILABLE`, and `VISION_INVALID_OUTPUT`. For example, test `vision.error instanceof VisionError` before reading `vision.error.problems`.

## `TranscribeError`

`new TranscribeError(message, code)` creates an `Error` with a transcription failure code: `TRANSCRIBE_SOURCE`, `TRANSCRIBE_DECODE`, `TRANSCRIBE_UNAVAILABLE`, `TRANSCRIBE_SPEECH`, or `TRANSCRIBE_NO_SPEECH`. For example, test `transcription.error instanceof TranscribeError` before reading its `code`.

## `runPipeline`

`runPipeline(stages, input, { signal, onStep, maxCostUsd, cloudPolicy } = {})` runs matching typed stages outside React. It resolves a `PipelineResult` with `status`, `steps`, and `spentUsd`; `output` is present on success. An invalid stage list or spend cap rejects. Invalid input values and stage failures resolve with `status: "error"` and an `error`. Example: `await runPipeline([codeStage("trim", "text", "text", (text) => text.trim())], " note ")`.

### `codeStage`

`codeStage(name, input, output, fn)` creates a stage with the named input/output types. The callback receives `(value, ctx)` and returns a value or promise. Errors thrown by the callback become pipeline errors. Example: `codeStage("trim", "text", "text", (text) => text.trim())`.

### `transcribeStage`

`transcribeStage(fn, { name, cloud } = {})` creates an audio-to-text stage. The callback receives `(audio, ctx)` and returns a string or `{ text, costUsd? }`, directly or in a promise. A callback failure ends the stage. Example: `transcribeStage((audio) => transcribeAudio(audio), { cloud: true })`.

### `jsonStage`

`jsonStage({ schema, generate, name, instructions, cloud })` creates a text-to-JSON stage. `generate(prompt, ctx)` returns a string or a result with `output` or `text`. The stage extracts JSON and validates it against `schema`. A second invalid reply after one corrective retry ends the stage with an error. Example: `jsonStage({ schema: { type: "string" }, generate: (prompt) => generateText(prompt) })`.

### `imageStage`

`imageStage({ requestImage, prompt, name, cloud, cost, requestOptions, images })` creates a JSON-to-image stage. The `prompt` function derives text from the input. The optional `images` function derives edit inputs, and `cost` overrides the response cost for budget tracking. The stage defaults to cloud and returns the first image. An empty image response fails the stage. Example: `imageStage({ requestImage, prompt: (item) => item.caption })`.

### `speechStage`

`speechStage(fn, { name, cloud } = {})` creates a text-to-audio stage. The callback receives `(text, ctx)` and returns an audio value such as a URL, or a promise for that value. Errors thrown by the callback become pipeline errors. Example: `speechStage(async (text, ctx) => (await requestSpeech({ text, signal: ctx.signal })).audio, { cloud: true })`.

## Image & Speech Generation Helpers

Import these symbols from `catalyst-core/hooks`. Their implementation requires a compatible `catalyst-ai` installation in the browser build.

### `requestImage`

`requestImage({ prompt, basePath, provider, model, size, n, images, signal, onProgress, seed })` resolves `{ images, usage, model, cost, costPartial }`. Each image has `mimeType`, base64 `data`, and a data `url`. Pass an input image list to request an edit. `provider` defaults to `"openai"`; `"device"` uses a registered engine and supports `onProgress` and `seed`. Invalid inputs and failed requests reject. Example: `await requestImage({ prompt: "A blue pencil" })`.

### `requestSpeech`

`requestSpeech({ text, basePath, provider, model, voice, format, signal })` resolves `{ audio, usage, model }`. Play `audio.url` or use the base64 `audio.data`. Empty text, provider failures, and missing audio reject. Example: `await requestSpeech({ text: "The timer is ready", voice: "alloy" })`.

### `useImageGen`

`useImageGen({ basePath, provider, model, size, n } = {})` returns `generate(prompt, overrides?)`, `cancel`, `reset`, and the latest `images`, `loading`, `error`, and `usage`. `generate` resolves a result with images or an error message. Example: `const art = useImageGen({ provider: "openai" })`, then `art.generate("A blue pencil")` from an event handler.

### `useSpeech`

`useSpeech({ basePath, provider, model, voice, format } = {})` returns `speak(text, overrides?)`, `cancel`, `reset`, and the latest `audio`, `url`, `loading`, `error`, and `usage`. `speak` resolves a result with audio or an error message. Example: `const speech = useSpeech({ voice: "alloy" })`, then `speech.speak("Ready")` from an event handler.

### `useLiveTranscribe`

`useLiveTranscribe({ basePath, model, onFinished } = {})` streams the microphone to Gemini Live. It returns `start`, `stop`, `cancel`, `state`, `listening`, `partial`, `text`, `level`, `seconds`, and `error`. `stop()` resolves the transcript; permission and connection failures surface in `error`. Example: `const live = useLiveTranscribe({ onFinished: (text) => setNote(text) })`, then call `live.start()` from a button.

### `registerDeviceImageEngine`

`registerDeviceImageEngine(loader, { wasmPaths } = {})` synchronously registers an async loader for `provider: "device"`. The optional `wasmPaths` is a directory URL prefix ending in `/`. Pass `null` to clear the registration. A loader failure surfaces when the engine is used. Example: `registerDeviceImageEngine(() => import("web-txt2img"))`.

### `deviceImageSupport`

`deviceImageSupport()` resolves `{ available, reason? }`. Unavailable results explain missing WebGPU, a missing or incompatible `catalyst-ai` installation, or an engine that could not load. Example: `const { available } = await deviceImageSupport()`.

### `unloadDeviceImage`

`unloadDeviceImage()` resolves `void` after releasing an initialized device model from memory. Cached downloads remain. Missing loaders and unavailable models are treated as no-ops; an engine unload failure can reject. Example: `await unloadDeviceImage()`.
