---
title: "Image Generation & Structured Vision"
sidebar_label: "Image Gen & Vision"
description: "Extract typed JSON from photos with useVision and generate or edit images via OpenAI, Gemini, or on-device sd-turbo using useImageGen and requestImage."
slug: image-generation-and-vision
id: image-generation-and-vision
---

# Image Generation & Structured Vision

Read camera photos or uploads into validated JSON with `useVision`, and generate or edit images in the cloud or locally in the browser with `useImageGen` and `requestImage`.

## Structured Vision (`useVision`)

`useVision` pairs camera/file inputs with a JSON Schema subset (`type`, `properties`, `required`, `items`, `enum`, `nullable`), automatically resizing images to **`1536 px` JPEG** before inference and validating responses with up to `maxAttempts` retries (default `2`):

- Defaults `provider` to `"auto"` and strictly respects `policy.cloudMedia` (`"deny"` by default).
- Emits `VisionError` codes: `VISION_SOURCE`, `VISION_UNAVAILABLE`, `VISION_INVALID_OUTPUT` (with `.problems`).

```jsx
import { useVision } from "catalyst-core/hooks";

const receiptSchema = {
  type: "object",
  required: ["merchant", "total"],
  properties: {
    merchant: { type: "string" },
    total: { type: "number" },
  },
};

export function ReceiptScanner() {
  const { scan, error } = useVision({
    schema: receiptSchema,
    instructions: "Extract the merchant name and grand total.",
  });

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const data = await scan(file);
    console.log("Parsed receipt:", data);
  };

  return (
    <div>
      <input type="file" accept="image/*" onChange={onFile} />
      {error && <p role="alert">{error.message}</p>}
    </div>
  );
}
```

## Cloud Image Generation (`useImageGen` & `requestImage`)

```jsx
import { useImageGen } from "catalyst-core/hooks";

export function ImageCreator() {
  const { generate, images, loading, error } = useImageGen({
    provider: "openai",
  });

  return (
    <div>
      <button disabled={loading} onClick={() => generate("Minimal purple catalyst icon")}>
        Generate
      </button>
      {error && <p role="alert">{error}</p>}
      {images?.[0]?.url && <img src={images[0].url} alt="Generated" />}
    </div>
  );
}
```

- Pass `images` in `requestImage({ prompt, images })` to perform image editing.
- Gemini enforces `n: 1` and `"auto"` size.
- Responses include `cost` and `costPartial` derived from `AI_CONFIG.pricing`.

## On-Device Image Generation (`provider: "device"`)

Install the optional browser engine (`web-txt2img@^0.3.1`, `onnxruntime-web@^1.18.0`, `@xenova/transformers`) and register it once:

```javascript
import {
  registerDeviceImageEngine,
  deviceImageSupport,
  requestImage,
  unloadDeviceImage,
} from "catalyst-core/hooks";

registerDeviceImageEngine(() => import("web-txt2img"));

const { available, reason } = await deviceImageSupport();
if (available) {
  const result = await requestImage({
    provider: "device",
    prompt: "Isometric crystal cube",
    seed: 42,
    onProgress: (p) => console.log(p),
  });
  console.log(result.images[0].url);
  await unloadDeviceImage(); // frees GPU/RAM while keeping OPFS/browser cache
} else {
  console.warn("Device image generation unavailable:", reason);
}
```

## Related Docs

- [Browser Web AI](/content/Catalyst%20AI/browser-web-ai)
- [Cloud Providers & Server Routes](/content/Catalyst%20AI/cloud-providers-and-server)
- [AI Hooks Reference](/content/API%20Reference/Hooks/ai-hooks)
