import type { AgentConfirmRequest, AgentLimits, AgentResult, AgentStatus, AgentStep, AgentTool } from "./aiAgent.js";
export type { AgentConfirmRequest, AgentLimits, AgentResult, AgentStatus, AgentStep, AgentTool } from "./aiAgent.js";
export type UseAgentStatus = "idle" | "running" | "awaiting-confirmation" | AgentStatus;
export interface AgentConsent {
    cloud?: boolean;
    download?: boolean;
}
export interface UseAgentOptions {
    tools: AgentTool[];
    /** Who the agent is and what it may do; the tool protocol is added after it. */
    instructions?: string;
    limits?: AgentLimits;
    /** Everything else goes to useAI (provider, model, routing, ...). Routing is "auto" unless set. */
    [aiOption: string]: unknown;
}
export interface UseAgentResult {
    /** Runs the agent on a goal. Resolves when it stops, whatever the reason. */
    run: (goal: string, consent?: AgentConsent) => Promise<AgentResult>;
    /**
     * Answer to `pendingConfirmation`: let the side-effecting tool run, or refuse it. Pass `pendingConfirmation.id` to
     * answer that prompt only: an answer carrying an id that is no longer the pending one (a late click on an older
     * prompt) is ignored. Without an id it answers whatever is pending.
     */
    approve: (id?: number) => void;
    deny: (id?: number) => void;
    cancel: () => void;
    status: UseAgentStatus;
    /** Every step so far, growing while the agent runs. */
    steps: AgentStep[];
    output: string;
    error: Error | null;
    /** A side-effecting tool the agent wants to run, waiting for approve() / deny(). */
    pendingConfirmation: AgentConfirmRequest | null;
    /** Estimated cost of the calls so far (USD). */
    spentUsd: number;
    route: unknown;
}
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
export declare function useAgent(options: UseAgentOptions): UseAgentResult;
