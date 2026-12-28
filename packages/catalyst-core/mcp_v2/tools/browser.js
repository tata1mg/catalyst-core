"use strict"

/**
 * plan_browser_debug.
 *
 * Catalyst MCP gives direction; the agent acts. This handler never touches the
 * browser. It picks a playbook from browser-playbooks.json, fills in project facts
 * (URL, route, component file, route key hint, dev-server state) and static findings
 * from source, and returns directions + code steps + verify checks.
 */

const fs = require("fs")
const path = require("path")
const { findCatalystRoot } = require("../lib/helpers")
const {
    buildProjectContext,
    resolveTarget,
    staticFindings,
    probeDevServer,
    fillTemplate,
    webmcpStatus,
} = require("../lib/browser-context")

const PLAYBOOKS_PATH = path.join(__dirname, "..", "browser-playbooks.json")

let _projectInfo = null
let _data = null

// load the playbooks once at startup (mcp.js → browser.init).
function init(projectInfo, data) {
    _projectInfo = projectInfo || null
    _data = data || JSON.parse(fs.readFileSync(PLAYBOOKS_PATH, "utf8"))
}

// A keyword matches at the start of a word, so "form" is not found in "information".
function hasPhrase(text, keyword) {
    const k = keyword.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp - k is escaped on the line above, so the keyword matches literally.
    return new RegExp(`(^|[^a-z0-9])${k}(s|es|ed|ing)?(?![a-z0-9])`).test(text)
}

/**
 * playbook choice, in order:
 * `playbook` argument → error_text_rules → keyword score of `query` → TRIAGE.
 */
function choosePlaybook({ playbook, error_text, query }, data) {
    const byId = Object.fromEntries(data.playbooks.map((p) => [p.id, p]))
    const hints = []

    if (playbook && Object.prototype.hasOwnProperty.call(byId, playbook)) return { pb: byId[playbook], confidence: "given", hints }

    if (error_text) {
        for (const rule of data.error_text_rules) {
            // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp - rule.pattern comes from browser-playbooks.json, which ships with this package.
            const m = String(error_text).match(new RegExp(rule.pattern))
            if (m && byId[rule.playbook]) {
                hints.push({
                    hint: rule.hint.replace(/\$(\d)/g, (all, i) => (m[i] != null ? m[i] : all)),
                    then_call: rule.then_call,
                    match: m[0],
                })
                return { pb: byId[rule.playbook], confidence: "error_text", hints }
            }
        }
    }

    // URLs and route paths name a page, not a symptom ("/errors" is not an error), so drop them.
    const text = `${query || ""} ${error_text || ""}`
        .replace(/https?:\/\/\S+/gi, " ")
        .replace(/(^|\s)\/[^\s,;)]*/g, " ")
        .toLowerCase()
    let best = null
    let bestScore = 0
    for (const p of data.playbooks) {
        if (p.id === "TRIAGE") continue
        // Specific symptom phrases (`match_strong`) count 3; generic words count 1.
        const strong = new Set((p.match_strong || []).map((k) => k.toLowerCase()))
        const score = (p.match || [])
            .filter((k) => hasPhrase(text, k))
            .reduce((s, k) => s + (strong.has(k.toLowerCase()) ? 3 : 1), 0)
        if (score > bestScore) {
            best = p
            bestScore = score
        }
    }
    if (best) return { pb: best, confidence: "keyword", hints }
    return { pb: byId.TRIAGE, confidence: "fallback", hints }
}

// expand {{note:<key>}} to the shared Catalyst notes.
function expandNotes(notes, shared) {
    return (notes || []).map((n) => n.replace(/\{\{note:(\w+)\}\}/g, (all, k) => shared[k] || all))
}

async function handle_plan_browser_debug(args = {}) {
    if (!_data) init(_projectInfo)
    const { query, url, route, element_hint, project_path } = args
    if (!query) return { error: "query is required: the developer's words describing the problem." }

    // 1. Project context
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - project_path is a documented MCP argument that points this tool at a project the local developer's agent can already read.
    const info = project_path ? { dir: path.resolve(project_path) } : _projectInfo || findCatalystRoot()
    if (!info || !info.dir) return { error: "Not a Catalyst project." }
    const ctx = buildProjectContext(info.dir, info)

    // 2. Target (url preferred over route; route_key is a hint only)
    const target = resolveTarget({ url, route }, ctx)
    if (target.error) return { error: target.error }

    // 3. Playbook choice
    const { pb, confidence, hints } = choosePlaybook(args, _data)
    const alternatives = [...(pb.alternatives || [])]
    if (target.route_match === "none" && !alternatives.includes("BLANK_PAGE")) alternatives.push("BLANK_PAGE")

    // 4. Static findings (no browser)
    const findings = staticFindings(ctx, target, element_hint)

    // 5. Dev server probe (local only)
    const preconditions = []
    let devServer = { probed: false }
    if (!target.read_only) {
        devServer = await probeDevServer(ctx, target.url)
        if (!devServer.probed) preconditions.push(devServer.note)
        else if (!devServer.up) preconditions.push("The dev server is not reachable. Ask the developer to run `npm run start`.")
        if (devServer.mode === "production") preconditions.push("Production build: React component names in the fiber tree will be minified.")
    }

    // 6. Fill in placeholders
    const vars = {
        url: target.url,
        base_url: ctx.baseUrl,
        route: target.route || target.pathname,
        route_key: target.route_key_hint,
        api_host: ctx.apiHost || "(API_URL not set)",
        element_hint: element_hint || "the affected element",
    }
    const filled = fillTemplate(
        {
            directions: pb.directions,
            code_steps: pb.code_steps,
            decide: pb.decide,
            verify: pb.verify && pb.verify.length ? pb.verify : _data.verify_default,
        },
        vars
    )

    // 7. Return. The observer direction only makes sense when WebMCP is wired in.
    const webmcp = webmcpStatus(ctx)
    return {
        playbook: pb.id,
        title: pb.title,
        goal: pb.goal,
        confidence,
        alternatives,
        hints,
        target: { ...target, generation: ctx.generation, dev_server: devServer },
        requires: _data.requires,
        preconditions,
        page_handling: _data.page_handling,
        observer: webmcp && webmcp.status === "not_mounted" ? _data.observer_without_webmcp : _data.observer,
        webmcp,
        inspect_rules: _data.inspect_rules,
        static_findings: findings,
        directions: filled.directions,
        code_steps: filled.code_steps,
        decide: filled.decide,
        catalyst_notes: expandNotes(pb.catalyst_notes, _data.shared_catalyst_notes || {}),
        verify: filled.verify,
        then_call: pb.then_call || null,
    }
}

module.exports = { init, handle_plan_browser_debug, choosePlaybook }
