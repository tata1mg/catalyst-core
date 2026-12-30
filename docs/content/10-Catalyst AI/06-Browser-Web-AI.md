---
title: "Browser Web AI: WebGPU & Prompt API"
sidebar_label: "Browser Web AI"
description: "Run LLMs, Whisper speech recognition, and sd-turbo image generation in the browser using Transformers.js, WebGPU, OPFS caching, and Chrome Prompt API."
slug: browser-web-ai
id: browser-web-ai
---

# Browser Web AI: WebGPU & Prompt API

Catalyst AI runs models directly in the user's browser through two local engines: **Transformers.js** (`provider: "transformers"`, experimental) and **Chrome's built-in Prompt API** (`provider: "prompt-api"`). Neither sends prompts to your server once weights are downloaded.

## 1. Transformers.js (`provider: "transformers"`)

Catalyst loads `@huggingface/transformers@4.2.0` from jsDelivr inside a dedicated Web Worker (`https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.2.0/dist/transformers.min.js`). If your app enforces a strict CSP, allow `https://cdn.jsdelivr.net` in `script-src` and `worker-src` (and Hugging Face model hosts in `connect-src`).

| Workload | Recommended dtype / Backend | Approximate Size & Notes |
| --- | --- | --- |
| **Gemma 4 text / multimodal** | `q4f16`, **WebGPU only** | ~3.4–4.4 GB cached in OPFS |
| **Whisper / Moonshine ASR** | `q8`, WebGPU + WASM fallback | Used by `useTranscribe` / audio workloads |
| **General text generation** | `q4f16` (WebGPU) / `q4` | `model` option is required for `"transformers"` |

```jsx
import { useAI } from "catalyst-core/hooks";

export function BrowserChat() {
  const {
    generate,
    output,
    loading,
    streaming,
    modelReady,
    downloadProgress,
    downloadPaused,
    downloadPauseReason,
    error,
  } = useAI({
    provider: "transformers",
    model: "onnx-community/gemma-4-E2B-it-ONNX",
  });

  return (
    <div>
      {!modelReady && downloadProgress && (
        <p>Downloading {downloadProgress.file}: {downloadProgress.percent}%</p>
      )}
      {downloadPaused && <p>Download paused ({downloadPauseReason}) — will resume automatically.</p>}
      <button
        disabled={loading || streaming}
        onClick={() => generate({ messages: [{ role: "user", content: "Summarize SSR in one sentence." }] })}
      >
        Generate locally
      </button>
      {error && <p role="alert">{error.message}</p>}
      <p>{output}</p>
    </div>
  );
}
```

### OPFS Resumable Model Caching

Files **≥ 8 MB** are stored in the Origin Private File System (`catalyst-ai-models`) with HTTP `Range` + `ETag` verification and **30-day eviction**:

- Downloads pause automatically when offline (`useNetworkStatus`) or below `AI_CONFIG.browser.download.minBytesPerSec`.
- Configure thresholds in `config/config.json`:

```json title="config/config.json"
{
  "AI_CONFIG": {
    "enabled": true,
    "browser": {
      "download": {
        "minBytesPerSec": 50000,
        "windowSec": 10,
        "resumeDelaySec": 3,
        "maxIdleRetries": 3,
        "heldRetrySec": 30
      }
    }
  }
}
```

## 2. Chrome Prompt API (`provider: "prompt-api"`)

Uses Chrome's built-in `window.LanguageModel` runtime with zero app-hosted weight downloads:

- **Desktop Chrome only** (requires ~22 GB free disk space; English-only support in current builds).
- Always call the first `generate()` from a **user gesture** so Chrome can start the model download.
- Pass `temperature` and `topK` **together** if customizing sampling, and use `genConfig.responseConstraint` for structured JSON output.

```jsx
import { useAI } from "catalyst-core/hooks";

export function PromptApiButton() {
  const { generate, output, error } = useAI({ provider: "prompt-api" });

  return (
    <>
      <button
        onClick={() =>
          generate({
            messages: [{ role: "user", content: "Return a short greeting." }],
            genConfig: { temperature: 0.4, topK: 3 },
          })
        }
      >
        Ask Chrome AI
      </button>
      {error && <p>{error.message}</p>}
      <p>{output}</p>
    </>
  );
}
```

## 3. On-Device Image Generation (`web-txt2img`)

Install the optional browser image stack:

```bash
npm install web-txt2img onnxruntime-web @xenova/transformers
```

Catalyst configures Vite `worker: { format: "es" }` automatically for `web-txt2img@^0.3.1` + `onnxruntime-web@^1.18.0` (`sd-turbo`, `512×512`). Register the loader once before calling `requestImage({ provider: "device", ... })` — see [Image Generation & Structured Vision](/content/Catalyst%20AI/image-generation-and-vision).

## Related Docs

- [On-Device Mobile AI](/content/Catalyst%20AI/on-device-mobile-ai)
- [Routing & Privacy Policy](/content/Catalyst%20AI/routing-and-privacy)
- [AI Hooks Reference](/content/API%20Reference/Hooks/ai-hooks)
