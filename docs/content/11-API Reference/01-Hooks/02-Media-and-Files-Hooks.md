---
title: "Catalyst Media & Files Hooks API"
sidebar_label: "Media & Files Hooks"
description: "Reference for Catalyst media and file hooks: useCamera, useCameraPermission, requestCameraPermission, useVideoStream, and useFilePicker."
slug: media-and-files-hooks
id: media-and-files-hooks
---

# Media and Files Hooks

Import all media and file hooks from `"catalyst-core/hooks"`. For shared state keys (`data`, `loading`, `error`, `isWeb`, `isNative`, `{ webFallback }`), see [Hooks Overview](/content/API%20Reference/hooks).

## `useCamera`

Single-action hook (`execute` / alias `takePhoto`) that captures an image via the native camera or `<input type="file" accept="image/*" capture="environment">` web fallback (`Web = Partial`, `WebFallbackOptions` supported).

`takePhoto()` and `execute()` trigger native capture asynchronously and return `undefined`; read the captured `CapturedPhoto` object from `data` and failures from `error`.

### Return Value

| Property | Type | Description |
|----------|------|-------------|
| `data` | `CapturedPhoto \| null` | `{ fileSrc, fileName, size, mimeType, transport, source }` (alias `photo` deprecated) |
| `loading` | `boolean` | Capture in flight (`isLoading` deprecated) |
| `error` | `CatalystError \| null` | Standardized error object |
| `progress` | `HookProgress \| null` | Transfer progress |
| `permission` | `string \| null` | Native camera permission status (`null` on web) |
| `takePhoto` / `execute` | `() => void` | Capture a photo |
| `clear` | `() => void` | Clear captured photo and error (`clearPhoto` deprecated) |
| `clearError` | `() => void` | Clear `error` only |
| `isWeb` / `isNative` | `boolean` | Runtime environment flags |
| `webFallbackActive` / `webFallbackDisabled` / `setWebFallback` | `boolean / fn` | Web fallback control |

```javascript
import { useEffect } from "react";
import { useCamera } from "catalyst-core/hooks";

function PhotoCapture() {
  const { takePhoto, loading, error, data } = useCamera();

  useEffect(() => {
    if (data) console.log("Captured:", data.fileName);
  }, [data]);

  return (
    <div>
      <button onClick={() => takePhoto()} disabled={loading}>Take Photo</button>
      {error && <p>{error.message}</p>}
      {data && <img src={data.fileSrc} alt="Captured" />}
    </div>
  );
}
```

## `useCameraPermission`

Checks camera permission on mount (`navigator.permissions.query({ name: "camera" })` on web) and exposes `execute` (alias `request`) to prompt for permission. Accepts `{ webFallback?: boolean }`.

```javascript
import { useCameraPermission } from "catalyst-core/hooks";

function CameraPermissionButton() {
  const { data, loading, execute, error } = useCameraPermission();

  return (
    <div>
      <button onClick={execute} disabled={loading}>
        Camera permission: {data || "checking"}
      </button>
      {error && <p>{error.message}</p>}
    </div>
  );
}
```

## `requestCameraPermission`

Standalone SSR-safe imperative function exported from `"catalyst-core/hooks"`. Differs from `WebBridge.requestCameraPermission`: takes no arguments, resolves to `"GRANTED"` (or `Promise<null>` during SSR), and rejects if permission is denied or the native bridge is unavailable. If the bridge is not attached yet, it attaches it first, so `WebBridge.init()` is not required.

```javascript
import { requestCameraPermission } from "catalyst-core/hooks";

async function checkBeforeCapture() {
  const status = await requestCameraPermission();
  return status;
}
```

## `useVideoStream`

Multi-action hook (`Web = Partial` via `getUserMedia`) for live camera previews and QR/barcode scanning (`onQRDetected`). Does not define `execute`. Accepts `{ onQRDetected?: (value) => void, webFallback?: boolean }`.

On native, the camera renders behind the WebView and `viewfinderRef` locates the transparent cutout (`mediaStream` stays `null`). On web, `mediaStream` holds the `MediaStream` to bind to a `<video>` element (requires HTTPS or `localhost`).

| Property | Type | Description |
|----------|------|-------------|
| `isStreaming` | `boolean` | Preview stream active |
| `streamState` | `object` | `{ zoom, minZoom, maxZoom, torchOn, fpsMin, fpsMax }` |
| `loading` / `error` | `boolean / CatalystError \| null` | Stream state and standardized error |
| `mediaStream` | `MediaStream \| null` | Active browser `MediaStream` on web fallback; `null` on native |
| `viewfinderRef` | `React.RefObject` | Ref for native preview bounds |
| `start` | `(options?) => void` | Start stream (`facing`, `format`, `zoom`, `fps`) |
| `stop` | `() => void` | Stop stream and release camera |
| `sendCommand` | `(cmd, payload?) => void` | Adjust zoom, torch, or camera controls |
| `flip` | `() => void` | Toggle front/back camera |
| `clearError` | `() => void` | Reset `error` |
| `isWeb` / `isNative` / `webFallback*` | `boolean / fn` | Environment & web fallback controls |

```javascript
import { useEffect, useRef } from "react";
import { useVideoStream } from "catalyst-core/hooks";

function QRScanner() {
  const videoRef = useRef(null);
  const { start, stop, isStreaming, mediaStream, viewfinderRef, error } = useVideoStream({
    onQRDetected: (value) => console.log("QR detected:", value),
  });

  useEffect(() => {
    if (videoRef.current && mediaStream) {
      videoRef.current.srcObject = mediaStream;
    }
  }, [mediaStream]);

  return (
    <div>
      <div ref={viewfinderRef} style={{ width: "100%", aspectRatio: "3/4" }}>
        {mediaStream && <video ref={videoRef} autoPlay playsInline />}
      </div>
      <button onClick={() => (isStreaming ? stop() : start({ facing: "back", format: "qr" }))}>
        {isStreaming ? "Stop" : "Scan"}
      </button>
      {error && <p>{error.message}</p>}
    </div>
  );
}
```

## `useFilePicker`

Single-action hook (`execute` / `pickFile`) that selects one or multiple files natively or via `<input type="file">` on web fallback (`Web = Partial`, accepts `{ webFallback }`). Supports string MIME filters or `{ mimeType, multiple, minFiles, maxFiles, minFileSize, maxFileSize }`.

| Property | Type | Description |
|----------|------|-------------|
| `data` | `object \| null` | Normalized picker payload `{ files, multiple, count, totalSize }` |
| `selectedFile` / `selectedFiles` | `object \| null / array` | First file entry / all selected file entries |
| `loading` / `error` / `progress` | `boolean / CatalystError \| null / object` | Flow state (`isLoading` deprecated) |
| `pickFile` / `execute` | `(input?) => void` | Open picker (returns `undefined`; read `data` / `selectedFiles`) |
| `getFileObject` | `(index?) => Promise<File>` | Convert a selected file at `index` (default `0`) from native bridge transport (`BRIDGE_BASE64`, `FRAMEWORK_SERVER`) into a browser `File` object |
| `getAllFileObjects` | `() => Promise<File[]>` | Convert all selected files into an array of browser `File` objects via `Promise.all` |
| `canCreateFileObject` / `canCreateFileObjects` | `boolean / boolean[]` | Whether transport supports `File` conversion |
| `clear` / `clearError` | `() => void` | Reset picker state (`clearFile` deprecated) |
| `isWeb` / `isNative` / `webFallback*` | `boolean / fn` | Environment & web fallback controls |

On the web fallback (`isWeb: true`) the picker is a hidden file input. `fileSrc` is then an **object URL** (`blob:...`, `transport: "OBJECT_URL"`) made from the chosen `File`, not a path or a data URL: use it for previews (`<img src>`, `<audio src>`) or read it with `fetch(fileSrc).then((r) => r.blob())`. `filePath` is `null`. In the apps, `fileSrc` and `transport` describe how the shell handed the file over; use `getFileObject()` to get a `File` either way.

```javascript
import { useFilePicker } from "catalyst-core/hooks";

function FileUpload() {
  const { pickFile, selectedFiles, getAllFileObjects, loading } = useFilePicker();

  const handleUpload = async () => {
    const files = await getAllFileObjects();
    console.log("Ready to upload:", files.length);
  };

  return (
    <div>
      <button onClick={() => pickFile({ mimeType: "application/pdf", multiple: true, maxFiles: 3 })} disabled={loading}>
        Select PDFs
      </button>
      {selectedFiles.length > 0 && <button onClick={handleUpload}>Prepare Files</button>}
    </div>
  );
}
```

## `useMicrophone`

Click-to-talk recording for web pages: `MediaRecorder` makes the clip, a level meter shows how loud it is, and the recording stops by itself after `silenceMs` of quiet once speech was heard, or at `maxSeconds`. The clip is handed over as a data URL (what `useAI` and `useTranscribe` take) and stays on the page.

```jsx
const mic = useMicrophone({ onRecorded: (dataUrl, { seconds }) => send(dataUrl) })
await mic.start()   // { started: true } or { started: false, error }
```

| Option | Description |
|--------|-------------|
| `onRecorded(dataUrl, { seconds })` | Called with the finished clip |
| `onError(message)` | Called when a recording fails or ends with no speech |
| `autoStop`, `silenceMs`, `maxSeconds` | Stop on a pause (default on, 2000 ms) and the longest recording (default 120 s) |

Result: `start()`, `stop()` (deliver the clip), `cancel()` (drop it), `state`, `listening`, `level`, `seconds`, `error` and `supported` (false where the page cannot record, such as a non-secure page). Inside the apps the shell asks for the microphone first (`requestMicrophonePermission`), then lets `getUserMedia` through. A `start()` that you cancel, or that outlives its component, releases the microphone instead of recording.

## `useSpeechRecognition`

The phone's own speech recogniser (Android `SpeechRecognizer`, iOS `SFSpeechRecognizer`), inside the apps only. Recognition is on-device: when a language has no on-device model the shell refuses with `ON_DEVICE_UNAVAILABLE` and nothing is sent to a server. Most apps use `useTranscribe().listen()`, which picks this engine for you; use this hook when you want the session directly.

```jsx
const speech = useSpeechRecognition({ language: "en-IN", onFinal: (text) => setNote(text) })

if (speech.supported) await speech.start()   // { started: true } or { started: false, code }
```

| Option | Description |
|--------|-------------|
| `language` | BCP 47 tag, default `"en-US"` |
| `onPartial(text)`, `onFinal(text)`, `onEnd(text)`, `onError(code)` | Streaming text, the final text, the end of a session (the text is empty when nothing was recognised), and the shell's error code |

| Result | Description |
|--------|-------------|
| `start()` | Asks for the microphone, then starts. Resolves `{ started, code? }`. `code` is `UNSUPPORTED`, `BUSY`, `PERMISSION_DENIED`, `ON_DEVICE_UNAVAILABLE`, `LANGUAGE_UNAVAILABLE`, or `CANCELLED` when you cancelled or unmounted while the permission prompt was open |
| `stop()`, `cancel()` | End the session (the final text still arrives) / end it and drop what was heard |
| `state`, `listening`, `partial`, `text`, `seconds`, `level` | Session state (`level` is always 0: the platform recognisers do not report it) |
| `error`, `errorCode`, `supported`, `support` | The latest error, `supported` (`null` until the shell answers, `false` in a browser or for a language with no on-device model) and the shell's support reply |

Several components may use the hook at once. They share one subscription to the shell, and a session's events go only to the component that started it; a second one starting while one is running gets `BUSY`.

## `requestMicrophonePermission`

Asks the native shell (Android or iOS) for microphone permission so a page can record with `getUserMedia({ audio })`. The hooks above call it for you; call it yourself only when you use `getUserMedia` directly.

```jsx
import { requestMicrophonePermission } from "catalyst-core/hooks"

try {
    await requestMicrophonePermission()       // "GRANTED", or null when there is nothing to ask
} catch {
    // the user refused
}
```

Resolves `"GRANTED"` once the app holds it, rejects when the user refuses, and resolves `null` where there is nothing to ask or nobody answers: a plain browser (it prompts by itself), a page without `WebBridge`, or a shell built before the command existed. Overlapping calls share one request.

Only the app's own page (or an explicit origin-prefix entry in `WEBVIEW_CONFIG.accessControl.allowedUrls`) may use the microphone or plugin bridge. On Android and iOS the WebView grants camera/microphone capture, speech/microphone bridge commands, and plugin bridge calls only to the app's own origin or explicit prefix entries of the form `https://host/*` (matched by exact scheme, host, and port); substring (`*domain*`), suffix (`*.domain`), wildcard-host/port, subpath, and bare patterns in `accessControl.allowedUrls` are ignored for this gate so lookalike hosts can never pass.
