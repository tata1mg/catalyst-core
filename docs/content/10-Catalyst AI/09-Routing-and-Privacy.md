---
title: "AI Routing, Cost & Privacy Policy"
sidebar_label: "Routing & Privacy"
description: "Configure AI_CONFIG.routing for provider: auto across 5 platforms, privacy gates for cloud and media, EMA observed latency, and consent prompts."
slug: routing-and-privacy
id: routing-and-privacy
---

# AI Routing, Cost & Privacy Policy

Setting `provider: "auto"` lets Catalyst choose between on-device and cloud candidates based on platform availability, privacy policy, latency, speed, and cost — never sending sensitive media or unexpected cloud requests silently.

## Supported Platforms

Configure `AI_CONFIG.routing.onDevice` per target platform:

- `ios` — native iOS app shell
- `android` — native Android app shell
- `web-desktop` — desktop browser
- `web-mobile` — mobile browser
- `web` — shared fallback for both desktop and mobile web

## Policy Objectives & Privacy Defaults

| Field | Values | Default |
| --- | --- | --- |
| `policy.objective` | `"balanced"`, `"cost"`, `"latency"`, `"speed"`, `"order"` | `"balanced"` |
| `policy.order` | Ordered candidate IDs when `objective: "order"` | — |
| `policy.constraints` | `{ maxLatencyMs, minTps, maxCostUsd }` | optional |
| `policy.cloud` | `"allow"`, `"ask"`, `"deny"` | `"ask"` |
| `policy.cloudMedia` | `"allow"`, `"ask"`, `"deny"` | `"deny"` |
| `policy.autoDownload` | `boolean` | `false` |

```json title="config/config.json"
{
  "AI_CONFIG": {
    "enabled": true,
    "routing": {
      "policy": {
        "objective": "balanced",
        "cloud": "ask",
        "cloudMedia": "deny",
        "autoDownload": false,
        "constraints": { "maxCostUsd": 0.02 }
      },
      "onDevice": {
        "ios": [{ "provider": "foundation-models" }, { "provider": "litert" }],
        "android": [{ "provider": "litert" }],
        "web-desktop": [{ "provider": "prompt-api" }, { "provider": "transformers", "model": "onnx-community/gemma-4-E2B-it-ONNX" }]
      },
      "cloud": [{ "provider": "gemini" }, { "provider": "openai" }]
    }
  }
}
```

## Consent Flow (`ask` / `deny` / `generateWithConsent`)

When `route.action === "ask"`, show a user confirmation before replaying the call with explicit consent:

```jsx
import { useAI } from "catalyst-core/hooks";

export function ConsentAwareAI() {
  const { generate, generateWithConsent, decide, route, output, error } = useAI({
    provider: "auto",
  });

  const handleAsk = async (prompt) => {
    const decision = decide({ messages: [{ role: "user", content: prompt }] });
    if (decision.action === "ask") {
      await generateWithConsent(
        { messages: [{ role: "user", content: prompt }] },
        { cloud: true }
      );
      return;
    }
    await generate({ messages: [{ role: "user", content: prompt }] });
  };

  return (
    <div>
      <button onClick={() => handleAsk("Explain PPR")}>Ask</button>
      {route && <small>Selected: {route.candidate?.provider} ({route.reason})</small>}
      {error && <p>{error.message}</p>}
      <p>{output}</p>
    </div>
  );
}
```

## Observed Performance (EMA)

Catalyst tracks an exponential moving average (EMA) of real device latency and tokens-per-second in `localStorage["catalyst.ai.routing.observed"]`, feeding subsequent `provider: "auto"` scoring decisions.

## Media Privacy & Audio Taint

- Media inputs sent to cloud candidates fail immediately with `cloud-media-not-allowed` when `policy.cloudMedia` is `"deny"`.
- In `usePipeline`, once data passes through an audio stage, derived stages inherit an **audio taint** flag and default `cloudPolicy` to `"deny"` so transcripts cannot accidentally leave the device.

## Related Docs

- [Cloud Providers & Server Routes](/content/Catalyst%20AI/cloud-providers-and-server)
- [AI Agents & Typed Pipelines](/content/Catalyst%20AI/agents-and-pipelines)
- [AI Hooks Reference](/content/API%20Reference/Hooks/ai-hooks)
