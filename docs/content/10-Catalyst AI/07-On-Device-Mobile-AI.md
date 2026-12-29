---
title: "On-Device Mobile AI: LiteRT-LM & iOS"
sidebar_label: "On-Device Mobile AI"
description: "Run Gemma 4 E2B, Qwen3, Apple Foundation Models, and on-device speech recognition inside Catalyst Android and iOS apps with zero cloud calls."
slug: on-device-mobile-ai
id: on-device-mobile-ai
---

# On-Device Mobile AI: LiteRT-LM & iOS

Catalyst universal apps can run LLMs and speech recognition directly on the phone inside your React codebase using `provider: "native"`, `"litert"`, or `"foundation-models"`.

> **Important privacy note:** When the native bridge is **unavailable** (for example in a plain browser), `provider: "native"`, `"litert"`, and `"foundation-models"` fall back to cloud for text and reject media with `cloud-media-not-allowed`. Check `isNative` or use `provider: "auto"` with `policy.cloud: "deny"` when strict on-device execution is required.

## Enable Native AI in `config/config.json`

```json title="config/config.json"
{
  "WEBVIEW_CONFIG": {
    "ai": {
      "enabled": true
    }
  }
}
```

Rebuild the Android or iOS app after enabling `WEBVIEW_CONFIG.ai.enabled` so Gradle / SwiftPM sync the `catalyst-ai` native module.

## Android Runtime (LiteRT-LM)

- **Artifact:** `com.google.ai.edge.litertlm:litertlm-android:0.13.1` (pinned — `0.14.0` introduced an OpenCL sampler regression).
- **Minimum SDK:** `minSdk 24`.
- **Supported models:** `gemma-4-E2B` (~2.59 GB), `qwen3-0.6B` (~614 MB, experimental).
- **Execution:** 4-tier GPU → CPU fallback served through a local Ktor SSE server inside the Android shell.
- **Speech recognition:** `SpeechRecognizer.createOnDeviceSpeechRecognizer` on Android API 31+.

## iOS Runtime (LiteRT-LM + Apple Foundation Models)

- **LiteRT-LM:** Vendored `LiteRTLM` (`google-ai-edge/LiteRT-LM` `v0.17.1`, `CLiteRTLM.xcframework.zip` ~120 MB). **Apple Silicon Mac is required for the iOS Simulator.**
- **Memory entitlement:** Enables `com.apple.developer.kernel.increased-memory-limit` so larger quantized models stay resident.
- **Apple Foundation Models:** Weakly linked for **iOS 26+** (~4,096 token context window) via `FallbackEngine`. When `provider: "native"` runs on iOS, Catalyst picks LiteRT-LM if already downloaded, else Apple Foundation Models if available, else LiteRT-LM.
- **Speech recognition:** `SFSpeechRecognizer` with `requiresOnDeviceRecognition = true`.

## React Usage & Download Progress

```jsx
import { useAI } from "catalyst-core/hooks";

export function OnDeviceAssistant() {
  const {
    generate,
    output,
    loading,
    streaming,
    isNative,
    modelReady,
    nativeDownloadProgress,
    nativeLogs,
    error,
  } = useAI({ provider: "litert" });

  return (
    <div>
      {!isNative && <p>Running outside the native shell — cloud fallback active.</p>}
      {!modelReady && nativeDownloadProgress && (
        <p>{nativeDownloadProgress.phase}: {nativeDownloadProgress.percent}%</p>
      )}
      <button
        disabled={loading || streaming}
        onClick={() => generate({ messages: [{ role: "user", content: "Draft a 2-line reminder." }] })}
      >
        Run on phone
      </button>
      {error && <p role="alert">{error.message}</p>}
      <p>{output}</p>
      {nativeLogs.length > 0 && <pre>{nativeLogs.slice(-5).join("\n")}</pre>}
    </div>
  );
}
```

### Engine Caveats

- `genConfig` sampling parameters (`temperature`, `topP`, etc.) are currently ignored on the native engine layer.
- Both Android and iOS use resumable `Range` + `If-Range` + `ETag` model downloads and emit `nativeDownloadProgress.phase`: `"lookup"`, `"cache"`, `"download"`, `"paused"`, or `"engine_init"`.
- Try the full device demo in [`examples/useai`](https://github.com/tata1mg/catalyst-core/tree/main/examples/useai) (including `IOS_DEVICE_TEST.md`).

## Related Docs

- [Browser Web AI](/content/Catalyst%20AI/browser-web-ai)
- [Voice & Speech AI](/content/Catalyst%20AI/voice-and-speech)
- [Routing & Privacy Policy](/content/Catalyst%20AI/routing-and-privacy)
- [Catalyst AI Errors](/content/Catalyst%20AI/errors)
