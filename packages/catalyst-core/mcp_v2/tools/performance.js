"use strict"

/**
 * performance_check — one tool, two stages chosen by its inputs.
 *
 *   no report, no report_path ─▶ PLAN    how to measure (benchmark-protocol.json)
 *   report                    ─▶ ANALYZE ranked findings (runtime-recipes.json)
 *   report_path               ─▶ ANALYZE same, from a Lighthouse / PSI / WPT file
 *
 * Mixed inputs are rejected; every response has `stage`.
 */

const fs = require("fs")
const os = require("node:os")
const path = require("path")
const { findCatalystRoot, makeProjectHelpers } = require("../lib/helpers")
const { buildProjectContext, matchRoute, probeDevServer, routeUsesSplit, webmcpStatus } = require("../lib/browser-context")
const { toNormalized, readReportFile } = require("../lib/report-adapters/detect")
const { runRecipes, missingMetrics, delta, rate, CORE_METRICS } = require("../lib/recipe-engine")

const PROTOCOL_PATH = path.join(__dirname, "..", "benchmark-protocol.json")
const RECIPES_PATH = path.join(__dirname, "..", "runtime-recipes.json")
// browser setup and troubleshooting are shared with plan_browser_debug.
const PLAYBOOKS_PATH = path.join(__dirname, "..", "browser-playbooks.json")

const PLAN_KEYS = ["routes", "profiles", "runs", "route_params", "label"]

// Keep confirmed sites across package installs, indexed by canonical project root.
const sitesPath = () => process.env.CATALYST_MCP_SITES_FILE || path.join(os.homedir(), ".catalyst-mcp", "confirmed-sites.json")

let _projectInfo = null
let _protocol = null
let _recipes = null
let _requires = null

// load the protocol and recipes once at startup (mcp.js).
function init(projectInfo, { protocol, recipes } = {}) {
    _projectInfo = projectInfo || null
    _protocol = protocol || JSON.parse(fs.readFileSync(PROTOCOL_PATH, "utf8"))
    _recipes = recipes || JSON.parse(fs.readFileSync(RECIPES_PATH, "utf8")).recipes
    // same setup + troubleshooting as plan_browser_debug, with a
    // performance-specific fallback (a Lighthouse file) when there are no browser tools.
    const shared = JSON.parse(fs.readFileSync(PLAYBOOKS_PATH, "utf8")).requires || {}
    _requires = { ...shared, if_missing: _protocol.if_no_browser || shared.if_missing }
}

function projectContext(project_path) {
    const info = _projectInfo || findCatalystRoot()
    if (project_path == null) return info?.dir ? buildProjectContext(info.dir, info) : null

    const error = { error: "project_path must be the initialized Catalyst project, a directory inside it, or another Catalyst project." }
    let root
    try {
        root = fs.realpathSync(project_path)
        if (root === path.parse(root).root || !fs.statSync(root).isDirectory()) return error
        if (info?.dir) {
            const relative = path.relative(fs.realpathSync(info.dir), root)
            if (!relative) return buildProjectContext(root, info)
            if (relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative)) {
                return buildProjectContext(root)
            }
        }
    } catch {
        return error
    }
    const helpers = makeProjectHelpers(root)
    const pkg = helpers.readJson("package.json")
    const deps = { ...pkg?.dependencies, ...pkg?.devDependencies }
    const cfg = helpers.readJson("config/config.json")
    if (!(deps["catalyst-core"] || deps["catalyst-core-internal"]) || !cfg || typeof cfg !== "object" || Array.isArray(cfg)) return error
    return buildProjectContext(root)
}

/** reject calls that mix plan inputs with report inputs. */
function validateStage(args) {
    const hasReport = args.report != null
    const hasPath = args.report_path != null
    const planGiven = PLAN_KEYS.filter((k) => args[k] != null)
    if (args.compare_with != null && !hasReport && !hasPath) return { error: "compare_with needs report or report_path" }
    if (hasReport && hasPath) return { error: "Pass either `report` or `report_path`, not both." }
    if ((hasReport || hasPath) && planGiven.length) {
        return {
            error: `Mixed inputs: ${planGiven.join(", ")} belong to the plan stage, ${hasPath ? "report_path" : "report"} to the analyze stage. Drop one set.`,
        }
    }
    return { stage: hasReport || hasPath ? "analyze" : "plan" }
}

async function handle_performance_check(args = {}) {
    if (!_protocol) init(_projectInfo)
    const v = validateStage(args)
    if (v.error) return { stage: null, error: v.error }
    const ctx = projectContext(args.project_path)
    if (!ctx) return { stage: v.stage, error: "Not a Catalyst project." }
    if (ctx.error) return { stage: v.stage, error: ctx.error }
    return v.stage === "plan" ? planStage(args, ctx) : analyzeStage(args, ctx)
}

// ── Plan stage ────────────────────────────────────────────────────────────────

function fillParams(routePath, params) {
    return routePath.replace(/:(\w+)/g, (all, k) => (params && params[k] != null ? encodeURIComponent(params[k]) : all))
}

async function planStage(args, ctx) {
    const profiles = (args.profiles && args.profiles.length ? args.profiles : ["mobile"]).filter((p) => _protocol.profiles[p])
    const runs = Math.min(10, Math.max(1, Number(args.runs) || 3))

    // Expand routes: "all" = every static route; dynamic routes need sample values.
    let requested = args.routes
    if (requested === "all" || requested == null) {
        // dynamic (:id) and catch-all (*) routes are not measurable URLs.
        requested = ctx.routes.map((r) => r.path).filter((p) => !p.includes(":") && !p.includes("*"))
        if (!requested.length) requested = ["/"]
    } else if (typeof requested === "string") {
        requested = [requested]
    }

    const needsSampleValues = []
    const targets = []
    for (const r of requested) {
        const filled = fillParams(r, (args.route_params || {})[r])
        if (filled.includes(":") || filled.includes("*")) needsSampleValues.push(r)
        else targets.push({ route: r, path: filled })
    }

    const webmcp = webmcpStatus(ctx)

    // Build check against the running app.
    const probe = await probeDevServer(ctx)
    const checks = { server: probe.probed ? (probe.up ? "up" : "down") : "skipped", build: "unknown", warnings: [] }
    if (!probe.probed) checks.warnings.push(probe.note)
    else if (!probe.up) checks.warnings.push("The app is not reachable. Start it (`npm run build && npm run serve` for real numbers).")
    else if (ctx.generation === "legacy") checks.warnings.push(_protocol.build_check.legacy_note)
    else if (probe.mode === "dev") {
        checks.build = "dev"
        checks.warnings.push(_protocol.build_check.dev_warning)
        checks.warnings.push(
            "Dev servers ship hundreds of unbundled modules: apply CPU throttling only. Slow 4G network throttling can make the page load time out."
        )
    } else checks.build = "prod"

    const plan = []
    for (const t of targets) {
        for (const p of profiles) {
            plan.push({
                route: t.route,
                url: ctx.baseUrl + t.path,
                profile: p,
                conditions:
                    checks.build === "dev"
                        ? { ..._protocol.profiles[p], network: "no throttling (dev build: CPU throttling only)" }
                        : _protocol.profiles[p],
                runs,
                directions: _protocol.directions,
            })
        }
    }

    return {
        stage: "plan",
        label: args.label || null,
        checks,
        requires: _requires,
        protocol: { collect_rules: _protocol.collect_rules, chrome_devtools_notes: _protocol.chrome_devtools_notes, ...(webmcp && webmcp.status === "not_mounted" ? {} : { observer_note: _protocol.observer_note }), budgets_note: _protocol.budgets_note },
        metrics: _protocol.metrics,
        webmcp,
        plan,
        needs_sample_values: needsSampleValues,
        report_shape: { ..._protocol.report_shape, build: checks.build },
        next: "Fill one normalized report per plan block (median of the runs) and call performance_check({ report: [...] }).",
    }
}

// ── Analyze stage ─────────────────────────────────────────────────────────────

function thresholds() {
    return _protocol.metrics
}

function loadReports(input, ctx, opts) {
    if (typeof input === "string") return readReportFile(input, ctx.root, opts)
    const list = Array.isArray(input) ? input : [input]
    const reports = []
    for (const item of list) {
        const res = toNormalized(item, opts)
        if (res.error) return res
        reports.push(...res.reports)
    }
    return { format: "inline", reports }
}

function hostOf(u) {
    if (!u) return null
    try {
        return new URL(u).hostname.toLowerCase()
    } catch {
        return null
    }
}

function readConfirmedSites(file) {
    try {
        const all = JSON.parse(fs.readFileSync(file, "utf8"))
        return all && typeof all === "object" && !Array.isArray(all) ? all : {}
    } catch {
        return {}
    }
}

function saveConfirmedSites(file, all) {
    const dir = path.dirname(file)
    let stage
    try {
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
        // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - dir is the folder of the confirmed-sites cache file; the prefix is a fixed literal.
        stage = fs.mkdtempSync(path.join(dir, ".confirmed-sites-"))
        // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - stage was just created by mkdtempSync; the file name is a fixed literal.
        const stagedFile = path.join(stage, "sites.json")
        fs.writeFileSync(stagedFile, JSON.stringify(all, null, 2), { mode: 0o600 })
        fs.renameSync(stagedFile, file)
        return true
    } catch {
        return false
    } finally {
        if (stage) {
            try {
                fs.rmSync(stage, { recursive: true, force: true })
            } catch {
                // A cache cleanup error does not change whether the write succeeded.
            }
        }
    }
}

/** a plain hostname only (no scheme, path or port). */
function normHost(h) {
    const x = String(h || "").trim().toLowerCase()
    return /^[a-z0-9.-]+$/.test(x) ? x : null
}

function pathnameOf(u) {
    if (!u) return null
    try {
        return new URL(u).pathname
    } catch {
        return u.startsWith("/") ? u.split("?")[0] : null
    }
}

/** does this URL point at the local project (relative paths count)? */
function isLocalUrl(u, ctx) {
    if (!u) return true
    try {
        return ctx.localHosts.has(new URL(u).hostname)
    } catch {
        return u.startsWith("/")
    }
}

/** project facts that recipes can use (`fact` conditions). */
function factsFor(report, ctx, labByPage, splitByComponent, explicitRoute) {
    const pathname = explicitRoute || pathnameOf(report.url)
    // A report for another site is not attributed to this project's routes, unless the
    // caller names the project route it belongs to (`route`), e.g. a deployed-site report.
    // A report marked foreign (the developer said it is not this project's site) never is.
    const match = !report._foreign && pathname && (explicitRoute || isLocalUrl(report.url, ctx)) ? matchRoute(pathname, ctx.routes) : null
    const route = match ? match.route : null
    const useIndex = route?.indexComponentName && route.path === pathname
    const componentName = route ? (useIndex ? route.indexComponentName : route.componentName) : null
    if (componentName && !splitByComponent.has(componentName)) {
        splitByComponent.set(componentName, routeUsesSplit(ctx, route.path, componentName))
    }
    const [firstLab, secondLab] = labByPage.get(pageKey(report.url)) || []
    const lab = firstLab === report ? secondLab : firstLab
    return {
        route: route ? route.path : null,
        // at a layout's own path the page is its index child (same rule as plan_browser_debug).
        component_file: route ? (useIndex ? route.indexComponentFile : route.componentFile) : null,
        route_uses_split: splitByComponent.get(componentName) ?? null,
        lab_lcp_good: lab ? rate("lcp", lab.metrics.lcp, thresholds()) === "good" : null,
    }
}

/**
 * the earlier report to compare `after` with: same kind, same profile and the same
 * page. When either side has no URL, a single candidate of the same kind and profile
 * is accepted; anything ambiguous returns null rather than pairing unrelated pages.
 */
/** host + path, so https://www.1mg.com/ and https://catalyst.1mg.com/ are different pages. */
function pageKey(u) {
    if (!u) return null
    try {
        const x = new URL(u)
        return x.host + x.pathname.replace(/\/$/, "")
    } catch {
        return u.startsWith("/") ? u.split("?")[0].replace(/\/$/, "") : null
    }
}

function pickBefore(candidates, after, onAmbiguous) {
    const sameKind = candidates.filter((x) => x.kind === after.kind && x.profile === after.profile)
    const wanted = pageKey(after.url)
    if (wanted != null) {
        const same = sameKind.filter((x) => pageKey(x.url) === wanted)
        if (same.length === 1) return same[0]
        if (same.length > 1) {
            onAmbiguous?.(same.length)
            return null
        }
        const noUrl = sameKind.filter((x) => pageKey(x.url) == null)
        return noUrl.length === 1 ? noUrl[0] : null
    }
    return sameKind.length === 1 ? sameKind[0] : null
}

function analyzeStage(args, ctx) {
    let explicitRoute = null
    if (args.route != null && args.route !== "") {
        if (typeof args.route !== "string" || /:\/\/|\s/.test(args.route)) {
            return { stage: "analyze", error: "route must be a path without a scheme or whitespace." }
        }
        explicitRoute = args.route.startsWith("/") ? args.route : "/" + args.route
    }
    const opts = { build: args.build }
    const loaded = loadReports(args.report_path != null ? args.report_path : args.report, ctx, opts)
    if (loaded.error) return { stage: "analyze", error: loaded.error }

    // `build` describes how the LAB run was served. Field data is always real users
    // on the deployed site, so an override never changes it.
    const reports = loaded.reports.map((r) => ({
        ...r,
        build: r.kind === "field" ? r.build || "prod" : args.build || r.build || "unknown",
        url: r.url || args.url || (explicitRoute ? ctx.baseUrl + explicitRoute : null),
        metrics: { ...(r.metrics || {}) },
    }))

    // Which site is each report for? Config hosts may be staging or test URLs, so they are
    // only hints: a host nobody has vouched for is asked about, never assumed.
    const file = sitesPath()
    const allConfirmed = readConfirmedSites(file)
    const confirmed = Array.isArray(allConfirmed[ctx.root]) ? allConfirmed[ctx.root] : []
    const confirmNow = [].concat(args.confirm_site == null ? [] : args.confirm_site).map(normHost).filter(Boolean)
    const notes = []
    const confirmation = {}
    if (args.confirm_site != null) {
        if (confirmNow.length) {
            allConfirmed[ctx.root] = [...new Set([...confirmed, ...confirmNow])].sort()
            confirmation.remembered = saveConfirmedSites(file, allConfirmed)
            if (!confirmation.remembered) notes.push("Could not save the confirmed site. The confirmation applies to this request only.")
        } else {
            confirmation.remembered = false
            notes.push("No valid confirm_site hostname was supplied.")
        }
    }
    const projectHosts = new Set([...ctx.localHosts, ...confirmed, ...confirmNow])
    const configHosts = [...(ctx.configHosts || [])].filter((h) => !projectHosts.has(h)).sort()
    const known = new Set([...projectHosts, ...configHosts])
    const unknownHosts = [...new Set(reports.map((r) => hostOf(r.url)).filter((h) => h && !known.has(h)))]
    if (unknownHosts.length && args.foreign_report !== true) {
        return {
            stage: "analyze",
            status: "needs_confirmation",
            report_hosts: unknownHosts,
            // this project's own hosts; config.json hosts (APIs, CDNs, staging) are accepted too but listed apart
            known_hosts: [...projectHosts].sort(),
            config_hosts: configHosts,
            ...confirmation,
            ...(notes.length ? { notes } : {}),
            question: `This report is for ${unknownHosts.join(", ")}. This project runs on ${[...projectHosts].sort().join(", ")}; other URLs in config.json (APIs, CDNs, staging) are accepted too. Is ${unknownHosts.join(", ")} this app's deployed site?`,
            how_to_continue: [
                "If it is this app (a deployed or staging site): ask the developer if you cannot tell from context, then call performance_check again with the same input and confirm_site set to the host. Check remembered to see whether the confirmation was saved.",
                "If it is another site: call again with foreign_report: true. The numbers are still rated, but no findings point at this project's files.",
            ],
        }
    }
    if (args.foreign_report === true) {
        for (const r of reports) if (hostOf(r.url) && !known.has(hostOf(r.url))) r._foreign = true
    }

    const labByPage = new Map()
    for (const report of reports) {
        if (report.kind !== "lab" || typeof report.metrics.lcp !== "number") continue
        const page = pageKey(report.url)
        if (page == null) continue
        const labs = labByPage.get(page) || []
        // Keep the first eligible lab and the next one for when the first
        // lab is itself the report being analyzed.
        if (labs.length < 2) labs.push(report)
        labByPage.set(page, labs)
    }
    const splitByComponent = new Map()
    const results = reports.map((report) => {
        const facts = factsFor(report, ctx, labByPage, splitByComponent, explicitRoute)
        const findings = runRecipes(report, _recipes, thresholds(), facts, ctx.generation)
        const ratings = {}
        for (const k of [...CORE_METRICS, "inp"]) {
            const r = rate(k, report.metrics[k], thresholds())
            if (r) ratings[k] = { value: report.metrics[k], rating: r }
        }
        if (report._foreign) notes.push(`${report.url}: not this project's site, so findings do not point at its files.`)
        if (report.kind === "field") notes.push(`${report.url || "report"}: field data (real users, 75th percentile).`)
        for (const n of report.notes || []) notes.push(n)
        // The report's own largest assets answer "which scripts?" so the agent isn't asked again.
        const assets = Array.isArray(report.largest_assets) ? report.largest_assets : []
        if (assets.length) {
            for (const f of findings) {
                if (["js_kb", "transfer_kb", "requests"].includes(f.metric)) {
                    // a JS finding lists scripts only (not images or <link> preloads)
                    const scripts = assets.filter((a) => a.type === "script")
                    const pick = f.metric === "js_kb" && scripts.length ? scripts : assets
                    f.evidence = { largest_assets: pick.slice(0, 5) }
                    f.evidence_needed = null
                }
            }
        }
        // A rated-poor metric with no finding must say why, not just look fine.
        const covered = new Set(findings.map((f) => f.metric).filter(Boolean))
        const unexplained = Object.entries(ratings)
            .filter(([k, v]) => v.rating !== "good" && !covered.has(k))
            .map(([k, v]) => ({
                metric: k,
                rating: v.rating,
                reason:
                    report.build === "dev"
                        ? "Timing and size findings are skipped on a dev build. Re-measure on a production build (npm run build && npm run serve)."
                        : "No recipe covers this value yet.",
            }))
        // findings: [] must not read as "clean" when nothing was measured.
        const measured = Object.keys(ratings).length > 0
        if (!measured) notes.push(`${report.url || "report"}: no core metric has a value, so there is nothing to rate. This is an incomplete measurement, not a clean result.`)
        return {
            source: report.source,
            kind: report.kind,
            build: report.build,
            url: report.url,
            profile: report.profile,
            status: measured ? "measured" : "no_metrics",
            ratings,
            facts,
            findings,
            unexplained,
            missing_metrics: missingMetrics(report),
        }
    })

    // next_evidence: unique evidence requests across all findings.
    const seen = new Set()
    const nextEvidence = []
    for (const res of results) {
        for (const f of res.findings) {
            if (!f.evidence_needed) continue
            const key = JSON.stringify(f.evidence_needed)
            if (seen.has(key)) continue
            seen.add(key)
            nextEvidence.push({ for: f.recipe, ...f.evidence_needed })
        }
    }

    // compare_with: a path or an inline normalized report.
    let deltaOut = null
    if (args.compare_with != null) {
        const before = loadReports(args.compare_with, ctx, opts)
        if (before.error) notes.push(`compare_with ignored: ${before.error}`)
        else {
            deltaOut = []
            for (const after of reports) {
                let exactMatches = 0
                const b = pickBefore(before.reports, after, (count) => { exactMatches = count })
                if (!b) {
                    if (exactMatches > 1) {
                        notes.push(`compare_with: ${exactMatches} earlier ${after.kind} reports match ${after.url}; pass exactly one`)
                        continue
                    }
                    const otherHost = before.reports.map((x) => hostOf(x.url)).find((h) => h && h !== hostOf(after.url))
                    if (hostOf(after.url) && otherHost) {
                        notes.push(`compare_with: the earlier report is for ${otherHost} but this one is for ${hostOf(after.url)}; they are different sites, so no delta.`)
                        continue
                    }
                    notes.push(
                        `compare_with: no earlier ${after.kind} report for ${after.url || "this page"}${after.profile ? ` (${after.profile})` : ""}; no delta.`
                    )
                    continue
                }
                // Different tools measure differently (throttling, device, cache), so a delta
                // across them is descriptive, not proof of a change.
                const caveats = []
                if (b.source !== after.source) caveats.push(`different tools (${b.source} vs ${after.source})`)
                if ((b.build || "unknown") !== (after.build || "unknown")) caveats.push(`different builds (${b.build} vs ${after.build})`)
                if (!after.profile) caveats.push("profile unknown")
                deltaOut.push({
                    url: after.url,
                    profile: after.profile,
                    kind: after.kind,
                    comparable: caveats.length === 0,
                    caveat: caveats.length ? `Not a like-for-like comparison: ${caveats.join("; ")}. Treat the change as descriptive, not as proof of an improvement.` : null,
                    metrics: delta(b, after, thresholds()),
                })
            }
        }
    }

    return {
        stage: "analyze",
        ...confirmation,
        format: loaded.format,
        results,
        next_evidence: nextEvidence,
        remeasure: reports
            .filter((r) => r.kind !== "field")
            .map((r) => ({
                url: r.url,
                profile: r.profile,
                how: "Measure again with the same route, profile and runs (performance_check plan stage, or a new Lighthouse run), then call performance_check with compare_with set to this report.",
            })),
        delta: deltaOut,
        notes,
    }
}

module.exports = { init, handle_performance_check, pickBefore }
