"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.TranscribeError = void 0;
exports.useTranscribe = useTranscribe;
var _react = require("react");
var _useAI = require("./useAI.js");
var _aiRouter = require("./aiRouter.js");
var _aiGeneration = require("./aiGeneration.js");
var _useSpeechRecognition = require("./useSpeechRecognition.js");
var _useMicrophone = require("./useMicrophone.js");
/**
 * idle -> running -> done | error; "listening" while listen() is taking the microphone; "needs-consent" / "denied" when
 * the router would not run the call as configured.
 */

/** What heard the voice in listen(): the phone's own recogniser, or a recording sent to the routed model. */

/** A recording as a data URL, or a File/Blob (a voice note picked from disk, a MediaRecorder result). */

class TranscribeError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
    this.name = "TranscribeError";
  }
}
exports.TranscribeError = TranscribeError;
const DEFAULT_INSTRUCTIONS = "Transcribe this audio exactly. Reply with the transcript only.";
const initial = () => ({
  text: "",
  result: null,
  status: "idle",
  error: null,
  progress: null,
  route: null,
  partial: "",
  engine: null
});

// What the router is asked when listen() has no clip yet: audio in, transcribing out. The data is never read.
const LIVE_PROBE = {
  task: "speech.transcribe",
  messages: [{
    role: "user",
    content: [{
      type: "audio",
      data: "data:audio/wav;base64,"
    }]
  }]
};
// Failures that mean "the phone's recogniser is not usable here", as opposed to something that went wrong while using it.
const RECOGNISER_UNAVAILABLE = new Set(["ON_DEVICE_UNAVAILABLE", "LANGUAGE_UNAVAILABLE", "UNSUPPORTED"]);
const blobToDataUrl = blob => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});
const message = (data, instructions) => [{
  role: "user",
  content: [{
    type: "audio",
    data
  }, {
    type: "text",
    text: instructions
  }]
}];

/**
 * Speech to text, on the device when it can.
 *
 *   const { transcribe, text, status, progress } = useTranscribe()
 *   const mic = useMicrophone({ onRecorded: (clip) => transcribe(clip) })
 *
 * A recording longer than the on-device encoders take (30 s) is decoded once, cut into pieces at quiet moments,
 * transcribed one after another on the same engine, and joined. With provider "auto" nothing leaves the device unless
 * the routing policy says so: by default audio is never sent to a cloud model, and a call that needs consent stops at
 * status "needs-consent" until `approve()` is called, which applies to every piece of the recording.
 */
function useTranscribe(options = {}) {
  const {
    instructions = DEFAULT_INSTRUCTIONS,
    chunkSeconds,
    maxSeconds = 120,
    skipSilence = true,
    unloadWhenDone = true,
    language = "en-US",
    ...aiOptions
  } = options;
  const ai = (0, _useAI.useAI)({
    provider: "auto",
    ...aiOptions
  });
  const aiRef = (0, _react.useRef)(ai);
  aiRef.current = ai;
  const config = (0, _react.useRef)({
    instructions,
    chunkSeconds,
    maxSeconds,
    skipSilence,
    unloadWhenDone
  });
  config.current = {
    instructions,
    chunkSeconds,
    maxSeconds,
    skipSilence,
    unloadWhenDone
  };
  const [state, setState] = (0, _react.useState)(initial);
  const requestId = (0, _react.useRef)(0);
  const lastAction = (0, _react.useRef)(null);
  const lastErrorRef = (0, _react.useRef)(null);
  const sessionRef = (0, _react.useRef)(null);
  const mounted = (0, _react.useRef)(true);

  // The two live sources, each shared with other components through its own hook. Their callbacks route into whichever
  // listen() session is current, through `live` (refreshed every render, so they always see the latest handlers).
  const live = (0, _react.useRef)({
    partial: () => {},
    end: () => {},
    speechError: () => {},
    recorded: () => {},
    micError: () => {}
  });
  const speech = (0, _useSpeechRecognition.useSpeechRecognition)({
    language,
    onPartial: text => live.current.partial(text),
    onEnd: text => live.current.end(text),
    onError: code => live.current.speechError(code)
  });
  const speechRef = (0, _react.useRef)(speech);
  speechRef.current = speech;
  const mic = (0, _useMicrophone.useMicrophone)({
    maxSeconds,
    onRecorded: clip => live.current.recorded(clip),
    onError: message => live.current.micError(message)
  });
  const micRef = (0, _react.useRef)(mic);
  micRef.current = mic;
  const endSession = (0, _react.useCallback)(result => {
    const session = sessionRef.current;
    sessionRef.current = null;
    session?.resolve(result);
  }, []);
  (0, _react.useEffect)(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      requestId.current++;
      aiRef.current.cancel?.();
      endSession(null); // a pending listen() must not hang
    };
  }, [endSession]);
  const update = (0, _react.useCallback)((id, patch) => {
    if (mounted.current && id === requestId.current) setState(s => ({
      ...s,
      ...patch
    }));
  }, []);
  const execute = (0, _react.useCallback)(async (source, consent, meta) => {
    const id = ++requestId.current;
    const {
      instructions,
      chunkSeconds,
      maxSeconds,
      skipSilence,
      unloadWhenDone
    } = config.current;
    lastAction.current = meta ? {
      kind: "listen"
    } : {
      kind: "clip",
      source
    };
    lastErrorRef.current = null;
    aiRef.current.cancel?.();
    if (mounted.current) setState({
      ...initial(),
      status: "running",
      engine: meta?.engine ?? null
    });
    const fail = error => {
      lastErrorRef.current = error;
      update(id, {
        status: "error",
        error,
        progress: null
      });
      return null;
    };
    let dataUrl;
    try {
      dataUrl = typeof source === "string" ? source : await blobToDataUrl(source);
      if (!dataUrl.startsWith("data:")) throw new Error("Audio must be a data URL, a File or a Blob");
    } catch (cause) {
      return fail(new TranscribeError(cause.message, "TRANSCRIBE_SOURCE"));
    }
    // Reading a Blob takes time. If this request was cancelled, superseded or unmounted meanwhile, its audio must
    // not reach a model (this also covers the whole-recording branch below, which has no later check before generate).
    if (id !== requestId.current) return null;

    // Whole recording in one call (chunkSeconds null), or decoded once and cut into pieces that fit the encoders.
    let pieces;
    let durationSec = 0;
    let truncated = false;
    if (chunkSeconds === null) {
      pieces = [{
        data: dataUrl,
        silent: false
      }];
    } else {
      try {
        const prepared = await (0, _aiGeneration.prepareAudioChunks)(dataUrl, {
          ...(chunkSeconds && {
            chunkSeconds
          }),
          maxSeconds
        });
        pieces = prepared.chunks;
        durationSec = prepared.durationSec;
        truncated = prepared.truncated;
      } catch (cause) {
        const err = cause;
        return fail(new TranscribeError(err.message, /catalyst-ai/.test(err.message) ? "TRANSCRIBE_UNAVAILABLE" : "TRANSCRIBE_DECODE"));
      }
      if (id !== requestId.current) return null;
    }
    const todo = skipSilence ? pieces.filter(p => !p.silent) : pieces;
    const skipped = pieces.length - todo.length;
    const texts = [];
    let pin;
    let ranAny = false;
    try {
      for (let i = 0; i < todo.length; i++) {
        update(id, {
          progress: {
            chunk: i + 1,
            of: todo.length
          }
        });
        const result = await aiRef.current.generate({
          task: "speech.transcribe",
          messages: message(todo[i].data, instructions)
        }, {
          ...consent,
          ...(pin && {
            pin
          })
        });
        if (id !== requestId.current) return null; // superseded by a newer call, cancelled, or unmounted
        if (!result) return fail(new TranscribeError("The AI engine is not available (is catalyst-ai installed?)", "TRANSCRIBE_UNAVAILABLE"));
        const route = result.route;
        if (route) update(id, {
          route
        });
        if (route && route.action !== "run") {
          update(id, {
            status: route.action === "ask" ? "needs-consent" : "denied",
            progress: null
          });
          return null;
        }
        // Stay on the engine the first piece chose: re-ranking between pieces could switch models mid-recording.
        if (i === 0 && route?.candidate?.id) pin = route.candidate.id;
        ranAny = true;
        if (result.error) return fail(result.error);
        const piece = String(result.output ?? "").trim();
        if (piece) texts.push(piece);
        update(id, {
          text: texts.join(" ")
        });
      }
    } finally {
      // Once, at the end: unloading per piece would reload the model for every 28 s of a long recording.
      // Not when a newer call took over: it may be using the model.
      if (unloadWhenDone && ranAny && id === requestId.current) aiRef.current.unload?.();
    }
    const finished = {
      text: texts.join(" "),
      durationSec,
      truncated,
      chunks: todo.length,
      skipped,
      ...(meta && {
        engine: meta.engine
      })
    };
    update(id, {
      text: finished.text,
      result: finished,
      status: "done",
      error: null,
      progress: null
    });
    return finished;
  }, [update]);

  // ---- listen(): the microphone is taken by the engine the router picks ------------------------------------------------

  const finishLive = (id, text, engine) => {
    const session = sessionRef.current;
    if (!session || session.id !== id || id !== requestId.current) return;
    const durationSec = Math.round((Date.now() - session.startedAt) / 100) / 10;
    const finished = {
      text,
      durationSec,
      truncated: false,
      chunks: 1,
      skipped: 0,
      engine
    };
    update(id, {
      text,
      partial: "",
      result: finished,
      status: "done",
      error: null,
      engine
    });
    endSession(finished);
  };
  const failLive = (id, error) => {
    const session = sessionRef.current;
    if (!session || session.id !== id || id !== requestId.current) return;
    lastErrorRef.current = error;
    update(id, {
      status: "error",
      error,
      partial: "",
      progress: null
    });
    endSession(null);
  };
  const speechFailure = code => new TranscribeError(_useSpeechRecognition.SPEECH_ERROR_TEXT[code]?.(language) ?? `Speech recognition failed (${code}).`, code === "NO_SPEECH" ? "TRANSCRIBE_NO_SPEECH" : RECOGNISER_UNAVAILABLE.has(code) ? "TRANSCRIBE_UNAVAILABLE" : "TRANSCRIBE_SPEECH");
  const startPlatform = async id => {
    const session = sessionRef.current;
    if (!session || session.id !== id) return;
    session.kind = "platform";
    session.heard = false;
    update(id, {
      status: "listening",
      engine: "platform-speech",
      partial: "",
      text: ""
    });
    const started = await speechRef.current.start();
    if (id !== requestId.current || sessionRef.current?.id !== id) return;
    if (started.started) return;
    // Stopped while the permission prompt was open: the start was voided on purpose, so this is an empty result, not a failure.
    if (session.stopRequested) return endSession(null);
    // Could not start. Not available here: decide again without the recogniser (the privacy policy applies to that
    // decision too). Anything else is reported.
    if (RECOGNISER_UNAVAILABLE.has(started.code ?? "")) return beginRef.current(id, false);
    failLive(id, speechFailure(started.code ?? "UNKNOWN"));
  };
  const startRecorder = async id => {
    const session = sessionRef.current;
    if (!session || session.id !== id) return;
    session.kind = "recorder";
    update(id, {
      status: "listening",
      engine: "recorder",
      partial: ""
    });
    const started = await micRef.current.start();
    if (id !== requestId.current || sessionRef.current?.id !== id) return;
    if (!started.started && session.stopRequested) return endSession(null); // stopped before the microphone opened: not a failure
    if (!started.started) failLive(id, new TranscribeError(started.error || "The microphone could not be used.", "TRANSCRIBE_SPEECH"));
  };

  /** Decide which engine takes the microphone, then start it. `allowPlatform` is false once it has failed to start. */
  const begin = async (id, allowPlatform) => {
    const session = sessionRef.current;
    if (!session || session.id !== id) return;
    if (session.stopRequested) return endSession(null);
    let chosen = null;
    // With provider "auto" the router picks. With an explicit provider there is nothing to route: record, then send the
    // clip to that provider (the phone's recogniser is only ever a routed choice).
    if (typeof aiRef.current.decide === "function") {
      let decision;
      try {
        decision = await aiRef.current.decide(LIVE_PROBE, session.consent, {
          platformSpeech: allowPlatform && speechRef.current.supported === true
        });
      } catch (cause) {
        return failLive(id, new TranscribeError(String(cause?.message || cause), "TRANSCRIBE_UNAVAILABLE"));
      }
      if (id !== requestId.current || sessionRef.current?.id !== id) return;
      // Stopped while the router was deciding (including the second decision after the phone's recogniser could not start).
      if (session.stopRequested) return endSession(null);
      update(id, {
        route: decision
      });
      if (decision.action !== "run" || !decision.candidate) {
        update(id, {
          status: decision.action === "ask" ? "needs-consent" : "denied",
          progress: null
        });
        return endSession(null);
      }
      chosen = decision.candidate;
    }
    session.chosenId = chosen?.id;
    return chosen?.engine === _aiRouter.PLATFORM_SPEECH ? startPlatform(id) : startRecorder(id);
  };
  const beginRef = (0, _react.useRef)(begin);
  beginRef.current = begin;

  // Events from the two live sources, for whichever session is current.
  live.current = {
    partial: text => {
      const session = sessionRef.current;
      if (!session || session.kind !== "platform") return;
      session.heard = session.heard || text.length > 0;
      update(session.id, {
        partial: text
      });
    },
    end: text => {
      const session = sessionRef.current;
      if (!session || session.kind !== "platform") return;
      if (text.trim()) finishLive(session.id, text.trim(), "platform-speech");else failLive(session.id, speechFailure("NO_SPEECH"));
    },
    speechError: code => {
      const session = sessionRef.current;
      if (!session || session.kind !== "platform") return;
      // Not available, and nothing was said yet: the recogniser never worked here, so decide again without it.
      // A failure after speech started is reported instead: the person would have to say it again either way.
      if (RECOGNISER_UNAVAILABLE.has(code) && !session.heard) void beginRef.current(session.id, false);else failLive(session.id, speechFailure(code));
    },
    recorded: clip => {
      const session = sessionRef.current;
      if (!session || session.kind !== "recorder" || session.id !== requestId.current) return;
      void (async () => {
        // execute() takes the next request id synchronously, so this is the id that belongs to THIS recording.
        const promise = execute(clip, {
          ...session.consent,
          ...(session.chosenId && {
            pin: session.chosenId
          })
        }, {
          engine: "recorder"
        });
        const ownId = requestId.current;
        try {
          // The clip goes to the engine the router chose, with the same consent; execute() takes it from here.
          const result = await promise;
          if (sessionRef.current === session) endSession(result);
        } catch (cause) {
          // A newer request (transcribe(B), a new listen()) owns the state now: an older recording's failure is not B's.
          if (ownId !== requestId.current) {
            if (sessionRef.current === session) endSession(null); // its listen() still has to settle, without touching the newer state
            return;
          }
          // execute() reports its own failures, but anything it lets escape must still end the session: otherwise listen()
          // never settles and the rejection goes unhandled. execute() has moved the request id on, so this reports against the
          // current one, the same as a normal finish does.
          if (sessionRef.current !== session) return;
          const error = cause instanceof TranscribeError ? cause : new TranscribeError(cause?.message || String(cause), "TRANSCRIBE_SPEECH");
          lastErrorRef.current = error;
          update(requestId.current, {
            status: "error",
            error,
            partial: "",
            progress: null
          });
          endSession(null);
        }
      })();
    },
    micError: message => {
      const session = sessionRef.current;
      if (!session || session.kind !== "recorder") return;
      failLive(session.id, new TranscribeError(message, message.startsWith("No speech") ? "TRANSCRIBE_NO_SPEECH" : "TRANSCRIBE_SPEECH"));
    }
  };
  const stopLive = (0, _react.useCallback)(() => {
    speechRef.current.cancel();
    micRef.current.cancel();
    endSession(null);
  }, [endSession]);
  const listen = (0, _react.useCallback)((consent = {}) => {
    stopLive(); // one session at a time
    const id = ++requestId.current;
    lastAction.current = {
      kind: "listen"
    };
    lastErrorRef.current = null;
    aiRef.current.cancel?.();
    if (mounted.current) setState({
      ...initial(),
      status: "running"
    });
    const done = new Promise(resolve => {
      sessionRef.current = {
        id,
        consent,
        kind: null,
        heard: false,
        startedAt: Date.now(),
        resolve
      };
    });
    void beginRef.current(id, true);
    return done;
  }, [stopLive]);
  const stopListening = (0, _react.useCallback)(() => {
    const session = sessionRef.current;
    if (!session) return;
    session.stopRequested = true;
    if (session.kind === "platform") speechRef.current.stop();else if (session.kind === "recorder") micRef.current.stop();else {
      stopLive(); // still deciding: nothing to wait for
      // The listen() promise has settled with null; the hook's own state must not stay "running" for a session that never started.
      if (mounted.current) setState(initial());
    }
  }, [stopLive]);

  // A public clip supersedes a live session: execute() moves the request id on, so the session's own final/recorded callbacks would
  // fail the id guard and its listen() promise would never settle. Stop it first (the internal recorder -> execute() hand-off in
  // `live.recorded` does not come through here, so a finished recording still resolves its listen()).
  const transcribe = (0, _react.useCallback)(source => {
    stopLive();
    return execute(source, {});
  }, [execute, stopLive]);
  const approve = (0, _react.useCallback)(async consent => {
    const last = lastAction.current;
    if (!last) return null;
    return last.kind === "listen" ? listen(consent) : execute(last.source, consent);
  }, [execute, listen]);
  const clear = (0, _react.useCallback)(() => {
    requestId.current++;
    aiRef.current.cancel?.();
    lastAction.current = null;
    stopLive();
    if (mounted.current) setState(initial());
  }, [stopLive]);
  return {
    transcribe,
    listen,
    stopListening,
    listening: state.status === "listening",
    partial: state.partial,
    level: state.engine === "recorder" ? mic.level : 0,
    engine: state.engine,
    platformSpeech: speech.supported,
    approve,
    text: state.text,
    result: state.result,
    status: state.status,
    loading: state.status === "running",
    error: state.error,
    progress: state.progress,
    route: state.route ?? ai.route ?? null,
    truncated: state.result?.truncated ?? false,
    model: {
      ready: ai.modelReady !== false,
      downloadProgress: ai.downloadProgress ?? null,
      downloadPaused: !!ai.downloadPaused,
      downloadPauseReason: ai.downloadPauseReason ?? null
    },
    lastError: () => lastErrorRef.current,
    cancel: clear,
    clear
  };
}