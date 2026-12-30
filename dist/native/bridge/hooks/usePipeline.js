"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
Object.defineProperty(exports, "codeStage", {
  enumerable: true,
  get: function () {
    return _aiPipeline.codeStage;
  }
});
Object.defineProperty(exports, "imageStage", {
  enumerable: true,
  get: function () {
    return _aiPipeline.imageStage;
  }
});
Object.defineProperty(exports, "jsonStage", {
  enumerable: true,
  get: function () {
    return _aiPipeline.jsonStage;
  }
});
Object.defineProperty(exports, "runPipeline", {
  enumerable: true,
  get: function () {
    return _aiPipeline.runPipeline;
  }
});
Object.defineProperty(exports, "speechStage", {
  enumerable: true,
  get: function () {
    return _aiPipeline.speechStage;
  }
});
Object.defineProperty(exports, "transcribeStage", {
  enumerable: true,
  get: function () {
    return _aiPipeline.transcribeStage;
  }
});
exports.usePipeline = usePipeline;
var _react = require("react");
var _aiPipeline = require("./aiPipeline.js");
/**
 * Typed multi-stage pipeline, e.g. audio -> text -> json(schema) -> image. The chain is checked when `stages` first
 * has a given identity (a mismatch throws, naming both stages); values are checked as they flow. Keep `stages` stable
 * (module level or useMemo); the latest array is used for each run.
 *
 *   const p = usePipeline([transcribeStage(whisper), jsonStage({ schema, generate }), imageStage({ requestImage, prompt: (j) => j.scene })])
 *   await p.run(audioBlob)  // status "needs-consent" if a cloud stage would see audio-derived data; re-run with { cloudPolicy: "allow" }
 */
function usePipeline(stages, options = {}) {
  (0, _react.useMemo)(() => (0, _aiPipeline.validatePipeline)(stages), [stages]);
  const config = (0, _react.useRef)({
    stages,
    options
  });
  config.current = {
    stages,
    options
  };
  const [status, setStatus] = (0, _react.useState)("idle");
  const [steps, setSteps] = (0, _react.useState)([]);
  const [output, setOutput] = (0, _react.useState)(undefined);
  const [error, setError] = (0, _react.useState)(null);
  const [spentUsd, setSpentUsd] = (0, _react.useState)(0);
  const runId = (0, _react.useRef)(0);
  const abort = (0, _react.useRef)(null);
  const mounted = (0, _react.useRef)(true);
  (0, _react.useEffect)(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      abort.current?.abort();
    };
  }, []);
  const run = (0, _react.useCallback)(async (input, overrides = {}) => {
    const id = ++runId.current;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    const live = () => mounted.current && id === runId.current;
    if (live()) {
      setStatus("running");
      setSteps([]);
      setOutput(undefined);
      setError(null);
      setSpentUsd(0);
    }
    const {
      stages: current,
      options: defaults
    } = config.current;
    const result = await (0, _aiPipeline.runPipeline)(current, input, {
      signal: controller.signal,
      maxCostUsd: overrides.maxCostUsd ?? defaults.maxCostUsd,
      cloudPolicy: overrides.cloudPolicy ?? defaults.cloudPolicy,
      onStep: step => {
        if (live()) setSteps(all => [...all, step]);
      }
    });
    if (live()) {
      setStatus(result.status);
      setOutput(result.output);
      setError(result.error ?? null);
      setSpentUsd(result.spentUsd);
    }
    return result;
  }, []);
  const cancel = (0, _react.useCallback)(() => abort.current?.abort(), []);
  return {
    run,
    cancel,
    steps,
    output,
    status,
    error,
    spentUsd
  };
}