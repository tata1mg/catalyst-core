---
title: "Voice & Speech AI: STT, Live & TTS"
sidebar_label: "Voice & Speech"
description: "Add on-device and cloud speech-to-text, Gemini Live streaming transcription, AudioWorklet capture, and TTS playback in Catalyst apps."
slug: voice-and-speech
id: voice-and-speech
---

# Voice & Speech AI: STT, Live & TTS

Catalyst provides four complementary speech APIs exported from `"catalyst-core/hooks"`:

| Hook / Helper | Mode | Where It Runs |
| --- | --- | --- |
| `useTranscribe` | Recorded file or mic → text | Native on-device (`SpeechRecognizer` API 31+ / `SFSpeechRecognizer`) first, else routed Whisper / cloud |
| `useLiveTranscribe` | Real-time streaming microphone STT | Gemini Live via ephemeral token (`POST /ai/gemini/live-token`) |
| `useSpeechRecognition` | Lightweight live browser/native dictation | Native speech recognizer or Web Speech API |
| `useSpeech` / `requestSpeech` | Text → audio (TTS) | OpenAI (`"alloy"`) or Gemini WAV (`"Kore"`) via `POST /ai/:provider/speech` |

For raw microphone recording and permissions, use `useMicrophone` and `requestMicrophonePermission`.

## Recorded & On-Device Transcription (`useTranscribe`)

Inside iOS and Android shells with `platformSpeech` enabled (default), `useTranscribe` uses the OS on-device recognizer before falling back to `"recorder"` routed through `AI_CONFIG.routing` (opt out with `routing: { platformSpeech: false }`):

- Browser audio capture uses `AudioWorkletNode` producing **16 kHz mono PCM**.
- Failures use `TranscribeError` codes: `TRANSCRIBE_SOURCE`, `TRANSCRIBE_DECODE`, `TRANSCRIBE_UNAVAILABLE`, `TRANSCRIBE_SPEECH`, `TRANSCRIBE_NO_SPEECH`.

```jsx
import { useTranscribe } from "catalyst-core/hooks";

export function VoiceMemo() {
  const { listen, text, result, error } = useTranscribe({ language: "en-US" });

  return (
    <div>
      <button onClick={() => listen()}>Dictate note</button>
      {error && <p role="alert">{error.message}</p>}
      <p>{text || result?.text}</p>
    </div>
  );
}
```

## Real-Time Streaming (`useLiveTranscribe`)

Requests a short-lived ephemeral token from `POST /ai/gemini/live-token` (60 s join window, 15 min max session) so your Gemini API key never reaches the browser:

```jsx
import { useLiveTranscribe } from "catalyst-core/hooks";

export function LiveCaptionBar() {
  const live = useLiveTranscribe({
    onFinished: (finalText) => console.log("Transcript:", finalText),
  });

  return (
    <div>
      <button onClick={live.listening ? live.stop : live.start}>
        {live.listening ? "Stop" : "Start live transcript"}
      </button>
      <p>{live.partial || live.text}</p>
      {live.error && <p role="alert">{live.error}</p>}
    </div>
  );
}
```

## Text-to-Speech (`useSpeech` & `requestSpeech`)

```jsx
import { useSpeech } from "catalyst-core/hooks";

export function ReadAloud({ text }) {
  const { speak, url, loading, error } = useSpeech({
    provider: "openai",
    voice: "alloy",
  });

  return (
    <div>
      <button disabled={loading} onClick={() => speak(text)}>
        Speak
      </button>
      {url && <audio src={url} controls autoPlay />}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
```

Gemini returns WAV audio (default voice `"Kore"`), while OpenAI defaults to `"alloy"`.

## Related Docs

- [On-Device Mobile AI](/content/Catalyst%20AI/on-device-mobile-ai)
- [Cloud Providers & Server Routes](/content/Catalyst%20AI/cloud-providers-and-server)
- [AI Hooks Reference](/content/API%20Reference/Hooks/ai-hooks)
