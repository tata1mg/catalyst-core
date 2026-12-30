"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.canRecord = void 0;
exports.useMicrophone = useMicrophone;
var _react = require("react");
var _microphonePermission = require("./microphonePermission.js");
// Click-to-talk recording for web pages. MediaRecorder gives the clip, an AnalyserNode gives a live level, and the
// recording stops by itself after `silenceMs` of quiet once speech was heard, or at `maxSeconds`. The clip is handed
// over as a data URL (what useAI and useTranscribe take) and never leaves the page here.
//
// Inside the Android and iOS apps the shell asks for the microphone first (requestMicrophonePermission), then the web
// view lets getUserMedia through. In a plain browser the browser's own prompt does the asking.

/** What start() reports: recording began, or why it could not (the same text as `error`). */

const SPEECH_LEVEL = 0.02; // RMS above this counts as speech
const TICK_MS = 100;
const MIME_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
const readAsDataUrl = blob => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});
const rms = bytes => {
  let sum = 0;
  for (let i = 0; i < bytes.length; i++) {
    const v = (bytes[i] - 128) / 128;
    sum += v * v;
  }
  return Math.sqrt(sum / bytes.length);
};
const canRecord = () => typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";
exports.canRecord = canRecord;
/**
 * Click-to-talk recording for web pages: `MediaRecorder` makes the clip, `level` shows how loud it is, and the recording
 * stops by itself after `silenceMs` of quiet once speech was heard, or at `maxSeconds`. The clip is handed to `onRecorded`
 * as a data URL and stays on the page.
 *
 * - **Web only.** `supported` is false where the page cannot record (no `MediaRecorder` or `getUserMedia`, e.g. a non-secure page).
 * - `start()` resolves `{ started: true }`, or `{ started: false, error }` when the microphone cannot be used (permission refused,
 *   no device, a recorder that cannot be built); it does not throw. Inside the apps the shell is asked for the microphone first.
 * - `stop()` delivers the clip to `onRecorded`; `cancel()` drops it. A `start()` you cancel, or that outlives its component,
 *   releases the microphone instead of recording.
 * - `onError(message)` reports a recording that failed or ended with no speech.
 */
function useMicrophone(options = {}) {
  const {
    autoStop = true,
    silenceMs = 2000,
    maxSeconds = 120
  } = options;
  const [state, setState] = (0, _react.useState)("idle");
  const [level, setLevel] = (0, _react.useState)(0);
  const [seconds, setSeconds] = (0, _react.useState)(0);
  const [error, setError] = (0, _react.useState)(null);
  const live = (0, _react.useRef)(null);
  const onRecorded = (0, _react.useRef)(options.onRecorded);
  onRecorded.current = options.onRecorded;
  const onError = (0, _react.useRef)(options.onError);
  onError.current = options.onError;
  const fail = (0, _react.useCallback)(message => {
    setError(message);
    onError.current?.(message);
  }, []);
  const mounted = (0, _react.useRef)(true);
  // Bumped by cancel() and unmount: a start() still waiting for a permission or the microphone then knows it was abandoned.
  const startToken = (0, _react.useRef)(0);
  const release = (0, _react.useCallback)(() => {
    const s = live.current;
    if (!s) return;
    if (s.timer) clearInterval(s.timer);
    s.stream.getTracks().forEach(t => t.stop());
    s.context?.close?.().catch(() => {});
    live.current = null;
    if (mounted.current) {
      setLevel(0);
      setState("idle");
    }
  }, []);

  // `onstop` can run after this recording was cancelled and a new one started: release() would then end the NEW recording (it works on
  // `live.current`). Release `session` itself; only touch the shared state when it is still the live one.
  const releaseSession = (0, _react.useCallback)(session => {
    if (live.current === session) {
      release();
      return;
    }
    if (session.timer) clearInterval(session.timer);
    session.stream.getTracks().forEach(t => t.stop());
    session.context?.close?.().catch(() => {});
  }, [release]);
  const stop = (0, _react.useCallback)(() => {
    const r = live.current?.recorder;
    if (r && r.state !== "inactive") r.stop();
    // Nothing is recording yet: a start() still waiting for the permission or the microphone is void, or it would begin capturing
    // after the person already pressed stop.
    else if (!live.current) startToken.current++;
  }, []);
  const cancelled = (0, _react.useRef)(0);
  const cancel = (0, _react.useCallback)(() => {
    cancelled.current++;
    startToken.current++;
    if (live.current) live.current.discard = true;
    stop();
    release();
  }, [stop, release]);
  const startInner = (0, _react.useCallback)(async () => {
    if (live.current) return {
      started: false,
      error: "Already recording."
    };
    setError(null);
    setSeconds(0);
    const refuse = message => {
      fail(message);
      return {
        started: false,
        error: message
      };
    };
    if (!canRecord()) {
      return refuse("This page cannot record audio here (it needs a secure page such as localhost or https, and a browser that supports recording).");
    }
    // In the apps the shell must hold the microphone before the web view lets getUserMedia through. In a plain browser
    // this resolves at once and the browser's own prompt does the asking.
    const token = ++startToken.current;
    const abandoned = () => token !== startToken.current || !mounted.current;
    try {
      await (0, _microphonePermission.requestMicrophonePermission)();
    } catch (err) {
      if (abandoned()) return {
        started: false,
        error: "Cancelled."
      };
      // A refusal and a request that never reached the shell are different things: only the first is the person's answer.
      if (err?.code === "BRIDGE_ERROR") return refuse(`Could not ask for the microphone permission: ${err?.message || err}`);
      return refuse("Microphone permission was denied.");
    }
    if (abandoned()) return {
      started: false,
      error: "Cancelled."
    };
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true
        }
      });
    } catch (err) {
      if (abandoned()) return {
        started: false,
        error: "Cancelled."
      };
      return refuse(err?.name === "NotAllowedError" ? "Microphone permission was denied." : `Could not open the microphone: ${err?.message || err}`);
    }
    // Cancelled or unmounted while the browser was opening the microphone: release it straight away.
    if (abandoned()) {
      stream.getTracks().forEach(track => track.stop());
      return {
        started: false,
        error: "Cancelled."
      };
    }
    // Building the recorder and the level meter can throw (an unsupported type, a blocked audio context). Whatever was opened is
    // released and the failure comes back as a start result, so a caller that does not await start() cannot be left with an
    // unhandled rejection and a promise that never settles.
    let recorder;
    let context = null;
    let analyser = null;
    const chunks = [];
    try {
      const mimeType = MIME_TYPES.find(t => MediaRecorder.isTypeSupported?.(t));
      recorder = new MediaRecorder(stream, mimeType ? {
        mimeType
      } : undefined);
      const Context = window.AudioContext || window.webkitAudioContext;
      context = Context ? new Context() : null;
      analyser = context?.createAnalyser() ?? null;
      if (analyser && context) {
        analyser.fftSize = 1024;
        context.createMediaStreamSource(stream).connect(analyser);
      }
    } catch (err) {
      stream.getTracks().forEach(track => track.stop());
      context?.close?.().catch(() => {});
      return refuse(`Could not start recording: ${err?.message || err}`);
    }
    const buffer = analyser ? new Uint8Array(analyser.fftSize) : null;
    const startedAt = Date.now();
    const session = {
      recorder,
      stream,
      context,
      timer: null,
      discard: false,
      heardSpeech: false,
      lastLoud: startedAt
    };
    live.current = session;
    recorder.ondataavailable = e => {
      if (e.data?.size) chunks.push(e.data);
    };
    recorder.onstop = async () => {
      const {
        discard,
        heardSpeech
      } = session;
      const secs = Math.round((Date.now() - startedAt) / 100) / 10;
      releaseSession(session);
      if (discard || !mounted.current) return;
      if (!heardSpeech && analyser) {
        fail("No speech was heard. Check the microphone and try again.");
        return;
      }
      try {
        const blob = new Blob(chunks, {
          type: recorder.mimeType || "audio/webm"
        });
        const deliverAfter = cancelled.current;
        const dataUrl = await readAsDataUrl(blob);
        // Reading takes time, and release() has already cleared the session, so a cancel() or an unmount in the meantime can only
        // be seen through this counter: the clip of a recording that was dropped must not reach the consumer.
        if (!mounted.current || cancelled.current !== deliverAfter) return;
        onRecorded.current?.(dataUrl, {
          seconds: secs
        });
      } catch (err) {
        fail(`Could not read the recording: ${err?.message || err}`);
      }
    };
    session.timer = setInterval(() => {
      const now = Date.now();
      const elapsed = (now - startedAt) / 1000;
      setSeconds(Math.floor(elapsed));
      if (analyser && buffer) {
        analyser.getByteTimeDomainData(buffer);
        const l = rms(buffer);
        setLevel(Math.min(1, l * 6));
        if (l > SPEECH_LEVEL) {
          session.heardSpeech = true;
          session.lastLoud = now;
        }
        if (autoStop && session.heardSpeech && now - session.lastLoud > silenceMs) stop();
      }
      if (elapsed >= maxSeconds) stop();
    }, TICK_MS);
    try {
      recorder.start(250);
    } catch (err) {
      release(); // stops the tracks, the timer and the context, and clears the session
      return refuse(`Could not start recording: ${err?.message || err}`);
    }
    setState("listening");
    return {
      started: true
    };
  }, [autoStop, silenceMs, maxSeconds, release, stop, fail]);

  // One start at a time. `live` is only set once the stream is open, so two quick calls would otherwise both pass the guard (while
  // the permission or the browser's prompt is pending) and the second recorder would replace the first one's reference.
  const starting = (0, _react.useRef)(false);
  const start = (0, _react.useCallback)(async () => {
    if (starting.current) return {
      started: false,
      error: "Already starting."
    };
    starting.current = true;
    try {
      return await startInner();
    } finally {
      starting.current = false;
    }
  }, [startInner]);
  (0, _react.useEffect)(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      cancel();
    };
  }, [cancel]);
  return {
    state,
    listening: state === "listening",
    level,
    seconds,
    error,
    supported: canRecord(),
    start,
    stop,
    cancel
  };
}