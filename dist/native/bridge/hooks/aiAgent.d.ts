import type { Schema } from "./vision/schema.js";
export interface AgentTool {
    name: string;
    description: string;
    /** JSON Schema (subset) for the tool's arguments. Omit for a tool that takes none. */
    parameters?: Schema;
    /** The tool changes something outside the app (submits a form, sends a message, pays). It needs a yes first. */
    sideEffect?: boolean;
    run: (args: any, context: {
        signal: AbortSignal;
    }) => Promise<unknown> | unknown;
}
export interface AgentLimits {
    /** Model turns before stopping with "max-steps". Default 8. */
    maxSteps?: number;
    /** Stop with "max-spend" once the estimated cost of the calls so far reaches this (USD). Off by default. */
    maxSpendUsd?: number;
    /** Invalid replies in a row (not JSON, unknown tool, bad arguments) before stopping with "error". Default 2. */
    maxInvalid?: number;
    /** Tool results longer than this are cut (and say so) before the model sees them. Default 4000 characters. */
    maxResultChars?: number;
}
export type AgentStatus = "done" | "max-steps" | "max-spend" | "needs-consent" | "denied" | "cancelled" | "error";
export type AgentStep = {
    type: "tool";
    n: number;
    tool: string;
    args: unknown;
    outcome: "ok" | "error" | "declined";
    result?: unknown;
    error?: string;
} | {
    type: "invalid";
    n: number;
    raw: string;
    problems: string[];
} | {
    type: "final";
    n: number;
    output: string;
};
export interface AgentConfirmRequest {
    tool: string;
    args: unknown;
    description: string;
    /** Set by useAgent: pass it to approve(id) / deny(id) so an answer to an older prompt cannot settle a newer one. */
    id?: number;
}
export interface GenerateResult {
    output?: string;
    error?: Error | null;
    route?: {
        action: string;
        estimate?: {
            costUsd?: number;
        };
    } & Record<string, unknown>;
}
export interface RunAgentOptions {
    goal: string;
    tools: AgentTool[];
    /** One model call over the conversation so far. In the hook this is useAI().generate with consent applied. */
    generate: (messages: {
        role: string;
        content: string;
    }[]) => Promise<GenerateResult | null | undefined>;
    /** Asked before a sideEffect tool runs. Missing = declined. */
    confirm?: (request: AgentConfirmRequest) => Promise<boolean> | boolean;
    /** Extra instructions placed before the tool protocol (who the agent is, what it may do). */
    instructions?: string;
    limits?: AgentLimits;
    signal?: AbortSignal;
    /** Called as each step is recorded, so a UI can stream progress. */
    onStep?: (step: AgentStep) => void;
}
export interface AgentResult {
    status: AgentStatus;
    output: string;
    steps: AgentStep[];
    spentUsd: number;
    error?: Error;
    /** The routing decision that stopped the run, for "needs-consent" / "denied". */
    route?: GenerateResult["route"];
}
/** The protocol the model is told. Tool descriptions come from the app; nothing from a tool result is ever added here. */
export declare function buildAgentPrompt(tools: AgentTool[], instructions?: string): string;
export declare function runAgent(options: RunAgentOptions): Promise<AgentResult>;
