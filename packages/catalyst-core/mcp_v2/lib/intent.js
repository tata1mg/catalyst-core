"use strict"

/**
 * Intent classification for Catalyst MCP.
 *
 * RFC(devtools-mcp): moved here from mcp.js unchanged so it can be unit-tested
 * (test/intent.test.ts). The only behaviour changes are marked with
 * "RFC(devtools-mcp)" below:
 *   - new `performance` intent (placed first) and `browser` intent (placed
 *     right before `debug`)
 *   - guidance-vs-browser tie-break
 *   - extra "stay in scope" signals for runtime queries
 *   - tools that skip the out-of-scope gate
 *
 * Intent only drives the `_intent.next_action` hint and the out-of-scope gate.
 * The tool itself is still chosen by the model from the tool descriptions.
 */

const INTENT_PATTERNS = {
    // RFC(devtools-mcp): `performance` goes FIRST so "compare performance after the
    // refactor" isn't classified as `execute`, and so report questions ("analyze
    // this lighthouse report") always reach performance_check. Covers measuring
    // (benchmark, web vitals, metric names) and existing reports (Lighthouse, PSI,
    // WebPageTest, a report-like .json path).
    performance:
        /\b(benchmark\w*|lighthouse|web\s*vitals|lcp|cls|ttfb|fcp|inp|tbt|page\s*speed|pagespeed|psi|webpagetest|wpt|performance\s+(report|audit|numbers|score|metrics))\b|\bcompare\b.*\bperformance\b|\bmeasure\b.*\b(load|speed|performance)\b|\b(lh|lighthouse|psi|wpt|report|results?|trace)[\w.-]*\.json\b|\banaly[sz]e\b.*\b(report|results?|trace)\b|\b(this|attached|our)\s+(lighthouse\s+|psi\s+|pagespeed\s+|wpt\s+|webpagetest\s+|performance\s+)?(report|results?)\b/i,
    // execute = wants to DO something — only intent that should chain create_task_plan
    execute: /\b(convert|migrat|implement|set\s*up|add\s+support|upgrade|rewrite|refactor|integrate)\b/i,
    // guidance = wants to UNDERSTAND something — answer only, no task planning
    guidance:
        /\b(what\s+is|what\s+are|how\s+does|how\s+do|explain|show\s+me|tell\s+me|hook|api|usage|example)\b/i,
    status: /status|done|complet|finish|check.*config|config.*check|what.*(left|remain|todo|next|pending)|how far|progress/i,
    // feedback = wants to raise an issue, PR, or discussion on GitHub
    feedback:
        /\b(issue|bug\s+report|report\s+(a\s+)?bug|open\s+(an?\s+)?issue|create\s+(an?\s+)?issue|raise\s+(an?\s+)?issue|pull\s*request|open\s+(a\s+)?pr|raise\s+(a\s+)?pr|create\s+(a\s+)?pr|discussion|discuss|feature\s+request|proposal|suggest)\b/i,
    // RFC(devtools-mcp): `browser` = something is visibly wrong in the running page.
    // Placed after `guidance` and right BEFORE `debug`, so runtime symptoms get the
    // plan_browser_debug hint instead of the generic debug answer.
    browser:
        /\b(console|hydrat\w*|blank\s+(page|screen)|white\s+screen|slow|laggy|layout|overlap\w*|widget|populat\w*|click\w*|button|tap|after\s+navigat\w*|on\s+refresh|localhost|undefined|is\s+not\s+a\s+function|not\s+rendering|not\s+showing|spinner)\b|https?:\/\//i,
    debug: /error|fail|broken|not work|crash|issue|bug|why|wrong/i,
    build: /build|compile|webpack|vite|bundle|android|ios|platform/i,
    sync: /sync|update.*doc|fetch.*doc|latest.*doc/i,
}

// next_action tells the LLM exactly what to do after getting this response
const INTENT_NEXT_ACTION = {
    // RFC(devtools-mcp): next actions for the two new intents.
    performance:
        "performance_check — with report_path if the developer gave a Lighthouse/PSI/WebPageTest file; otherwise call it for the plan, collect the metrics, then call it again with `report`. Present the ranked findings. Do NOT call create_task_plan.",
    browser:
        "plan_browser_debug — follow its directions (Chrome DevTools MCP preferred; the app's get_runtime_snapshot first if exposed), compare with the code, fix, then run its verify checks. Do NOT call create_task_plan.",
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

// RFC(devtools-mcp): a query is "conceptual" when it asks to understand something.
// Used by the guidance-vs-browser tie-break: "how do I add a button" stays
// guidance, "show me the console errors" becomes browser.
const CONCEPTUAL = /\b(what\s+is|what\s+are|how\s+does|how\s+do|explain)\b/i

// Pre-existing in-scope keywords (unchanged).
const CATALYST_KEYWORDS = /catalyst|config|router|bridge|native|build|convert/i

// RFC(devtools-mcp): extra signals that keep a runtime query in scope even when no
// intent matched: a URL, an `…Error` name, a Catalyst error code (PREFLIGHT-001
// style), or a mention of a page, screen, widget, component or UI.
const RUNTIME_SCOPE_SIGNALS =
    /https?:\/\/|\b\w*Error\b|\b[A-Z][A-Z0-9]{1,11}-\d{3}\b|\b(page|screen|widget|component|ui)\b/i

// RFC(devtools-mcp): the model already chose these tools, so the out-of-scope gate
// in mcp.js must not reject their calls.
const GATE_EXEMPT_TOOLS = new Set(["plan_browser_debug", "performance_check"])

function classifyIntent(query) {
    const intents = []
    for (const [intent, pattern] of Object.entries(INTENT_PATTERNS)) {
        if (pattern.test(query)) intents.push(intent)
    }

    // RFC(devtools-mcp): guidance-vs-browser tie-break. `guidance` matches "show me",
    // so it would win over `browser`. If both match and the query isn't conceptual,
    // browser wins.
    if (intents[0] === "guidance" && intents.includes("browser") && !CONCEPTUAL.test(query)) {
        intents.splice(intents.indexOf("browser"), 1)
        intents.unshift("browser")
    }

    const primary = intents[0] || "unknown"
    return {
        intents,
        primary,
        out_of_scope:
            intents.length === 0 &&
            !CATALYST_KEYWORDS.test(query) &&
            // RFC(devtools-mcp): runtime-looking queries stay in scope.
            !RUNTIME_SCOPE_SIGNALS.test(query),
        next_action: INTENT_NEXT_ACTION[primary],
    }
}

// RFC(devtools-mcp): helper for mcp.js's gate.
function isGateExempt(toolName) {
    return GATE_EXEMPT_TOOLS.has(toolName)
}

// RFC(devtools-mcp): the out-of-scope message now lists the new capabilities.
const OUT_OF_SCOPE_MESSAGE =
    "This query is outside Catalyst MCP scope. MCP handles: conversion tracking, debugging, browser debugging of the running app, performance benchmarking and report analysis (Lighthouse / PageSpeed Insights / WebPageTest), config validation, build flow, architecture, task planning, doc sync, and GitHub issue creation."

module.exports = {
    INTENT_PATTERNS,
    INTENT_NEXT_ACTION,
    GATE_EXEMPT_TOOLS,
    OUT_OF_SCOPE_MESSAGE,
    classifyIntent,
    isGateExempt,
}
