"use strict"

// Intent classification for tools/call queries (internal, not exposed as a tool).
// Lives outside mcp.js so it can be tested without starting the server.

const INTENT_PATTERNS = {
    // execute = wants to DO something — only intent that should chain create_task_plan
    execute: /\b(convert|migrat|implement|set\s*up|add\s+support|upgrade|rewrite|refactor|integrate)\b/i,
    // guidance = wants to UNDERSTAND something — answer only, no task planning
    guidance:
        /\b(what\s+is|what\s+are|how\s+does|how\s+do|explain|show\s+me|tell\s+me|hook|api|usage|example)\b/i,
    status: /status|done|complet|finish|check.*config|config.*check|what.*(left|remain|todo|next|pending)|how far|progress/i,
    // feedback = wants to raise an issue, PR, or discussion on GitHub.
    // No bare "issue": "I have an issue with routing" is a debug question (#275).
    feedback:
        /\b(bug\s+report|report\s+(a\s+)?bug|(open|create|raise|file|report|submit)\s+(an?\s+|the\s+|this\s+)?(new\s+)?(github\s+)?issue|github\s+issue|pull\s*request|open\s+(a\s+)?pr|raise\s+(a\s+)?pr|create\s+(a\s+)?pr|discussion|discuss|feature\s+request|proposal|suggest)\b/i,
    debug: /error|fail|broken|not work|crash|issue|bug|why|wrong/i,
    build: /build|compile|webpack|vite|bundle|android|ios|platform/i,
    sync: /sync|update.*doc|fetch.*doc|latest.*doc/i,
}

// next_action tells the LLM exactly what to do after getting this response
const INTENT_NEXT_ACTION = {
    execute: "create_task_plan — user wants to implement something. Plan and execute.",
    guidance: "answer_only — user asked a question. Return the answer. Do NOT call create_task_plan.",
    status: "answer_only — show status or config check result. Do NOT call create_task_plan.",
    debug: "answer_only — provide debug guidance. Do NOT call create_task_plan.",
    build: "answer_only — explain build flow. Do NOT call create_task_plan.",
    sync: "answer_only — sync complete. Do NOT call create_task_plan.",
    feedback:
        "answer_only — run the GitHub issue or PR workflow and show the created URL or markdown fallback. Do NOT call create_task_plan.",
    unknown: "answer_only — unclear intent. Return what you found. Do NOT call create_task_plan.",
}

function classifyIntent(query) {
    const intents = []
    for (const [intent, pattern] of Object.entries(INTENT_PATTERNS)) {
        if (pattern.test(query)) intents.push(intent)
    }
    const primary = intents[0] || "unknown"
    return {
        intents,
        primary,
        out_of_scope:
            intents.length === 0 && !/catalyst|config|router|bridge|native|build|convert/i.test(query),
        next_action: INTENT_NEXT_ACTION[primary],
    }
}

module.exports = { INTENT_PATTERNS, INTENT_NEXT_ACTION, classifyIntent }
