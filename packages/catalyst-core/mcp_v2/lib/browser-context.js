"use strict"

/**
 * RFC(devtools-mcp): project facts for plan_browser_debug and performance_check.
 *
 * Everything here is what only Catalyst MCP knows and Chrome DevTools MCP doesn't:
 * the dev URL and port, which component file renders a route, the route key hint,
 * misuse of useCurrentRouteData, and whether the dev server is up (and in which mode).
 *
 * New file — no existing behaviour depends on it.
 */

const path = require("path")
const { makeProjectHelpers, catalystGeneration } = require("./helpers")

// RFC(devtools-mcp): route names the developer may use instead of a path.
const ROUTE_ALIASES = { home: "/", homepage: "/", landing: "/", root: "/", index: "/" }

// RFC(devtools-mcp): the fields useCurrentRouteData() really returns
// (src/web-router/components/RouterDataProvider.tsx). Anything else destructured
// from it is always undefined.
const ROUTE_DATA_FIELDS = new Set(["data", "error", "isFetching", "isFetched", "refetch", "clear"])

const SOURCE_EXTENSIONS = ["", ".js", ".jsx", ".ts", ".tsx", "/index.js", "/index.jsx", "/index.ts", "/index.tsx"]

/**
 * RFC(devtools-mcp): build the project context once per call.
 * Reads config/config.json, package.json `_moduleAliases` and src/js/routes/index.js.
 */
function buildProjectContext(root, projectInfo) {
    const h = makeProjectHelpers(root)
    const cfg = h.readJson("config/config.json") || {}
    const pkg = h.readJson("package.json") || {}

    const host = cfg.NODE_SERVER_HOSTNAME || "localhost"
    const port = cfg.NODE_SERVER_PORT || 3005
    const baseUrl = `http://${host}:${port}`
    const webview = cfg.WEBVIEW_CONFIG || {}

    const localHosts = new Set(["localhost", "127.0.0.1", "[::1]", host, webview.LOCAL_IP].filter(Boolean))

    let apiHost = null
    try {
        apiHost = cfg.API_URL ? new URL(cfg.API_URL).host : null
    } catch {
        apiHost = null
    }

    const aliases = pkg._moduleAliases || {}
    const routesText = h.readText("src/js/routes/index.js") || ""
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
        baseUrl,
        localHosts,
        apiHost,
        aliases,
        routes,
        generation: catalystGeneration(version),
    }
}

/**
 * RFC(devtools-mcp): best-effort parse of src/js/routes/index.js.
 * Handles the template's shapes:
 *   import Home from "@containers/Home/Home"
 *   const Home = split(() => import("@containers/Home/Home"))
 *   { path: "/", component: Home, children: [...] }
 * Returns [{ path, componentName, componentFile, hasChildren }].
 * Scaffold: regex-based, not a full parser — good enough for project facts.
 */
function parseRoutes(text, aliases, helpers) {
    if (!text) return []
    const imports = {}
    for (const m of text.matchAll(/import\s+(\w+)\s+from\s+["']([^"']+)["']/g)) imports[m[1]] = m[2]
    for (const m of text.matchAll(/const\s+(\w+)\s*=\s*\w+\(\s*\(\)\s*=>\s*import\(\s*["']([^"']+)["']\s*\)/g)) {
        imports[m[1]] = m[2]
    }

    const routes = []
    // Nested routes: a relative child path ("deals") is joined to the most recent route
    // that declared `children` ("/lab" → "/lab/deals"). Heuristic, but matches how the
    // template and examples write nested routes.
    let parent = null
    const re = /path:\s*["']([^"']+)["']([\s\S]*?)(?=path:\s*["']|$)/g
    for (const m of text.matchAll(re)) {
        const body = m[2]
        const comp = body.match(/component:\s*(\w+)/)
        const componentName = comp ? comp[1] : null
        const spec = componentName ? imports[componentName] : null
        const raw = m[1]
        const isRelative = !raw.startsWith("/")
        const fullPath = isRelative && parent ? `${parent.path.replace(/\/$/, "")}/${raw}` : raw
        const route = {
            path: fullPath,
            componentName,
            componentFile: spec ? resolveModuleFile(spec, aliases, helpers) : null,
            hasChildren: /children\s*:/.test(body),
            parentPath: isRelative && parent ? parent.path : null,
        }
        routes.push(route)
        if (route.hasChildren) parent = route
        else if (!isRelative) parent = null
    }
    return routes
}

/** RFC(devtools-mcp): resolve an import specifier through `_moduleAliases` to a file. */
function resolveModuleFile(spec, aliases, helpers) {
    let rel = null
    for (const [alias, target] of Object.entries(aliases || {})) {
        if (spec === alias || spec.startsWith(alias + "/")) {
            rel = path.posix.join(String(target).replace(/^\.\//, ""), spec.slice(alias.length))
            break
        }
    }
    if (!rel && spec.startsWith(".")) rel = path.posix.join("src/js/routes", spec)
    if (!rel) return null
    for (const ext of SOURCE_EXTENSIONS) {
        if (helpers.fileExists(rel + ext)) return rel + ext
    }
    return rel
}

/** RFC(devtools-mcp): mirror sanitize-html's text escaping used by generateRouteKey. */
function escapeKey(s) {
    return String(s || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
}

/** RFC(devtools-mcp): exact → :param → prefix match. */
function matchRoute(pathname, routes) {
    const exact = routes.find((r) => r.path === pathname)
    if (exact) return { route: exact, how: "exact" }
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
 * RFC(devtools-mcp): resolve the debugging target from `url` (preferred) or `route`.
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
        pathname = ROUTE_ALIASES[r.toLowerCase()] || (r.startsWith("/") ? r : `/${r}`)
        fullUrl = ctx.baseUrl + pathname
    } else {
        pathname = "/"
        fullUrl = ctx.baseUrl + "/"
        notes.push("No url or route given; defaulting to '/'.")
    }

    const match = matchRoute(pathname, ctx.routes)
    const result = {
        url: fullUrl,
        pathname,
        search,
        route: match ? match.route.path : null,
        route_match: match ? match.how : "none",
        component_file: match ? match.route.componentFile : null,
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
        notes.push("Path not found in src/js/routes/index.js.")
        result.route_candidates = ctx.routes.map((r) => r.path).slice(0, 20)
    }
    return result
}

/**
 * RFC(devtools-mcp): static findings — no browser needed.
 *   route_component  the component file for the route
 *   route_data_usage keys destructured from useCurrentRouteData() that it never returns,
 *                    plus whether serverFetcher / clientFetcher exist
 *   candidate_files  files under src/ containing element_hint (max 10)
 */
function staticFindings(ctx, target, elementHint) {
    const h = ctx.helpers
    const findings = { route_component: target.component_file || null }

    const text = target.component_file ? h.readText(target.component_file) : null
    if (text) {
        const wrong = []
        for (const m of text.matchAll(/const\s*\{([^}]*)\}\s*=\s*useCurrentRouteData\(\)/g)) {
            for (const raw of m[1].split(",")) {
                const key = raw.split(":")[0].split("=")[0].trim()
                if (key && !ROUTE_DATA_FIELDS.has(key)) wrong.push(key)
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

    if (elementHint) {
        const escaped = String(elementHint).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        findings.candidate_files = h.grepSrc(new RegExp(escaped, "i")).slice(0, 10)
    }
    return findings
}

/**
 * RFC(devtools-mcp): probe the local dev server (1.5 s timeout).
 * `/@react-refresh` in the HTML only exists in dev builds (FastRefresh.tsx).
 */
async function probeDevServer(url, timeoutMs = 1500) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
        const res = await fetch(url, { signal: controller.signal, redirect: "manual" })
        const html = await res.text().catch(() => "")
        return {
            up: true,
            status: res.status,
            mode: html.includes("/@react-refresh") ? "dev" : "production",
        }
    } catch {
        return { up: false, mode: "unknown" }
    } finally {
        clearTimeout(timer)
    }
}

/** RFC(devtools-mcp): replace {{var}} placeholders anywhere in a JSON-like value. */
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

/** RFC(devtools-mcp): does this route's component use split()? (for recipes) */
function routeUsesSplit(ctx, routePath) {
    const routesText = ctx.helpers.readText("src/js/routes/index.js") || ""
    const r = ctx.routes.find((x) => x.path === routePath)
    if (!r || !r.componentName) return null
    return new RegExp(`const\\s+${r.componentName}\\s*=\\s*split\\(`).test(routesText)
}

module.exports = {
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
