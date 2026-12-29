---
title: "Cloud AI Providers & Server Routes"
sidebar_label: "Cloud Providers & Server"
description: "Configure OpenAI, Gemini, and Anthropic on the Catalyst Express /ai router, including request limits, timeouts, media caps, and CLI pricing overrides."
slug: cloud-providers-and-server
id: cloud-providers-and-server
---

# Cloud AI Providers & Server Routes

When `AI_CONFIG.enabled` is `true` and `catalyst-ai` is installed, Catalyst mounts the cloud proxy router at `AI_CONFIG.basePath` (`"/ai"` by default). Provider API keys stay strictly on the Node server — only safe public metadata is exposed to browsers via `process.env.AI_PUBLIC_CONFIG`.

> **Secure `/ai` before deploying.** The router has no built-in authentication or rate limiting. Protect `AI_CONFIG.basePath` in `server/server.js` inside `addMiddlewares(app)`.

## Mounted Express Endpoints

| Method & Path | Timeout | Purpose |
| --- | --- | --- |
| `GET /ai/providers` | — | Lists configured provider names and default models (never keys) |
| `POST /ai/:provider/stream` | `120 s` | Server-Sent Events (SSE) text/multimodal token streaming |
| `POST /ai/:provider/generate` | `120 s` | Non-streaming JSON text/multimodal completion |
| `POST /ai/:provider/image` | `180 s` | Image generation and editing (`requestImage` / `useImageGen`) |
| `POST /ai/:provider/speech` | `180 s` | Text-to-speech synthesis (`requestSpeech` / `useSpeech`) |
| `POST /ai/gemini/live-token` | `30 s` | Mints ephemeral Gemini Live STT token (`60 s` join window / `15 m` session) |

## Provider Feature Matrix

| Provider | Text API | Stateful Sessions | Images / Speech / PDFs | Notes |
| --- | --- | --- | --- | --- |
| **OpenAI** | Chat Completions & Responses API | Yes | Images + TTS (default voice `"alloy"`) | Supports `responseSchema` |
| **Gemini** | `generateContent` & Interactions API | Yes | Images (`n: 1`, `"auto"` size) + WAV TTS (default voice `"Kore"`) + Live STT | Ephemeral live token via `/ai/gemini/live-token` |
| **Anthropic** | Messages API (`2023-06-01`) | Stateless (`conversationId: null`) | PDFs (`{ type: "document" }`, up to 10 MB × 2) | `responseSchema` maps to `output_config.format`; surfaces refusal stops |

## Request & Media Limits

| Limit | Default | Config / Override |
| --- | --- | --- |
| **JSON body parser limit** | `20 MB` | `AI_CONFIG.maxRequestMB` (range `1`–`100`) |
| **Output token ceiling** | `64,000` | `AI_CONFIG.maxOutputTokens` or `providers.<p>.modelOutputTokenLimits` |
| **Images per request** | Max `4` (≤ `8 MB` each) | `14 MiB` total decoded media cap per request |
| **Audio clips per request** | Max `2` (≤ `10 MB` each) | `14 MiB` total decoded media cap per request |
| **PDFs per request (Anthropic)** | Max `2` (≤ `10 MB` each) | `14 MiB` total decoded media cap per request |

## Example Server Configuration

```json title="config/config.json"
{
  "AI_CONFIG": {
    "enabled": true,
    "basePath": "/ai",
    "maxRequestMB": 20,
    "maxOutputTokens": 64000,
    "providers": {
      "gemini": {
        "apiKey": "",
        "defaultModel": "gemini-3.5-flash",
        "liveModel": "gemini-2.5-flash-native-audio-preview-12-2025"
      },
      "openai": {
        "apiKey": "",
        "defaultModel": "gpt-4.1-mini"
      },
      "anthropic": {
        "apiKey": "",
        "defaultModel": "claude-sonnet-4-5"
      }
    }
  }
}
```

## Pricing Management (`npx catalyst-ai pricing`)

Cost tracking in `useAI`, `requestImage`, and `usePipeline` uses built-in best-effort tables overridden by `AI_CONFIG.pricing`. Inspect or update prices from your terminal:

```bash
npx catalyst-ai pricing              # show pricing for configured models
npx catalyst-ai pricing --all        # show all built-in model rates
npx catalyst-ai pricing --check      # verify no configured models are missing rates
npx catalyst-ai pricing --set <model> ...
npx catalyst-ai pricing --config path/to/config.json
```

## Related Docs

- [Configuration API (`AI_CONFIG`)](/content/API%20Reference/configuration-api#ai_config)
- [Routing & Privacy Policy](/content/Catalyst%20AI/routing-and-privacy)
- [Catalyst AI Errors](/content/Catalyst%20AI/errors)
