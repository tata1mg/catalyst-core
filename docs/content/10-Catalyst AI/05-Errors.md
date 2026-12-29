---
title: "Catalyst AI Error Handling and Codes"
sidebar_label: "Errors"
description: "What the Catalyst AI hooks do when a model, permission or feature is missing, the rules they follow, and where to find each error code."
slug: errors
id: errors
---

# Errors

`useAI`, `useVision`, `useTranscribe` and `useAgent` report a problem through `error`. Problems the framework recognises (a missing package, a bad request, a native or
worker failure) are registry errors with a `code` you can test and a `message` that says what to do. A cloud request that the server rejects, or that fails on the
network, arrives as a plain error whose message holds the HTTP status and the reason, without a `code`: show the message.
`useImageGen`, `useSpeech` and `useLiveTranscribe` report a plain string in `error` instead (the string still says what to do), and `requestImage` and `requestSpeech`
throw. This page lists what you can see
and why.

## When something is missing

When a requirement is missing, the AI hooks report it through `error`. What is missing decides what you get:

| What is missing | What you see | Code |
|-----------------|--------------|------|
| `catalyst-ai` is not installed | `error` says to run `npm install catalyst-ai`; `generate()` returns that error. Logged once to the console | [`AI-010`](/errors/AI/AI-010) |
| The provider has no key, or AI is switched off on the server | An error from the route that says which | [`AI-001`](/errors/AI/AI-001), [`AI-002`](/errors/AI/AI-002) |
| The page is not inside the native app (for `native`, `litert`, `foundation-models`) | `error` explains that the bridge is unavailable. With `provider: "auto"` the hook picks another model instead | [`AI-004`](/errors/AI/AI-004) |
| The browser has no WebGPU, or the worker could not start | `error` with the reason; the other models are still available | [`AI-008`](/errors/AI/AI-008), [`AI-009`](/errors/AI/AI-009) |
| Microphone permission was refused | `error.code` is `PERMISSION_DENIED`, not a generic failure | |
| The shell is too old to know a command (iOS) | The hook answers at once that the feature is unavailable. It does not wait | |
| `web-txt2img` is not installed (on-device pictures) | "On-device image generation needs the web-txt2img package. Install it with: npm i web-txt2img @xenova/transformers onnxruntime-web" | |
| Media sent when `policy.cloudMedia` is `"deny"` | Rejected client-side before upload | `cloud-media-not-allowed` |

## Complete `AI-*` Error Code Reference

| Code | Meaning |
| --- | --- |
| [`AI-000`](/errors/AI/AI-000) | AI provider request failed |
| [`AI-001`](/errors/AI/AI-001) | AI is disabled (`AI_CONFIG.enabled` is not `true`) |
| [`AI-002`](/errors/AI/AI-002) | AI provider not configured |
| [`AI-003`](/errors/AI/AI-003) | Invalid AI request body |
| [`AI-004`](/errors/AI/AI-004) | Native AI bridge unavailable |
| [`AI-005`](/errors/AI/AI-005) | Native AI stream not ready |
| [`AI-006`](/errors/AI/AI-006) | Native AI request failed |
| [`AI-007`](/errors/AI/AI-007) | Native AI reported an error |
| [`AI-008`](/errors/AI/AI-008) | Web AI worker unavailable |
| [`AI-009`](/errors/AI/AI-009) | Web AI worker crashed |
| [`AI-010`](/errors/AI/AI-010) | `catalyst-ai` is not installed |

### Typed Hook Errors

- **`VisionError` (`useVision`):** `VISION_SOURCE`, `VISION_UNAVAILABLE`, `VISION_INVALID_OUTPUT` (check `error.problems`).
- **`TranscribeError` (`useTranscribe`):** `TRANSCRIBE_SOURCE`, `TRANSCRIBE_DECODE`, `TRANSCRIBE_UNAVAILABLE`, `TRANSCRIBE_SPEECH`, `TRANSCRIBE_NO_SPEECH`.

Check `error.code` and show `error.message`: it already says what to do.

```javascript
const { error } = useAI({ provider: "litert" });

if (error?.code === "AI-004") return <p>On-device AI needs the app.</p>;
```

## Rules the AI hooks follow

These are checked by tests for the AI hooks:

1. **Importing does not need the package.** Only calling an AI hook does.
2. **A missing requirement is reported, not thrown during render.** The hook returns `error` (a registry error with a code and a suggested
   action, or a string for the picture, speech and live hooks) and its action (`generate`, `scan`, `transcribe`, `run`) returns an error result.
3. **Fallbacks are chosen by you, not by surprise.** Where a fallback exists (`auto` routing picks another model) it is named in
   [Choosing a Hook](/content/Catalyst%20AI/choosing-a-hook). Nothing leaves the device unless your policy allows it.
4. **`cancel()` stops the work**, and a call that was replaced does not overwrite the newer one.

## Related

- [Hooks reference](/content/API%20Reference/hooks): every hook's return values and examples, and which platforms support it.
- Error codes: browse every `AI-*` code in the [error reference](/errors#AI).
