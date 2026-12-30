"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.VisionError = void 0;
exports.useVision = useVision;
var _react = require("react");
var _useAI = require("./useAI.js");
var _schema = require("./vision/schema.js");
var _source = require("./vision/source.js");
/** idle -> running -> done | error; "needs-consent" / "denied" when the router would not run the call as configured. */

class VisionError extends Error {
  constructor(message, code, problems = []) {
    super(message);
    this.code = code;
    this.problems = problems;
    this.name = "VisionError";
  }
}
exports.VisionError = VisionError;
const initial = () => ({
  data: null,
  raw: "",
  status: "idle",
  error: null,
  route: null,
  attempts: 0
});

/**
 * Read an image into typed data, on the device when it can.
 *
 *   const { scan, data, status } = useVision<LabReport>({ schema, instructions: "Read this lab report." })
 *   await scan(photo)            // a captured photo, a File/Blob, or a data:/blob:/https URL
 *
 * The photo goes to the model as an image part with a prompt built from `schema`; the reply is parsed and checked
 * against it, with one corrective retry. With provider "auto" nothing leaves the device unless the routing policy
 * says so: by default images are never sent to a cloud model, and a call that needs consent stops at
 * status "needs-consent" until `approve()` is called.
 */
function useVision(options) {
  const {
    schema,
    instructions,
    maxAttempts = 2,
    ...aiOptions
  } = options;
  const ai = (0, _useAI.useAI)({
    provider: "auto",
    ...aiOptions
  });
  const aiRef = (0, _react.useRef)(ai);
  aiRef.current = ai;
  const config = (0, _react.useRef)({
    schema,
    instructions,
    maxAttempts
  });
  config.current = {
    schema,
    instructions,
    maxAttempts
  };
  const [state, setState] = (0, _react.useState)(initial);
  const requestId = (0, _react.useRef)(0);
  const lastSource = (0, _react.useRef)(null);
  const mounted = (0, _react.useRef)(true);
  // The image download of the scan that is current. A newer scan, clear() and unmount stop it, so an obsolete download does not carry on.
  const sourceAbort = (0, _react.useRef)(null);
  (0, _react.useEffect)(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      sourceAbort.current?.abort();
    };
  }, []);
  const update = (0, _react.useCallback)((id, patch) => {
    if (mounted.current && id === requestId.current) setState(s => ({
      ...s,
      ...patch
    }));
  }, []);
  const execute = (0, _react.useCallback)(async (source, consent) => {
    const id = ++requestId.current;
    const {
      schema,
      instructions,
      maxAttempts
    } = config.current;
    lastSource.current = source;
    aiRef.current.cancel?.();
    if (mounted.current) setState({
      ...initial(),
      status: "running"
    });
    const fail = (error, raw = "", attempts = 0) => {
      update(id, {
        status: "error",
        error,
        raw,
        attempts
      });
      return null;
    };
    let imageUrl;
    try {
      sourceAbort.current?.abort();
      const controller = new AbortController();
      sourceAbort.current = controller;
      imageUrl = await (0, _source.toImageDataUrl)(source, {
        signal: controller.signal
      });
    } catch (cause) {
      return fail(new VisionError(cause.message, "VISION_SOURCE"));
    }
    // Converting a photo takes time. A newer scan or clear() may have taken over meanwhile: this one must not start a model call.
    if (id !== requestId.current) return null;
    const base = [{
      role: "user",
      content: [{
        type: "image",
        data: imageUrl
      }, {
        type: "text",
        text: (0, _schema.buildPrompt)(schema, instructions)
      }]
    }];
    let messages = base;
    let raw = "";
    let problems = [];

    // Not Infinity (never stops), NaN (never starts) or a fraction: a whole number of at least 1, else the default.
    const tries = Number.isFinite(maxAttempts) ? Math.max(1, Math.floor(maxAttempts)) : 2;
    for (let attempt = 1; attempt <= tries; attempt++) {
      const result = await aiRef.current.generate({
        messages
      }, consent);
      if (id !== requestId.current) return null; // superseded by a newer scan, or unmounted
      if (!result) return fail(new VisionError("The AI engine is not available (is catalyst-ai installed?)", "VISION_UNAVAILABLE"), raw, attempt);
      const route = result.route;
      if (route) update(id, {
        route
      });
      if (route && route.action !== "run") {
        update(id, {
          status: route.action === "ask" ? "needs-consent" : "denied",
          attempts: attempt - 1
        });
        return null;
      }
      if (result.error) return fail(result.error, raw, attempt);
      raw = result.output ?? "";
      const parsed = (0, _schema.extractJson)(raw);
      problems = parsed.ok ? (0, _schema.validate)(schema, parsed.value) : [parsed.error];
      if (parsed.ok && problems.length === 0) {
        update(id, {
          data: parsed.value,
          raw,
          status: "done",
          error: null,
          attempts: attempt
        });
        return parsed.value;
      }
      update(id, {
        raw,
        attempts: attempt
      });
      messages = [...base, {
        role: "assistant",
        content: raw || "(empty)"
      }, {
        role: "user",
        content: (0, _schema.correctionPrompt)(problems)
      }];
    }
    return fail(new VisionError(`The model's answer did not match the schema: ${problems.slice(0, 3).join("; ")}`, "VISION_INVALID_OUTPUT", problems), raw, tries);
  }, [update]);
  const scan = (0, _react.useCallback)(source => execute(source, {}), [execute]);
  const approve = (0, _react.useCallback)(async consent => {
    if (lastSource.current === null) return null;
    return execute(lastSource.current, consent);
  }, [execute]);
  const clear = (0, _react.useCallback)(() => {
    requestId.current++;
    sourceAbort.current?.abort();
    aiRef.current.cancel?.();
    lastSource.current = null;
    if (mounted.current) setState(initial());
  }, []);
  return {
    scan,
    approve,
    data: state.data,
    raw: state.raw,
    status: state.status,
    loading: state.status === "running",
    error: state.error,
    route: state.route ?? ai.route ?? null,
    attempts: state.attempts,
    partial: ai.output ?? "",
    model: {
      ready: ai.modelReady !== false,
      downloadProgress: ai.downloadProgress ?? null,
      nativeDownloadProgress: ai.nativeDownloadProgress ?? null,
      downloadPaused: !!ai.downloadPaused,
      downloadPauseReason: ai.downloadPauseReason ?? null
    },
    clear
  };
}