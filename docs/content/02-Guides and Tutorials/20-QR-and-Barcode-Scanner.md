---
title: "QR & Barcode Scanner with useVideoStream"
sidebar_label: "QR & Barcode Scanner"
description: "Stream live camera frames with zoom, torch, fps throttling, and ML Kit auto-zoom in Catalyst using useVideoStream for QR and barcode scanning."
slug: qr-and-barcode-scanner
id: qr-and-barcode-scanner
---

# QR & Barcode Scanner with `useVideoStream`

Use `useVideoStream` from `"catalyst-core/hooks"` to build live QR code and barcode scanners inside your Catalyst universal app with hardware controls (`zoom`, `torch`, `fps`) and native ML Kit zoom suggestions.

## Live Scanner Example

```jsx
import { useVideoStream } from "catalyst-core/hooks";

export function BarcodeScanner() {
  const {
    start,
    stop,
    isStreaming,
    streamState,
    sendCommand,
    viewfinderRef,
    error,
  } = useVideoStream({
    onQRDetected: (value) => console.log("Scanned:", value),
  });

  return (
    <div>
      <div ref={viewfinderRef} />
      <button
        onClick={() =>
          isStreaming ? stop() : start({ fps: 10, format: "qr" })
        }
      >
        {isStreaming ? "Stop Scanner" : "Start Scanner"}
      </button>
      {isStreaming && (
        <>
          <button
            onClick={() => sendCommand("torch", !streamState.torchOn)}
          >
            {streamState.torchOn ? "Torch Off" : "Torch On"}
          </button>
          <input
            type="range"
            min={streamState.minZoom ?? 1}
            max={streamState.maxZoom ?? 5}
            step="0.1"
            value={streamState.zoom ?? 1}
            onChange={(e) => sendCommand("zoom", Number(e.target.value))}
          />
        </>
      )}
      {error && <p role="alert">{error.message}</p>}
    </div>
  );
}
```

## Native Features Under the Hood

- **Frame rate throttling (`fps`):** Limits frame delivery across the WebView bridge so scanning stays responsive without saturating the JS thread.
- **Hardware controls:** Toggle `torch` and adjust `zoom` programmatically from React UI controls.
- **ML Kit auto-zoom (`ZoomSuggestionOptions`):** On Android, ML Kit barcode scanning automatically suggests zoom adjustments for distant or tiny QR codes.
- **200 ms `HoldController`:** Smooths rapid camera/frame state transitions to prevent UI flicker when codes enter and leave the viewfinder.

## Origin & Permission Requirements

- Camera capture requires a secure HTTPS or `localhost` origin.
- Native origin gates honor `WEBVIEW_CONFIG.url` plus explicit origin-prefix entries in `WEBVIEW_CONFIG.accessControl.allowedUrls`.
- Explore the reference POC app in [`examples/test-video-hook-poc`](https://github.com/tata1mg/catalyst-core/tree/main/examples/test-video-hook-poc).

## Related Docs

- [Camera & Media Hooks](/content/API%20Reference/hooks)
- [Mobile WebView Security](/content/Guides%20and%20Tutorials/mobile-webview-security)
- [Image Generation & Structured Vision](/content/Catalyst%20AI/image-generation-and-vision)
