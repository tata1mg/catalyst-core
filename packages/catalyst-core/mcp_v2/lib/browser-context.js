"use strict"

/**
 * Project facts for plan_browser_debug and performance_check.
 *
 * Everything here is what only Catalyst MCP knows and Chrome DevTools MCP doesn't:
 * the dev URL and port, which component file renders a route, the route key hint,
 * misuse of useCurrentRouteData, and whether the dev server is up (and in which mode).
 */

const path = require("path")
const { makeProjectHelpers, catalystGeneration } = require("./helpers")

// route names the developer may use instead of a path.
const ROUTE_ALIASES = { home: "/", homepage: "/", landing: "/", root: "/", index: "/" }

// the fields useCurrentRouteData() really returns
// (src/web-router/components/RouterDataProvider.tsx). Anything else destructured
// from it is always undefined.
const ROUTE_DATA_FIELDS = new Set(["data", "error", "isFetching", "isFetched", "refetch", "clear"])

const SOURCE_EXTENSIONS = ["", ".js", ".jsx", ".ts", ".tsx", "/index.js", "/index.jsx", "/index.ts", "/index.tsx"]
const ROUTE_ENTRYPOINTS = [".js", ".jsx", ".ts", ".tsx"].map((ext) => "src/js/routes/index" + ext)

function loopbackOrigin(host) {
    if (host === "localhost") return "http://localhost"
    if (host === "127.0.0.1") return "http://127.0.0.1"
    if (host === "[::1]") return "http://[::1]"
    return null
}

/**
 * build the project context once per call.
 * Reads config/config.json, package.json `_moduleAliases` and src/js/routes/index.js.
 */
function buildProjectContext(root, projectInfo) {
    const h = makeProjectHelpers(root)
    const cfg = h.readJson("config/config.json") || {}
    const pkg = h.readJson("package.json") || {}

    // Config values end up in a URL the probe fetches, so accept only a plain hostname and a numeric port.
    const configuredHost = String(cfg.NODE_SERVER_HOSTNAME || "localhost").toLowerCase()
    const host = configuredHost === "[::1]" || /^[a-z0-9.-]+$/.test(configuredHost) ? configuredHost : "localhost"
    const portNum = Number(cfg.NODE_SERVER_PORT)
    const port = Number.isInteger(portNum) && portNum > 0 && portNum < 65536 ? portNum : 3005
    const baseUrl = `http://${host}:${port}`
    const webview = cfg.WEBVIEW_CONFIG || {}

    const localHosts = new Set(["localhost", "127.0.0.1", "[::1]", host, webview.LOCAL_IP].filter(Boolean))

    let apiHost = null
    try {
        apiHost = cfg.API_URL ? new URL(cfg.API_URL).host : null
    } catch {
        apiHost = null
    }

    // Every URL host in config.json (API, staging, test...). Hints only: they may not be this project's site.
    const configHosts = new Set()
    ;(function collect(v, depth) {
        if (typeof v === "string") {
            if (/^https?:\/\//i.test(v)) {
                try {
                    configHosts.add(new URL(v).hostname.toLowerCase())
                } catch {}
            }
        } else if (v && typeof v === "object" && depth < 3) {
            for (const k of Object.keys(v)) collect(v[k], depth + 1)
        }
    })(cfg, 0)

    const aliases = pkg._moduleAliases || {}
    const routesFile = ROUTE_ENTRYPOINTS.find(h.fileExists) || null
    const routesText = routesFile ? h.readText(routesFile) || "" : ""
    const routes = parseRoutes(routesText, aliases, h)

    // Installed version from findCatalystRoot, else the declared catalyst-core dependency
    // (when only project_path was given), else the package's own version (catalyst-core repo).
    const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) }
    const version =
        (projectInfo && (projectInfo.installedVersion || projectInfo.catalystVersion)) ||
        deps["catalyst-core"] ||
        pkg.version ||
        null

    return {
        root,
        helpers: h,
        config: { host, port, apiUrl: cfg.API_URL || null },
        probeOrigin: loopbackOrigin(configuredHost),
        baseUrl,
        localHosts,
        configHosts,
        apiHost,
        aliases,
        routesFile,
        routesText,
        routes,
        generation: catalystGeneration(version),
    }
}

/**
 * best-effort parse of src/js/routes/index.js.
 * Handles the template's shapes:
 *   import Home from "@containers/Home/Home"
 *   const Home = split(() => import("@containers/Home/Home"))
 *   { path: "/", component: Home, children: [...] }
 * Returns [{ path, componentName, componentFile, hasChildren }].
 * Scaffold: regex-based, not a full parser — good enough for project facts.
 */
function parseRoutes(text, aliases, helpers) {
    if (!text) return []
    const unresolvedSpreads = []
    const imports = {}
    collectImports(text, imports, "src/js/routes")
    text = inlineSpreads(text, "src/js/routes", aliases, helpers, imports, unresolvedSpreads, 0)

    const routes = []
    const objects = []
    const stack = []
    // Track the array that owns each route object. Ignore brackets in strings
    // and comments so closing a child array restores the surrounding parent.
    const tokens = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\x60(?:\\.|[^\x60\\])*\x60|\b(?:path|component|index|children)\s*:|[{}\[\]]/g
    for (const token of text.matchAll(tokens)) {
        const value = token[0]
        const top = stack.at(-1)
        if (value === "{") {
            const entry = { parent: top?.owner }
            stack.push({ close: "}", entry })
            objects.push(entry)
        } else if (value === "[") {
            stack.push({ close: "]", owner: top?.entry?.childrenStart === token.index ? top.entry : null })
        } else if (value === top?.close) {
            stack.pop()
        } else if (top?.entry && value.endsWith(":")) {
            const rest = text.slice(token.index + value.length)
            const entry = top.entry
            if (value.startsWith("path")) entry.rawPath = /^\s*["']([^"']+)["']/.exec(rest)?.[1]
            if (value.startsWith("component")) entry.componentName = /^\s*(\w+)/.exec(rest)?.[1] || null
            if (value.startsWith("index")) entry.index = /^\s*true\b/.test(rest)
            if (value.startsWith("children")) {
                entry.hasChildren = true
                const bracket = /^\s*\[/.exec(rest)
                if (bracket) entry.childrenStart = token.index + value.length + bracket[0].length - 1
            }
        }
    }
    for (const entry of objects) {
        if (entry.index && !entry.rawPath && entry.parent) entry.parent.indexComponentName = entry.componentName
    }
    const componentFile = (name) => name && imports[name] ? resolveModuleFile(imports[name], aliases, helpers) : null
    for (const entry of objects) {
        const raw = entry.rawPath
        if (!raw) continue
        const parentPath = !raw.startsWith("/") ? entry.parent?.fullPath || null : null
        entry.fullPath = parentPath ? parentPath.replace(/\/$/, "") + "/" + raw : raw
        const componentName = entry.componentName || null
        const indexComponentName = entry.indexComponentName || null
        routes.push({
            path: entry.fullPath,
            componentName,
            componentFile: componentFile(componentName),
            indexComponentName,
            indexComponentFile: componentFile(indexComponentName),
            hasChildren: Boolean(entry.hasChildren),
            parentPath,
        })
    }
    routes.unresolvedSpreads = unresolvedSpreads
    return routes
}

/** record `import X from "spec"` and `const X = split(() => import("spec"))`; relative specs become project-relative. */
function collectImports(text, imports, baseDir) {
    const rel = (spec) => (spec.startsWith(".") ? "./" + path.posix.join(baseDir, spec) : spec)
    for (const m of text.matchAll(/import\s+(\w+)\s+from\s+["']([^"']+)["']/g)) imports[m[1]] = rel(m[2])
    for (const m of text.matchAll(/const\s+(\w+)\s*=\s*\w+\(\s*\(\)\s*=>\s*import\(\s*["']([^"']+)["']\s*\)/g)) {
        imports[m[1]] = rel(m[2])
    }
}

/** the text between the first `[` after `export default` / `const name =` and its matching `]`. */
function arrayLiteral(text, name) {
    // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp - name is a \w+ identifier captured by inlineSpreads(), so it holds no regex syntax.
    const start = new RegExp(`(?:export\\s+default|(?:const|let|var)\\s+${name}\\s*=)\\s*\\[`).exec(text)
    let from = start ? start.index + start[0].length - 1 : text.indexOf("[")
    if (from < 0) return null
    let depth = 0
    for (let i = from; i < text.length; i++) {
        if (text[i] === "[") depth++
        else if (text[i] === "]" && --depth === 0) return text.slice(from + 1, i)
    }
    return null
}

/**
 * Replace `...name` (an imported route array) with that file's array contents so the
 * regex parser sees one flat table. Follows spreads up to 3 files deep. Names whose
 * file can't be read (a generated file that doesn't exist yet) are listed in `unresolved`.
 */
function inlineSpreads(text, baseDir, aliases, helpers, imports, unresolved, depth) {
    return text.replace(/\.\.\.\s*(\w+)\s*(?=[,\]\n])/g, (all, name) => {
        const spec = imports[name]
        if (!spec || depth >= 3) {
            if (spec == null) return all
            unresolved.push(name)
            return ""
        }
        const file = resolveModuleFile(spec, aliases, helpers)
        const body = file ? helpers.readText(file) : null
        const inner = body ? arrayLiteral(body, name) : null
        if (inner == null) {
            unresolved.push(name)
            return ""
        }
        collectImports(body, imports, path.posix.dirname(file))
        return inlineSpreads(inner, path.posix.dirname(file), aliases, helpers, imports, unresolved, depth + 1)
    })
}

/** resolve an import specifier through `_moduleAliases` to a file. */
function resolveModuleFile(spec, aliases, helpers) {
    let rel = null
    for (const [alias, target] of Object.entries(aliases || {})) {
        if (spec === alias || spec.startsWith(alias + "/")) {
            rel = path.posix.join(String(target).replace(/^\.\//, ""), spec.slice(alias.length))
            break
        }
    }
    // "./src/js/…" = already project-relative (collectImports); "./x" is relative to the routes dir.
    if (!rel && spec.startsWith("./src/")) rel = spec.slice(2)
    else if (!rel && spec.startsWith(".")) rel = path.posix.join("src/js/routes", spec)
    if (!rel) return null
    for (const ext of SOURCE_EXTENSIONS) {
        if (helpers.fileExists(rel + ext)) return rel + ext
    }
    return rel
}

/** mirror sanitize-html's text escaping used by generateRouteKey. */
function escapeKey(s) {
    return String(s || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
}

/** exact → :param → prefix match. */
function matchRoute(pathname, routes) {
    const exact = routes.find((r) => r.path === pathname)
    if (exact) return { route: exact, how: "exact" }
    // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp - p is a route path from the project's own routes file, matched against a short URL path; the pattern has no nested quantifiers.
    const toRegex = (p) => new RegExp("^" + p.replace(/:[^/]+/g, "[^/]+").replace(/\/$/, "") + "/?$")
    const param = routes.find((r) => r.path.includes(":") && toRegex(r.path).test(pathname))
    if (param) return { route: param, how: "param" }
    const prefix = routes
        .filter((r) => r.path !== "/" && pathname.startsWith(r.path.replace(/\/$/, "") + "/"))
        .sort((a, b) => b.path.length - a.path.length)[0]
    if (prefix) return { route: prefix, how: "prefix" }
    return null
}

/**
 * resolve the debugging target from `url` (preferred) or `route`.
 * `route_key` is a HINT only: routes with children use an `index` prefix, so the
 * agent must read the real keys in the page (or get_runtime_snapshot).
 */
function resolveTarget({ url, route } = {}, ctx) {
    const notes = []
    let pathname = null
    let search = ""
    let fullUrl = null
    let readOnly = false

    if (url) {
        let u
        try {
            u = new URL(url)
        } catch {
            return { error: `Not a valid URL: ${url}` }
        }
        if (!/^https?:$/.test(u.protocol)) return { error: "Only http(s) URLs are supported." }
        pathname = u.pathname
        search = u.search
        fullUrl = u.toString()
        if (!ctx.localHosts.has(u.hostname)) {
            readOnly = true
            notes.push(`${u.hostname} is not a local host: read only, the dev server is not probed.`)
        } else if (String(u.port || "80") !== String(ctx.config.port)) {
            notes.push(`Port ${u.port || 80} differs from config (${ctx.config.port}).`)
        }
    } else if (route) {
        const r = String(route).trim()
        const alias = Object.prototype.hasOwnProperty.call(ROUTE_ALIASES, r.toLowerCase()) ? ROUTE_ALIASES[r.toLowerCase()] : null
        pathname = alias || (r.startsWith("/") ? r : `/${r}`)
        fullUrl = ctx.baseUrl + pathname
    } else {
        pathname = "/"
        fullUrl = ctx.baseUrl + "/"
        notes.push("No url or route given; defaulting to '/'.")
    }

    const match = matchRoute(pathname, ctx.routes)
    // At a layout route's own path the page is its `index: true` child, not the layout.
    const route0 = match ? match.route : null
    const useIndex = Boolean(route0 && route0.indexComponentFile && route0.path === pathname)
    const result = {
        url: fullUrl,
        pathname,
        search,
        route: match ? match.route.path : null,
        route_match: match ? match.how : "none",
        component_file: match ? (useIndex ? route0.indexComponentFile : route0.componentFile) : null,
        layout_file: useIndex ? route0.componentFile : null,
        // generateRouteKey runs pathname and query through sanitize-html, so `&` is `&amp;` in keys.
        route_key_hint: `${match && match.route.hasChildren ? "index" : ""}${escapeKey(pathname)}${escapeKey(search)}`,
        read_only: readOnly,
        notes,
    }
    // A nested route's parent has its own route-data entry (key with the `index` prefix).
    if (match && match.route.parentPath) {
        result.parent_route = match.route.parentPath
        result.parent_route_key_hint = `index${escapeKey(match.route.parentPath)}${escapeKey(search)}`
        notes.push(`Nested route: the parent ${match.route.parentPath} has its own route-data entry.`)
    }
    if (!match) {
        notes.push(ctx.routesFile ? `Path not found in ${ctx.routesFile}.` : "No src/js/routes/index route table found (.js, .jsx, .ts, .tsx).")
        const spreads = (ctx.routes && ctx.routes.unresolvedSpreads) || []
        if (spreads.length) {
            notes.push(
                `The route table spreads ${spreads.join(", ")} from files that could not be read (generated files may need a build first), so the path may live there.`
            )
        }
        result.route_candidates = ctx.routes.map((r) => r.path).slice(0, 20)
    }
    return result
}

/**
 * static findings — no browser needed.
 *   route_component  the component file for the route
 *   route_data_usage keys destructured from useCurrentRouteData() that it never returns,
 *                    plus whether serverFetcher / clientFetcher exist
 *   candidate_files  files under src/ containing element_hint (max 10)
 */
// A route's component may be a file with or without extension, or a folder with an index file.
function readComponentText(h, file) {
    const tails = ["", ".js", ".jsx", ".tsx", ".ts", "/index.js", "/index.jsx", "/index.tsx", "/index.ts"]
    for (const tail of tails) {
        const text = h.readText(file + tail)
        if (text) return { file: file + tail, text }
    }
    return null
}

function staticFindings(ctx, target, elementHint) {
    const h = ctx.helpers
    const findings = { route_component: target.component_file || null }

    const read = target.component_file ? readComponentText(h, target.component_file) : null
    const text = read ? read.text : null
    if (read) findings.route_component = read.file
    if (text) {
        const wrong = []
        for (const m of text.matchAll(/const\s*\{([^}]*)\}\s*=\s*useCurrentRouteData\(\)/g)) {
            for (const raw of m[1].split(",")) {
                const key = raw.split(":")[0].split("=")[0].trim()
                // `...rest` collects the remaining fields; it is valid, not a key.
                if (key && !key.startsWith("...") && !ROUTE_DATA_FIELDS.has(key)) wrong.push(key)
            }
        }
        findings.route_data_usage = {
            invalid_keys: wrong,
            note: wrong.length
                ? `useCurrentRouteData() returns { data, error, isFetching, isFetched, refetch, clear }; ${wrong.join(", ")} will always be undefined — the fetcher's result is under \`data\`.`
                : undefined,
            has_server_fetcher: /serverFetcher/.test(text),
            has_client_fetcher: /clientFetcher/.test(text),
        }
    }

    // Always present: playbook code_steps point at it. Empty without an element_hint.
    findings.candidate_files = []
    if (elementHint) {
        const escaped = String(elementHint).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp - elementHint is escaped on the line above, so it matches literally.
        findings.candidate_files = h.grepSrc(new RegExp(escaped, "i"), 10)
    } else {
        findings.candidate_files_note = "No element_hint given, so no files were searched. Pass element_hint (the widget or button name) to fill candidate_files."
    }
    return findings
}

/**
 * probe the local dev server (1.5 s timeout).
 * `/@react-refresh` in the HTML only exists in dev builds (FastRefresh.tsx).
 */
async function probeDevServer(ctx, targetUrl = ctx.baseUrl, timeoutMs = 1500) {
    const skipped = { probed: false, note: "Dev-server probe skipped: only HTTP loopback hosts are probed." }
    if (!ctx.probeOrigin) return skipped
    const target = new URL(targetUrl)
    const origin = loopbackOrigin(target.hostname)
    if (!origin || target.protocol !== "http:") return skipped
    // Build the fetch URL from a fixed origin and validated components.
    const port = Number(target.port || 80)
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        return { probed: false, note: "Dev-server probe skipped: the port is invalid." }
    }
    const url = new URL(origin)
    url.port = String(port)
    url.pathname = target.pathname
    url.search = target.search
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
        const res = await fetch(url, { signal: controller.signal, redirect: "manual" })
        const html = await res.text().catch(() => "")
        return {
            probed: true,
            up: true,
            status: res.status,
            mode: html.includes("/@react-refresh") ? "dev" : "production",
        }
    } catch {
        return { probed: true, up: false, mode: "unknown" }
    } finally {
        clearTimeout(timer)
    }
}

/** replace {{var}} placeholders anywhere in a JSON-like value. */
function fillTemplate(value, vars) {
    if (typeof value === "string") {
        return value.replace(/\{\{(\w+)\}\}/g, (all, k) => (vars[k] != null ? String(vars[k]) : all))
    }
    if (Array.isArray(value)) return value.map((v) => fillTemplate(v, vars))
    if (value && typeof value === "object") {
        const out = {}
        for (const [k, v] of Object.entries(value)) out[k] = fillTemplate(v, vars)
        return out
    }
    return value
}

/** does this route's component use split()? (for recipes) */
function routeUsesSplit(ctx, routePath, componentName = ctx.routes.find((r) => r.path === routePath)?.componentName) {
    if (!componentName) return null
    // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp - componentName is a \w+ identifier captured by parseRoutes(), so it holds no regex syntax.
    return new RegExp(`const\\s+${componentName}\\s*=\\s*split\\(`).test(ctx.routesText)
}

/**
 * Is WebMCP wired into this app? Purely informational: every direction the tools give
 * works without it (Chrome DevTools MCP collects the same evidence), so this only
 * tells the agent whether get_runtime_snapshot can be used, or offers to add it.
 */
function webmcpStatus(ctx) {
    const grep = ctx && ctx.helpers && ctx.helpers.grepSrc
    if (typeof grep !== "function") return null
    const provider = grep(/<WebMcpProvider[\s>]/, 3)
    if (provider.length) {
        return {
            status: "mounted",
            provider_files: provider,
            shim_installed: grep(/installShim\s*\(/, 1).length > 0,
            use: "In a dev build the page registers get_runtime_snapshot (route-data keys, fetch errors, data shapes, Web Vitals). Call it first if it is listed; if it is not, carry on with the DevTools directions, which collect the same evidence.",
        }
    }
    return {
        status: "not_mounted",
        use: "WebMCP is not set up in this app. Nothing here needs it: follow the DevTools directions.",
        offer: {
            what: "Mounting WebMcpProvider (dev builds) adds get_runtime_snapshot: route-data keys, fetch failures, data shapes (never values) and Web Vitals in one call, instead of several DevTools steps.",
            ask_first: "Only add it if the developer agrees. Do not edit code unprompted.",
            // The setup steps live in the knowledge base (one copy, no drift): the agent fetches them.
            how: { tool: "query_knowledge", query: "WebMCP setup WebMcpProvider installShim", section: "webmcp" },
            docs: "/content/webmcp",
        },
    }
}

module.exports = {
    webmcpStatus,
    ROUTE_ALIASES,
    ROUTE_DATA_FIELDS,
    buildProjectContext,
    parseRoutes,
    resolveModuleFile,
    matchRoute,
    resolveTarget,
    staticFindings,
    probeDevServer,
    fillTemplate,
    routeUsesSplit,
}
