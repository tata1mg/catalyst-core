"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.useAgent = useAgent;
var _react = require("react");
var _useAI = require("./useAI.js");
var _aiAgent = require("./aiAgent.js");
/**
 * A runtime agent: the model picks a tool from `tools`, the app runs it, the result goes back, until it answers or a
 * limit stops it. Steps stream into `steps` as they happen. Limits (turns, spend), confirmation for tools marked
 * `sideEffect`, and the treatment of tool results as untrusted data are enforced in code (see aiAgent.ts), not left
 * to the prompt. With provider "auto" nothing leaves the device unless the routing policy allows it; when it does not,
 * `status` becomes "needs-consent" and run() can be called again with consent.
 *
 *   const agent = useAgent({ tools: [scanTool, fillFormTool, submitTool /* sideEffect: true *\/], limits: { maxSteps: 6 } })
 *   await agent.run("Scan this lab report and fill in the form")
 *   // agent.pendingConfirmation → agent.approve() / agent.deny()
 */
function useAgent(options) {
  const {
    tools,
    instructions,
    limits,
    ...aiOptions
  } = options;
  const ai = (0, _useAI.useAI)({
    provider: "auto",
    ...aiOptions
  });
  const aiRef = (0, _react.useRef)(ai);
  aiRef.current = ai;
  const config = (0, _react.useRef)({
    tools,
    instructions,
    limits
  });
  config.current = {
    tools,
    instructions,
    limits
  };
  const [status, setStatus] = (0, _react.useState)("idle");
  const [steps, setSteps] = (0, _react.useState)([]);
  const [output, setOutput] = (0, _react.useState)("");
  const [error, setError] = (0, _react.useState)(null);
  const [pending, setPending] = (0, _react.useState)(null);
  const [spentUsd, setSpentUsd] = (0, _react.useState)(0);
  const [route, setRoute] = (0, _react.useState)(null);
  const runId = (0, _react.useRef)(0);
  const abort = (0, _react.useRef)(null);
  const resolver = (0, _react.useRef)(null);
  const pendingId = (0, _react.useRef)(null);
  const confirmSeq = (0, _react.useRef)(0);
  const mounted = (0, _react.useRef)(true);
  const settle = (0, _react.useCallback)((allowed, id) => {
    // An answer aimed at a particular prompt settles only that prompt.
    if (id !== undefined && id !== pendingId.current) return;
    const resolve = resolver.current;
    resolver.current = null;
    pendingId.current = null;
    if (mounted.current) setPending(null);
    if (resolve) resolve(allowed);
  }, []);
  (0, _react.useEffect)(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      abort.current?.abort();
      settle(false);
    };
  }, [settle]);
  const run = (0, _react.useCallback)(async (goal, consent = {}) => {
    const id = ++runId.current;
    abort.current?.abort();
    settle(false);
    const controller = new AbortController();
    abort.current = controller;
    const live = () => mounted.current && id === runId.current;
    if (live()) {
      setStatus("running");
      setSteps([]);
      setOutput("");
      setError(null);
      setSpentUsd(0);
      setRoute(null);
    }
    const result = await (0, _aiAgent.runAgent)({
      goal,
      tools: config.current.tools,
      instructions: config.current.instructions,
      limits: config.current.limits,
      signal: controller.signal,
      // Ties the model call to this run's signal: replacing the run, cancel() or unmount settle it at once and stop the underlying
      // generation, instead of the agent staying blocked until the model eventually answers.
      generate: messages => new Promise((resolve, reject) => {
        const signal = controller.signal;
        const onAbort = () => {
          aiRef.current.cancel?.();
          resolve(null);
        };
        if (signal.aborted) return onAbort();
        signal.addEventListener("abort", onAbort, {
          once: true
        });
        Promise.resolve(aiRef.current.generate({
          messages
        }, consent)).then(value => {
          signal.removeEventListener("abort", onAbort);
          resolve(value);
        }, error => {
          signal.removeEventListener("abort", onAbort);
          reject(error);
        });
      }),
      confirm: request => new Promise(resolve => {
        if (!live()) return resolve(false);
        const id = ++confirmSeq.current;
        pendingId.current = id;
        resolver.current = resolve;
        setPending({
          ...request,
          id
        });
        setStatus("awaiting-confirmation");
      }),
      onStep: step => {
        if (!live()) return;
        setSteps(all => [...all, step]);
        setStatus("running");
      }
    });
    if (live()) {
      setStatus(result.status);
      setOutput(result.output);
      setError(result.error ?? null);
      setSpentUsd(result.spentUsd);
      setRoute(result.route ?? null);
      setPending(null);
    }
    return result;
  }, [settle]);
  const cancel = (0, _react.useCallback)(() => {
    abort.current?.abort();
    aiRef.current.cancel?.();
    settle(false);
  }, [settle]);
  return {
    run,
    approve: (0, _react.useCallback)(id => settle(true, id), [settle]),
    deny: (0, _react.useCallback)(id => settle(false, id), [settle]),
    cancel,
    status,
    steps,
    output,
    error,
    pendingConfirmation: pending,
    spentUsd,
    route
  };
}