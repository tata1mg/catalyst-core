---
title: "AI Agents & Typed Multi-Stage Pipelines"
sidebar_label: "Agents & Pipelines"
description: "Build guarded tool-calling agents with useAgent boundary fencing and compose typed audio/text/JSON/image/speech workflows with usePipeline."
slug: agents-and-pipelines
id: agents-and-pipelines
---

# AI Agents & Typed Multi-Stage Pipelines

Use `useAgent` when a model should choose which of your functions to call under explicit confirmation and step limits. Use `usePipeline` (or `runPipeline`) when you want a deterministic, typed chain of stages with cost caps and audio taint protection.

## Tool-Calling Agents (`useAgent`)

`useAgent` runs a bounded loop on top of `useAI({ provider: "auto" })`:

- **Boundary fencing:** Tool outputs are wrapped inside randomized `DATA-<hex>` delimiters to reduce prompt injection from untrusted tool results.
- **Default safety limits:** `maxSteps: 8`, `maxInvalid: 2`, `maxResultChars: 4000`, plus optional `maxSpendUsd`.
- **Human-in-the-loop approvals:** Tools marked `sideEffect: true` pause in `status === "awaiting-confirmation"` until you call `approve(id)` or `deny(id)`.

```jsx
import { useAgent } from "catalyst-core/hooks";

const tools = [
  {
    name: "get_order",
    description: "Look up an order by ID.",
    schema: {
      type: "object",
      required: ["orderId"],
      properties: { orderId: { type: "string" } },
    },
    run: async ({ orderId }) => ({ id: orderId, status: "shipped" }),
  },
  {
    name: "cancel_order",
    description: "Cancel a pending order.",
    sideEffect: true,
    schema: {
      type: "object",
      required: ["orderId"],
      properties: { orderId: { type: "string" } },
    },
    run: async ({ orderId }) => ({ id: orderId, cancelled: true }),
  },
];

export function SupportAgent() {
  const { run, status, pendingConfirmation, approve, deny, output, error } = useAgent({
    instructions: "Help the user inspect or cancel orders.",
    tools,
    limits: { maxSteps: 8, maxSpendUsd: 0.05 },
  });

  return (
    <div>
      <button onClick={() => run("Check order #42")}>Run agent</button>
      {status === "awaiting-confirmation" && pendingConfirmation && (
        <div>
          <p>Allow {pendingConfirmation.name}?</p>
          <button onClick={() => approve(pendingConfirmation.id)}>Approve</button>
          <button onClick={() => deny(pendingConfirmation.id)}>Deny</button>
        </div>
      )}
      {error && <p role="alert">{error.message}</p>}
      <p>{output}</p>
    </div>
  );
}
```

## Typed Multi-Stage Pipelines (`usePipeline` / `runPipeline`)

Compose stages with strict input/output types (`audio`, `text`, `json`, `image`, `audio-out`):

- `transcribeStage(fn, { name?, cloud? })` — `audio` → `text` (marks output as **audio-tainted**).
- `jsonStage({ schema, generate, name?, instructions?, cloud? })` — `text` → validated `json` (retries once on invalid JSON).
- `imageStage({ requestImage, prompt, name?, cloud?, cost?, images? })` — `json` → `image`.
- `speechStage(fn, { name?, cloud? })` — `text` → `audio-out`.
- `codeStage(name, input, output, fn)` — deterministic local transform.

```javascript
import {
  runPipeline,
  transcribeStage,
  jsonStage,
  codeStage,
} from "catalyst-core/hooks";

const stages = [
  transcribeStage(async (audio) => ({ text: await transcribeAudio(audio) })),
  codeStage("trim", "text", "text", (text) => text.trim()),
  jsonStage({
    schema: {
      type: "object",
      required: ["summary"],
      properties: { summary: { type: "string" } },
    },
    generate: (prompt) => callLocalLLM(prompt),
  }),
];

const result = await runPipeline(stages, recording, {
  maxCostUsd: 0.1,
  cloudPolicy: "deny",
});
```

Any stage that runs after `transcribeStage` inherits audio taint, so cloud stages default `cloudPolicy` to `"deny"` unless you explicitly override it.

## Related Docs

- [Routing & Privacy Policy](/content/Catalyst%20AI/routing-and-privacy)
- [AI Hooks Reference](/content/API%20Reference/Hooks/ai-hooks)
- [Catalyst AI Recipes](/content/Catalyst%20AI/recipes)
