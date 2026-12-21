#!/usr/bin/env node
/**
 * Catalyst MCP v2 — mcp.js (entry point)
 *
 * Startup validation → module init → JSON-RPC loop over stdio.
 *
 * Hard fails if:
 *   - No Catalyst package in package.json (not a catalyst project)
 *   - context.db missing (setup.js not run)
 *
 * Tool routing: LLM reads tool name + description to route.
 * No classifier code at runtime — descriptions use intent language.
 */

const fs = require("fs")
const path = require("path")
const readline = require("readline")
const { spawnSync } = require("node:child_process")

const { findCatalystRoot } = require("./lib/helpers")
const { openDatabase } = require("./lib/db")
const { seedKnowledgeBase, isKnowledgeBaseStale } = require("./lib/seed")
const conversion = require("./tools/conversion")
const config = require("./tools/config")
const debug = require("./tools/debug")
const build = require("./tools/build")
const tasks = require("./tools/tasks")
const sync = require("./tools/sync")
const knowledge = require("./tools/knowledge")
const github = require("./tools/github")
const errors = require("./tools/errors")
// the two new MCP tools — plan_browser_debug (browser debugging
// directions) and performance_check (plan + analyze stages).
const browser = require("./tools/browser")
const performance = require("./tools/performance")

const MCP_DIR = __dirname
const DB_PATH = path.join(MCP_DIR, "context.db")
const TASKS_PATH = path.join(MCP_DIR, "conversion-tasks.json")
const KB_PATH = path.join(MCP_DIR, "knowledge-base.json")

// ── Startup validation ────────────────────────────────────────────────────────

const projectInfo = findCatalystRoot()
if (!projectInfo) {
    process.stderr.write(
        JSON.stringify({
            jsonrpc: "2.0",
            error: {
                code: -32000,
                message:
                    "Not a Catalyst project. No catalyst-core or catalyst-core-internal dependency found in package.json.",
            },
            id: null,
        }) + "\n"
    )
    process.exit(1)
}
if (projectInfo.notInstalled) {
    process.stderr.write(
        JSON.stringify({
            jsonrpc: "2.0",
            error: {
                code: -32000,
                message: `${projectInfo.catalystPackageName} is listed in package.json (${projectInfo.catalystVersion}) but not installed in node_modules. Run: npm install`,
            },
            id: null,
        }) + "\n"
    )
    process.exit(1)
}

const dbMissing = !fs.existsSync(DB_PATH)
const dbEmpty = !dbMissing && fs.statSync(DB_PATH).size === 0

if (dbMissing || dbEmpty) {
    // Keep setup progress off the server's JSON-RPC stdout channel.
    const setupPath = path.join(MCP_DIR, "setup.js")
    try {
        const setup = spawnSync(process.execPath, [setupPath], { stdio: ["ignore", 2, 2] })
        if (setup.error) throw setup.error
        if (setup.status !== 0) throw new Error(setup.signal ? `setup terminated by ${setup.signal}` : `setup exited with status ${setup.status}`)
    } catch (setupErr) {
        process.stderr.write(
            JSON.stringify({
                jsonrpc: "2.0",
                error: {
                    code: -32000,
                    message: `context.db ${dbEmpty ? "is empty" : "not found"} at ${DB_PATH}. Auto-setup failed: ${setupErr.message}. Run manually: node ${setupPath}`,
                },
                id: null,
            }) + "\n"
        )
        // process.exit(1) instead of exitCode+return: this is top-level script code
        // (not inside a function), and ESLint here rejects top-level return even
        // though Node's CommonJS wrapper allows it. Matches the exit pattern used
        // by the other startup-validation failures above (L49, L62).
        process.exit(1)
    }
}

let db
try {
    db = openDatabase(DB_PATH)
    // knowledge-base.json changed since context.db was seeded (package update,
    // git pull): seed again so answers come from the file on disk.
    if (isKnowledgeBaseStale(db, KB_PATH)) {
        knowledge.init(db) // adds columns older DBs lack
        seedKnowledgeBase(db, KB_PATH)
        db.exec(`DROP TABLE IF EXISTS fk_fts`)
    }
} catch (e) {
    process.stderr.write(
        JSON.stringify({
            jsonrpc: "2.0",
            error: { code: -32000, message: `Failed to open context.db: ${e.message}` },
            id: null,
        }) + "\n"
    )
    process.exit(1)
}
const CONVERSION_TASKS = JSON.parse(fs.readFileSync(TASKS_PATH, "utf8"))

// ── Module init ───────────────────────────────────────────────────────────────

conversion.init(projectInfo, CONVERSION_TASKS)
config.init(projectInfo)
debug.init(db)
build.init(db)
tasks.init(db)
sync.init(db)
knowledge.init(db)
github.init(projectInfo)
// both tools load their own JSON data files (browser-playbooks.json,
// benchmark-protocol.json, runtime-recipes.json) and need the project root for
// project facts (config, routes, component files).
browser.init(projectInfo)
performance.init(projectInfo)
errors.init()

// ── Intent classification (internal, not exposed as tool) ─────────────────────

const INTENT_PATTERNS = {
    // performance = measure the app or read a Lighthouse / PSI / WebPageTest report.
    // First, so "compare performance after the refactor" isn't classified as execute.
    performance:
        /\bregress\w*\b.*\b(perf\w*|speed|slow\w*|load(ing)?\s+time|lcp|cls|ttfb|tbt|fcp|inp|vitals|bundle)\b|\b(perf\w*|speed|slow\w*|load(ing)?\s+time|lcp|cls|ttfb|tbt|fcp|inp|vitals|bundle)\b.*\bregress\w*|\b(benchmark\w*|sluggish|got\s+slower|slower\s+than|lighthouse|web\s*vitals|lcp|cls|ttfb|fcp|inp|tbt|page\s*speed|pagespeed|psi|webpagetest|wpt|performance\s+(report|audit|numbers|score|metrics))\b|\bcompare\b.*\bperformance\b|\bmeasure\b.*\b(load|speed|performance)\b|\b(lh|lighthouse|psi|wpt|report|results?|trace)[\w.-]*\.json\b|\banaly[sz]e\b.*\b(report|results?|trace)\b|\b(this|attached|our)\s+(lighthouse\s+|psi\s+|pagespeed\s+|wpt\s+|webpagetest\s+|performance\s+)?(report|results?)\b/i,
    // execute = wants to DO something — only intent that should chain create_task_plan
    execute: /\b(convert|migrat|implement|set\s*up|add\s+support|upgrade|rewrite|refactor|integrate)\b/i,
    // guidance = wants to UNDERSTAND something — answer only, no task planning
    guidance:
        /\b(what\s+is|what\s+are|how\s+does|how\s+do|explain|show\s+me|tell\s+me|hook|api|usage|example)\b/i,
    status: /status|done|complet|finish|check.*config|config.*check|what.*(left|remain|todo|next|pending)|how far|progress/i,
    // feedback = wants to raise an issue, PR, or discussion on GitHub
    feedback:
        /\b(issue|bug\s+report|report\s+(a\s+)?bug|open\s+(an?\s+)?issue|create\s+(an?\s+)?issue|raise\s+(an?\s+)?issue|pull\s*request|open\s+(a\s+)?pr|raise\s+(a\s+)?pr|create\s+(a\s+)?pr|discussion|discuss|feature\s+request|proposal|suggest)\b/i,
    // browser = something is visibly wrong in the running page. Before debug, so
    // runtime symptoms get the plan_browser_debug hint.
    browser:
        /\b(console|hydrat\w*|blank\s+(page|screen)|white\s+screen|slow|laggy|layout|overlap\w*|widget|populat\w*|click\w*|button|tap|after\s+navigat\w*|on\s+refresh|localhost|undefined|is\s+not\s+a\s+function|not\s+rendering|not\s+showing|spinner)\b|https?:\/\//i,
    debug: /error|fail|broken|not work|crash|issue|bug|why|wrong/i,
    build: /build|compile|webpack|vite|bundle|android|ios|platform/i,
    sync: /sync|update.*doc|fetch.*doc|latest.*doc/i,
}

// next_action tells the LLM exactly what to do after getting this response
const INTENT_NEXT_ACTION = {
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

// "how do I add a button" stays guidance; "show me the console errors" becomes browser.
const CONCEPTUAL_QUERY = /\b(what\s+is|what\s+are|how\s+does|how\s+do|explain)\b/i

// Runtime-looking queries stay in scope even when no intent matched: a URL, an
// `…Error` name, a Catalyst error code, or a page / screen / widget / component / UI.
const RUNTIME_SCOPE_SIGNALS =
    /https?:\/\/|\b\w*Error\b|\b[A-Z][A-Z0-9]{1,11}-\d{3}\b|\b(page|screen|widget|component|ui)\b/i

// The model already chose these tools, so the out-of-scope gate never rejects them.
const GATE_EXEMPT_TOOLS = new Set(["plan_browser_debug", "performance_check"])

// "What is LCP?" asks for an explanation; it must not get a measuring plan. A question
// stays with guidance unless it also points at something to measure or analyse.
const EXPLAIN_QUESTION = /^\s*(what\s+(is|are|does)|explain|how\s+does)\b/i
const MEASURE_SIGNALS = /\b(report|results?|benchmark\w*|measure|compare|analy[sz]e|audit|score|my|our|this|attached|slow)\b|\.json\b|https?:\/\//i

// A failing page ("returns 500", "no results", "regressed ... error") is a runtime symptom even when
// the wording also says "upgrade" or "load".
const FUNCTIONAL_FAILURE = /\breturns?\s+(a\s+)?[45]\d\d\b|\bno\s+results\b|\bregress\w*\b.*\b(error|fail\w*|broke\w*|crash\w*|[45]\d\d)\b/i
const PAGE_SLOWNESS = /\bslow\b/i
const INTERACTION_HANDLER = /\b(?:click|tap)\s+handler\b/i

function classifyIntent(query) {
    const intents = []
    for (const [intent, pattern] of Object.entries(INTENT_PATTERNS)) {
        if (pattern.test(query) || (intent === "performance" && PAGE_SLOWNESS.test(query) && !INTERACTION_HANDLER.test(query))) {
            intents.push(intent)
        }
    }
    // guidance matches "show me", so it would win over browser for runtime queries.
    if (intents[0] === "guidance" && intents.includes("browser") && !CONCEPTUAL_QUERY.test(query)) {
        intents.splice(intents.indexOf("browser"), 1)
        intents.unshift("browser")
    }
    if (
        intents[0] === "performance" &&
        intents.includes("guidance") &&
        EXPLAIN_QUESTION.test(query) &&
        !MEASURE_SIGNALS.test(query)
    ) {
        intents.splice(intents.indexOf("guidance"), 1)
        intents.unshift("guidance")
    }
    if (FUNCTIONAL_FAILURE.test(query) && intents[0] !== "browser") {
        const i = intents.indexOf("browser")
        if (i >= 0) intents.splice(i, 1)
        intents.unshift("browser")
    }
    const primary = intents[0] || "unknown"
    return {
        intents,
        primary,
        out_of_scope:
            intents.length === 0 &&
            !/catalyst|config|router|bridge|native|build|convert/i.test(query) &&
            !RUNTIME_SCOPE_SIGNALS.test(query),
        next_action: INTENT_NEXT_ACTION[primary],
    }
}

// ── Tool definitions ──────────────────────────────────────────────────────────

const TOOLS = [
    {
        name: "get_conversion_tasks",
        description:
            "Use when the developer asks: 'what do I need to convert?', 'what's left to do?', 'show me pending tasks', 'what do I fix next?', or asks to migrate between Catalyst versions. Detects the installed catalyst-core generation and keeps legacy 0.2.x webpack/router guidance separate from current 0.3.x Vite/integrated-router guidance.",
        inputSchema: {
            type: "object",
            properties: {
                project_path: {
                    type: "string",
                    description: "Path to the catalyst project root. Defaults to cwd.",
                },
                filter: {
                    type: "string",
                    enum: ["all", "critical", "native", "enhancements"],
                    description:
                        "Filter by tier: 'critical' = Tier 1 (routing/config/server), 'native' = Tier 2 (WEBVIEW_CONFIG/icons), 'enhancements' = Tier 3 (hooks). Defaults to all.",
                },
                include_not_applicable: {
                    type: "boolean",
                    description:
                        "Include tasks where the feature is not used in this project. Default false.",
                },
            },
        },
    },
    {
        name: "get_conversion_status",
        description:
            "Use when the developer asks: 'how far along am I?', 'what have I completed?', 'show my conversion progress', or 'what's done vs pending?'. Reports the detected Catalyst generation so 0.2.x and 0.3.x requirements are never mixed.",
        inputSchema: {
            type: "object",
            properties: {
                project_path: {
                    type: "string",
                    description: "Path to the catalyst project root. Defaults to cwd.",
                },
                include_not_applicable: {
                    type: "boolean",
                    description:
                        "Include tasks where the feature is not used in this project. Default false.",
                },
            },
        },
    },
    {
        name: "debug_issue",
        description:
            "Use when the developer reports an error, something is broken, or asks 'why is X not working?'. Matches the symptom against known_errors in the DB and returns cause + fix. Also queries relevant framework_knowledge rows by layer.",
        inputSchema: {
            type: "object",
            properties: {
                symptom: {
                    type: "string",
                    description: "The error message, behavior, or problem description.",
                },
                layer: {
                    type: "string",
                    enum: ["Config", "Build", "Bridge", "Runtime", "Component"],
                    description: "Optional layer hint to narrow search.",
                },
            },
            required: ["symptom"],
        },
    },
    {
        name: "explain_error",
        description:
            "Use when the developer has a specific catalyst-core error code (e.g. 'PREFLIGHT-001', 'BUNDLE-000') and wants to know what it means and how to fix it. Looks it up against the generated errors/ registry. If the code isn't catalyst-owned (e.g. a raw Vite/Rollup/Gradle/Xcode code), says so rather than guessing — those are not reinterpreted.",
        inputSchema: {
            type: "object",
            properties: {
                code: {
                    type: "string",
                    description: "The error code to explain, e.g. 'PREFLIGHT-001'.",
                },
            },
            required: ["code"],
        },
    },
    {
        name: "check_config",
        description:
            "Use when the developer asks: 'is my config correct?', 'check my WEBVIEW_CONFIG', 'validate my setup', 'what's wrong with my config?'. Reads WEBVIEW_CONFIG from the project and validates required fields for both platforms.",
        inputSchema: {
            type: "object",
            properties: {
                project_path: {
                    type: "string",
                    description: "Path to the catalyst project root. Defaults to cwd.",
                },
                platform: {
                    type: "string",
                    enum: ["android", "ios", "both"],
                    description: "Which platform config to check. Defaults to both.",
                },
            },
        },
    },
    {
        name: "get_build_flow",
        description:
            "Use when the developer asks about building, serving, or deploying. Returns version-aware flows: webpack-era behavior for Catalyst 0.2.x and Vite client/server behavior for Catalyst 0.3.x+, plus project config warnings and related known errors.",
        inputSchema: {
            type: "object",
            properties: {
                platform: {
                    type: "string",
                    enum: ["android", "ios", "web"],
                    description: "Target platform.",
                },
                mode: {
                    type: "string",
                    enum: ["dev", "build", "production", "staging", "release"],
                    description: "Build/serve mode. Defaults to dev for web, debug for native.",
                },
                symptom: {
                    type: "string",
                    description:
                        'Optional: describe the error or problem (e.g. "gradle build fails", "app not installing"). Surfaces related known errors alongside the flow.',
                },
            },
            required: ["platform"],
        },
    },
    {
        name: "get_architecture_diagram",
        description:
            "Use when the developer asks how something works architecturally — e.g. 'how does the universal app work?', 'explain the bridge', 'show me request lifecycle', 'how does routing work?', 'what part of the config controls X?', 'show me the build pipeline'. Returns a layered a→b→c flow diagram with project-specific context and known pitfalls.",
        inputSchema: {
            type: "object",
            properties: {
                feature: {
                    type: "string",
                    description:
                        'What to diagram. Examples: "universal app", "request lifecycle", "bridge architecture", "build pipeline", "routing". Free text — will be matched to the best diagram.',
                },
                symptom: {
                    type: "string",
                    description:
                        'Optional: describe a problem (e.g. "bridge not responding"). Surfaces related known errors alongside the diagram.',
                },
            },
            required: ["feature"],
        },
    },
    {
        name: "create_task_plan",
        description:
            "Use when the developer wants to DO something — 'help me convert this app', 'plan out the migration', 'I want to add camera support', 'guide me through implementing X'. Intent: execute. Creates a step-by-step plan persisted in DB — survives context resets.",
        inputSchema: {
            type: "object",
            properties: {
                goal: {
                    type: "string",
                    description:
                        'One sentence describing what the developer wants to accomplish. e.g. "Convert 1mg_web to universal app" or "Add camera support to checkout flow".',
                },
                steps: {
                    type: "array",
                    description:
                        "Optional: provide custom steps as strings or {title, detail} objects. If omitted, steps are auto-generated from the goal.",
                    items: { type: ["string", "object"] },
                },
            },
            required: ["goal"],
        },
    },
    {
        name: "update_task_step",
        description:
            "Use when the developer says: 'mark step X done', 'I finished step 2', 'this step is blocked', 'move to next step', 'add a note to step 1'. Updates the active plan in DB and auto-advances to the next step.",
        inputSchema: {
            type: "object",
            properties: {
                step_index: { type: "number", description: "Zero-based index of the step to update." },
                status: {
                    type: "string",
                    enum: ["done", "blocked", "skipped", "in_progress", "pending"],
                    description: 'New status for the step. Defaults to "done".',
                },
                note: {
                    type: "string",
                    description:
                        "Optional note or finding to attach to this step (e.g. what was discovered, why it is blocked).",
                },
                plan_slug: {
                    type: "string",
                    description:
                        "Optional: target a specific plan by slug. Defaults to the current active plan.",
                },
            },
            required: ["step_index"],
        },
    },
    {
        name: "get_active_task",
        description:
            "Use when the developer asks: 'what was I doing?', 'where did I leave off?', 'resume my task', 'what is the current step?', 'show me my plan'. Returns current active plan with pending steps and progress. Call this at the start of any session to restore context.",
        inputSchema: {
            type: "object",
            properties: {
                include_all_steps: {
                    type: "boolean",
                    description:
                        "If true, include completed and skipped steps too. Default: false (only pending/in_progress/blocked).",
                },
            },
        },
    },
    {
        name: "close_task_plan",
        description:
            "Use when the developer says: 'close the task', 'I am done', 'mark plan complete', 'finish the task', 'clean up the task file'. All steps must be terminal (done/skipped/blocked) before closing. Asks the developer whether to delete the task MD file. If delete_file:true, deletes .mcp_tasks/<slug>.md and removes the DB record. If delete_file:false (default), keeps the file for review and marks it done.",
        inputSchema: {
            type: "object",
            properties: {
                delete_file: {
                    type: "boolean",
                    description:
                        "If true, delete the .mcp_tasks/<slug>.md file after closing. If false (default), keep it for reference.",
                },
                plan_slug: {
                    type: "string",
                    description:
                        "Optional: target a specific plan by slug. Defaults to the current active or last completed plan.",
                },
            },
        },
    },
    {
        name: "query_knowledge",
        description:
            "Use when the developer asks ANY question about Catalyst — how-to, conceptual, debugging, or setup. Examples: 'how do I add meta tags?', 'how does routing work?', 'what hooks are available?', 'how do I set the page title?', 'explain the bridge', 'list all native hooks', 'how does getDeviceInfo work', 'how do I add SEO?', 'how do I use setMetaData?'. Intent: guidance. CRITICAL: Before calling, expand the user's plain-English terms into Catalyst-specific technical keywords. Examples: 'meta tags' → ['setMetaData', 'metaTags', 'Head', 'seo']; 'page title' → ['setMetaData', 'title', 'meta']; 'SEO' → ['setMetaData', 'MetaTag', 'seo', 'head']; 'fonts' → ['document', 'Head', 'custom-document']. Always include both the user's words AND the likely Catalyst API names. Do NOT pass a section unless you are certain — omit section when unsure to search all sections. Do NOT search node_modules or the filesystem — use this tool instead.",
        inputSchema: {
            type: "object",
            properties: {
                query: {
                    type: "string",
                    description:
                        "The original user question verbatim. Used for display and intent classification.",
                },
                keywords: {
                    type: "array",
                    items: { type: "string" },
                    description:
                        'Catalyst-specific technical terms expanded from the user query. Always expand plain-English to API names: "meta tags" → ["setMetaData","metaTags","Head","seo"]; "page title" → ["setMetaData","title"]; "SEO" → ["setMetaData","MetaTag","seo"]; "native hooks" → ["useCamera","useFilePicker","hooks"]; "data fetching" → ["serverFetcher","serverDataFetcher"]; "routing" → ["getRoutes","matchPath","RouterDataProvider"]. Include both user terms and expanded API names for best FTS match.',
                },
                section: {
                    type: "string",
                    enum: [
                        "framework_identity",
                        "data_fetching",
                        "routing",
                        "native_hooks",
                        "bridge_architecture",
                        "build_system",
                        "caching",
                        "config_structure",
                        "known_errors",
                        "security",
                        "server_structure",
                        "seo_metadata",
                        "transport_architecture",
                        "webview_config",
                        "version_migration",
                        "webmcp",
                    ],
                    description:
                        "Optional: only pass when you are certain of the section. Omit if unsure — wrong section returns zero results.",
                },
                github_files: {
                    type: "array",
                    items: { type: "string" },
                    description:
                        'Optional: catalyst-core source file paths to fetch from GitHub if KB has no match. E.g. ["src/native/bridge/WebBridge.js", "src/native/bridge/hooks.js"]. Use when you know where in the source the answer lives.',
                },
                _query: {
                    type: "string",
                    description: "Pass the original user query here verbatim for intent classification.",
                },
            },
            required: ["query"],
        },
    },
    {
        name: "sync_knowledge_base",
        description:
            "Use when the developer asks: 'sync docs', 'update framework knowledge', 'fetch latest catalyst docs'. Intent: sync. Pulls the latest knowledge-base.json from tata1mg/catalyst-core@main and re-seeds the KB. Maintenance only — no task planning needed after.",
        inputSchema: {
            type: "object",
            properties: {
                force: {
                    type: "boolean",
                    description: "Force re-fetch all pages even if unchanged. Defaults to false.",
                },
            },
        },
    },
    {
        name: "create_github_issue",
        description:
            "Use when the developer wants to create, raise, report, preview, or publish a GitHub issue for catalyst-core, or after the LLM discovers that a problem is likely caused by catalyst-core framework behavior and the developer agrees to raise an issue. This single tool first asks the developer to select labels when labels are omitted. After labels are supplied, it gathers project context, renders the issue using the selected/suggested template, searches duplicates using duplicate_search_query when provided, supports preview with dry_run:true, publishes only when dry_run:false is explicitly passed, and falls back to a markdown draft on auth/network/API failure. Default to dry_run:true first; if label_selection_required is returned, ask the developer to select labels before collecting/rendering the rest of the issue. Intent: feedback.",
        inputSchema: {
            type: "object",
            properties: {
                dry_run: {
                    type: "boolean",
                    description:
                        "Defaults to true. When true, returns rendered preview, labels, duplicate candidates, and gathered context without publishing. Pass false only after explicit developer approval.",
                },
                project_path: {
                    type: "string",
                    description: "Path to the catalyst app root. Defaults to detected project root.",
                },
                title: {
                    type: "string",
                    description:
                        "Short, descriptive issue title. E.g. 'RouterDataProvider fails on nested dynamic routes'.",
                },
                body: {
                    type: "string",
                    description:
                        "Full issue description. Plain text is upgraded into the catalyst-core issue style; already structured markdown is preserved.",
                },
                summary: {
                    type: "string",
                    description: "Structured issue summary if body is not already composed.",
                },
                issue_template: {
                    type: "string",
                    enum: ["bug", "enhancement", "documentation", "dependencies", "question"],
                    description:
                        "Optional template to force. Use bug for broken behavior, enhancement for feature requests, documentation for docs/examples, dependencies for package updates, question for clarification.",
                },
                current_behavior: {
                    type: "string",
                    description: "What happens today.",
                },
                steps_to_reproduce: {
                    type: "array",
                    items: { type: "string" },
                    description: "Steps to reproduce the issue.",
                },
                expected_behavior: {
                    type: "string",
                    description: "What should happen.",
                },
                actual_behavior: {
                    type: "string",
                    description: "What actually happens.",
                },
                error_logs: {
                    type: "string",
                    description: "Error logs or stack traces.",
                },
                preflight_checklist: {
                    type: "array",
                    items: { type: "string" },
                    description:
                        "Optional checklist items for bug reports. Defaults to searched issues, single issue, and included repro/environment/logs.",
                },
                what_i_tried: {
                    type: "string",
                    description: "Troubleshooting already attempted.",
                },
                additional_information: {
                    type: "string",
                    description: "Additional context that does not fit the primary sections.",
                },
                related_issues: {
                    type: "array",
                    items: { type: "string" },
                    description: "Related GitHub issues or links.",
                },
                root_cause: {
                    type: "string",
                    description: "Technical notes or suspected root cause.",
                },
                proposed_fix: {
                    type: "string",
                    description: "Concrete suggested fix.",
                },
                optional_followups: {
                    type: "array",
                    items: { type: "string" },
                    description: "Follow-up cleanup, docs, or test suggestions.",
                },
                environment: {
                    type: "object",
                    description:
                        "Environment details such as platform, OS, browser, device, Node/npm versions.",
                },
                labels: {
                    type: "array",
                    items: { type: "string" },
                    description:
                        "Required after the initial label-selection step. Valid catalyst-core labels: bug, dependencies, documentation, duplicate, enhancement, good first issue, help wanted, invalid, question, wontfix. If omitted, the tool returns label_selection_required and does not gather context, render a full preview, search duplicates, or publish.",
                },
                images: {
                    type: "array",
                    items: { type: "object" },
                    description:
                        "Optional image URLs or local image paths. URLs are embedded directly; local paths are preserved for fallback/manual upload.",
                },
                duplicate_search_query: {
                    type: "string",
                    description:
                        "Optional focused search query for duplicate detection, supplied by the LLM from the issue context. Use the same query reviewed in the dry_run:true preview.",
                },
                duplicate_review_confirmed: {
                    type: "boolean",
                    description:
                        "Set true only after a dry_run:true preview or blocked publish returned duplicate candidates, those candidates were shown to the developer, and the developer explicitly confirmed this issue is distinct and should still be published.",
                },
                sensitive_data_confirmed: {
                    type: "boolean",
                    description:
                        "Set true only after a dry_run:true preview or blocked publish returned sensitive_data_review.required_before_publish=true, the config/sensitive-looking data warning and rendered issue preview were shown to the developer, and the developer explicitly confirmed this data may be posted to GitHub.",
                },
                duplicate_review_note: {
                    type: "string",
                    description:
                        "Optional short note explaining why the issue is not a duplicate, after the developer confirms publishing.",
                },
                files: {
                    type: "array",
                    items: { type: "string" },
                    description: "Optional explicit project files to include as context snippets.",
                },
                _query: {
                    type: "string",
                    description: "Original user query for intent classification.",
                },
            },
        },
    },
    {
        name: "create_github_pr",
        description:
            "Use when the developer wants to open, raise, create, or publish a GitHub pull request for catalyst-core. Resolves the head branch from the current git checkout (or the head arg), renders the PR body in the shape of the matching .github/PULL_REQUEST_TEMPLATE (fix / feature / chore) from the structured fields, appends the shared checklist, and previews with dry_run:true. Publishes via the GitHub API only when dry_run:false is explicitly passed, and only if the head branch is already pushed to origin (it does not push for you). Default to dry_run:true first. Intent: feedback.",
        inputSchema: {
            type: "object",
            properties: {
                dry_run: {
                    type: "boolean",
                    description:
                        "Defaults to true. When true, returns the rendered PR preview (title, head → base, change type, body, commits ahead of base) without publishing. Pass false only after explicit developer approval.",
                },
                change_type: {
                    type: "string",
                    enum: ["fix", "feature", "chore"],
                    description:
                        "Which PR template to render. Omit to infer from the title/summary. fix = bug fix, feature = new capability, chore = no behaviour change (deps, CI, refactor, docs).",
                },
                title: {
                    type: "string",
                    description:
                        "PR title. Use a conventional-commit prefix (fix: / feat: / chore:) to match the repo's commitlint config.",
                },
                body: {
                    type: "string",
                    description:
                        "Full PR description. Already-structured markdown (with ## headings) is preserved as-is; plain text and the structured fields below are laid out in the template's section order.",
                },
                summary: {
                    type: "string",
                    description:
                        "One or two sentences on what the PR changes. Used when body is not composed.",
                },
                head: {
                    type: "string",
                    description:
                        "Head branch. Defaults to the current branch (git rev-parse --abbrev-ref HEAD).",
                },
                base: {
                    type: "string",
                    description:
                        "Base branch to merge into. Defaults to 'main'. Pass the epic/story branch when the PR rides a stack (e.g. epic/329).",
                },
                draft: {
                    type: "boolean",
                    description: "Open as a draft PR. Defaults to true.",
                },
                closes_issue: {
                    type: ["string", "number"],
                    description:
                        "Issue number this PR closes. Renders a 'Closes #<n>' line at the top of the body.",
                },
                root_cause: {
                    type: "string",
                    description:
                        "fix: what was actually wrong, at the level of the offending line or contract.",
                },
                repro: {
                    type: "string",
                    description:
                        "fix: minimal steps or the failing input that triggered the bug before this change.",
                },
                fix: {
                    type: "string",
                    description: "fix: what this PR changes and why that closes the root cause.",
                },
                regression_test: {
                    type: "string",
                    description:
                        "fix: the test added that fails without the fix and passes with it, or why none was added.",
                },
                affected_error_codes: {
                    type: "string",
                    description:
                        "fix: CatalystError codes whose behaviour or wording this touches, or 'none'.",
                },
                what: {
                    type: "string",
                    description: "feature: the capability being added, in one or two sentences.",
                },
                why: {
                    type: "string",
                    description: "feature: the problem it solves or the use case it unblocks.",
                },
                new_error_codes: {
                    type: "string",
                    description:
                        "feature: new CatalystError code(s) introduced + confirmation errors/ docs were regenerated (node packages/catalyst-core/src/errors/generateDocs.js), or 'No new error codes'.",
                },
                coverage_delta: {
                    type: "string",
                    description: "feature: what is now covered that was not, and the delta if known.",
                },
                change_trigger: {
                    type: "string",
                    description:
                        "chore: what triggered this — dependency bump, CI tweak, flaky job, refactor, doc drift.",
                },
                change: {
                    type: "string",
                    description: "chore: what this PR does.",
                },
                no_behaviour_change: {
                    type: ["boolean", "string"],
                    description:
                        "chore: pass true to check the 'no runtime behaviour change' confirmation box in the rendered body.",
                },
                project_path: {
                    type: "string",
                    description: "Path to the catalyst repo root. Defaults to detected project root.",
                },
                _query: {
                    type: "string",
                    description: "Original user query for intent classification.",
                },
            },
        },
    },
    // plan_browser_debug — returns DIRECTIONS (what to check, where
    // Catalyst keeps it), never Chrome DevTools tool calls. The agent picks the tools.
    {
        name: "plan_browser_debug",
        description:
            "Use when something is visibly wrong in the RUNNING app: a widget is empty or shows 'undefined', console errors, hydration warnings, a blank page, a click that does nothing, works on refresh but not after navigating, or a broken layout. For a slow page call performance_check first (numbers), then this tool with the SLOW_PAGE playbook if the numbers do not explain it. Also when the developer pastes a localhost URL or a runtime error. Returns a Catalyst-specific debugging playbook: directions for collecting browser evidence (Chrome DevTools MCP preferred; the app's get_runtime_snapshot WebMCP tool first if exposed), project facts (route, component file, dev-server state), static findings from source, code steps and verify checks. Not for performance numbers — use performance_check.",
        inputSchema: {
            type: "object",
            properties: {
                query: { type: "string", description: "The developer's words describing the problem." },
                playbook: {
                    type: "string",
                    enum: [
                        "TRIAGE",
                        "WIDGET_DATA_MISMATCH",
                        "DATA_NOT_LOADING",
                        "NAVIGATION_MISMATCH",
                        "INTERACTION_BROKEN",
                        "HYDRATION_MISMATCH",
                        "CONSOLE_ERRORS",
                        "BLANK_PAGE",
                        "LAYOUT_BUG",
                        "SLOW_PAGE",
                    ],
                    description: "The playbook id, when you can tell which kind of problem it is. Omit to let the server pick.",
                },
                route: {
                    type: "string",
                    description: "Route path or name (home / homepage / landing → '/').",
                },
                url: {
                    type: "string",
                    description: "Full URL as given, query string included. Used instead of route when both are given.",
                },
                error_text: { type: "string", description: "Pasted error, stack trace or error code." },
                element_hint: {
                    type: "string",
                    description: "The widget or button the developer named, e.g. 'Top deals', 'Add to cart'.",
                },
                project_path: { type: "string", description: "Path to the catalyst project root. Defaults to cwd." },
                _query: { type: "string", description: "Original user query for intent classification." },
            },
            required: ["query"],
        },
    },
    // performance_check — one tool, two stages chosen by its inputs:
    // plan (no report) or analyze (report / report_path). Mixed inputs are rejected.
    {
        name: "performance_check",
        description:
            "Use for performance: 'my page is slow', 'why is the JS so big', 'bundle size', 'slow LCP', 'performance report', 'page is slow, give me numbers', 'benchmark', 'web vitals', 'compare performance after the refactor', or when the developer gives a Lighthouse / PageSpeed Insights / WebPageTest report. Two stages, chosen by the inputs: (1) PLAN — pass routes/profiles/runs (no report): returns how to measure (profiles, metric definitions and thresholds, collect rules, directions, report shape). (2) ANALYZE — pass `report` (the normalized reports you measured) OR `report_path` (a Lighthouse/PSI/WebPageTest JSON file): returns ranked Catalyst-specific findings (likely cause, fix, files), next evidence and a re-measure step. Never mix plan inputs with report inputs.",
        inputSchema: {
            type: "object",
            properties: {
                routes: {
                    oneOf: [{ type: "array", items: { type: "string" } }, { type: "string", enum: ["all"] }],
                    description: "PLAN: routes to measure, or 'all' for every static route.",
                },
                profiles: {
                    type: "array",
                    items: { type: "string", enum: ["mobile", "desktop"] },
                    description: "PLAN: device profiles. Default ['mobile'].",
                },
                runs: { type: "number", description: "PLAN: runs per route × profile, 1–10. Default 3." },
                route_params: {
                    type: "object",
                    description: "PLAN: sample values for dynamic routes, e.g. { '/product/:id': { id: '123' } }.",
                },
                label: { type: "string", description: "PLAN: a label for this benchmark, e.g. 'before refactor'." },
                report: {
                    oneOf: [{ type: "object" }, { type: "array", items: { type: "object" } }],
                    description: "ANALYZE: one or more normalized reports (the report_shape from the plan stage).",
                },
                report_path: {
                    type: "string",
                    description: "ANALYZE: path to a Lighthouse, PageSpeed Insights or WebPageTest JSON file.",
                },
                url: { type: "string", description: "ANALYZE: the page URL, when the report doesn't say." },
                route: { type: "string", description: "ANALYZE: the route, when the report doesn't say." },
                build: {
                    type: "string",
                    enum: ["dev", "prod"],
                    description: "ANALYZE: build type, when it can't be inferred.",
                },
                compare_with: {
                    oneOf: [{ type: "string" }, { type: "object" }],
                    description:
                        "ANALYZE: an earlier report for a before/after delta — a file path or a normalized report inline.",
                },
                confirm_site: {
                    oneOf: [{ type: "string" }, { type: "array", items: { type: "string" } }],
                    description:
                        "ANALYZE: host(s) the developer confirmed are THIS project's deployed site. Pass it after a needs_confirmation answer. The response says whether it was remembered.",
                },
                foreign_report: {
                    type: "boolean",
                    description:
                        "ANALYZE: the report is for a different site. Numbers are rated, but findings do not point at this project's files.",
                },
                project_path: { type: "string", description: "Path to the catalyst project root. Defaults to cwd." },
                _query: { type: "string", description: "Original user query for intent classification." },
            },
        },
    },
]

// ── Tool handler dispatch ─────────────────────────────────────────────────────

const TOOL_HANDLERS = {
    get_conversion_tasks: conversion.handle_get_conversion_tasks,
    get_conversion_status: conversion.handle_get_conversion_status,
    debug_issue: debug.handle_debug_issue,
    check_config: config.handle_check_config,
    get_build_flow: build.handle_get_build_flow,
    get_architecture_diagram: build.handle_get_architecture_diagram,
    create_task_plan: tasks.handle_create_task_plan,
    update_task_step: tasks.handle_update_task_step,
    get_active_task: tasks.handle_get_active_task,
    close_task_plan: tasks.handle_close_task_plan,
    sync_knowledge_base: sync.handle_sync_knowledge_base,
    query_knowledge: knowledge.handle_query_knowledge,
    create_github_issue: github.handle_create_github_issue,
    create_github_pr: github.handle_create_github_pr,
    explain_error: errors.handle_explain_error,
    plan_browser_debug: browser.handle_plan_browser_debug,
    performance_check: performance.handle_performance_check,
}

// ── MCP JSON-RPC over stdio ───────────────────────────────────────────────────

const rl = readline.createInterface({ input: process.stdin })

function send(obj) {
    process.stdout.write(JSON.stringify(obj) + "\n")
}

function wrapWithIntent(result, detectedIntent) {
    if (detectedIntent) {
        result._intent = { primary: detectedIntent.primary, next_action: detectedIntent.next_action }
    }
    return result
}

rl.on("line", (line) => {
    let msg
    try {
        msg = JSON.parse(line)
    } catch {
        return
    }

    const { id, method, params } = msg

    if (method === "initialize") {
        send({
            jsonrpc: "2.0",
            id,
            result: {
                protocolVersion: "2024-11-05",
                capabilities: { tools: {} },
                serverInfo: {
                    name: "catalyst-mcp",
                    version: "2.0.0",
                    description: `Catalyst MCP v2 — ${projectInfo.pkg.name || projectInfo.dir} (catalyst-core@${projectInfo.catalystVersion})`,
                },
            },
        })
        return
    }

    if (method === "tools/list") {
        send({ jsonrpc: "2.0", id, result: { tools: TOOLS } })
        return
    }

    if (method === "tools/call") {
        const { name, arguments: args } = params

        // Internal intent classification — runs on every query, never exposed as a tool
        let detectedIntent = null
        if (args && args._query) {
            detectedIntent = classifyIntent(args._query)
            // skip the gate for plan_browser_debug / performance_check —
            // the model already chose them, so the query is in scope by definition.
            if (detectedIntent.out_of_scope && !GATE_EXEMPT_TOOLS.has(name)) {
                send({
                    jsonrpc: "2.0",
                    id,
                    result: {
                        content: [
                            {
                                type: "text",
                                text: JSON.stringify({
                                    error: "out_of_scope",
                                    message:
                                        "This query is outside Catalyst MCP scope. MCP handles: conversion tracking, debugging, browser debugging of the running app, performance benchmarking and report analysis (Lighthouse / PageSpeed Insights / WebPageTest), config validation, build flow, architecture, task planning, doc sync, and GitHub issue creation.",
                                }),
                            },
                        ],
                    },
                })
                return
            }
        }

        const handler = TOOL_HANDLERS[name]
        if (!handler) {
            send({ jsonrpc: "2.0", id, error: { code: -32601, message: `Unknown tool: ${name}` } })
            return
        }

        try {
            const maybePromise = handler(args || {})
            if (maybePromise && typeof maybePromise.then === "function") {
                maybePromise
                    .then((result) =>
                        send({
                            jsonrpc: "2.0",
                            id,
                            result: {
                                content: [
                                    {
                                        type: "text",
                                        text: JSON.stringify(wrapWithIntent(result, detectedIntent), null, 2),
                                    },
                                ],
                            },
                        })
                    )
                    .catch((e) => send({ jsonrpc: "2.0", id, error: { code: -32000, message: e.message } }))
            } else {
                send({
                    jsonrpc: "2.0",
                    id,
                    result: {
                        content: [
                            {
                                type: "text",
                                text: JSON.stringify(wrapWithIntent(maybePromise, detectedIntent), null, 2),
                            },
                        ],
                    },
                })
            }
        } catch (e) {
            send({ jsonrpc: "2.0", id, error: { code: -32000, message: e.message } })
        }
        return
    }

    // notifications (initialized, etc.) — no response needed
    if (!id) return

    send({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } })
})

process.on("SIGINT", () => {
    db.close()
    process.exit(0)
})
