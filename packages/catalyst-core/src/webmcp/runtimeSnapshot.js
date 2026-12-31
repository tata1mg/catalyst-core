/**
 * get_runtime_snapshot — a DEV-ONLY framework WebMCP tool that lets the app report
 * its own runtime state to an agent.
 *
 * Without it, an agent debugging a Catalyst page has to
 * dig through window.__ROUTER_INITIAL_DATA__ (guessing the `index` key prefix for
 * routes with children), misread `error: {}` (a serialised Error), walk React fibers,
 * and hand-write Web Vitals code — fragile and different every run. The framework
 * already knows all of this, so it reports it directly:
 *
 *   { route, build, route_data: [{ key, current, matched, has_error, error_message,
 *     isFetching, isFetched, data_shape }], vitals, _notes }
 *
 * fetcherNotAvailable is left out on purpose: useCurrentRouteData() deletes it once
 * it has read it, so it is missing for any page that has rendered.
 *
 * Built like pageInfoTool: a factory taking getter functions, returning
 * { name, description, inputSchema, annotations, execute }. Registered by
 * WebMcpProvider only when process.env.NODE_ENV === "development", via a dynamic
 * import(), so none of this is in production bundles.
 *
 * Returns SHAPES, never payloads (same rule as Catalyst MCP's inspect_rules).
 * No React / react-router imports here: the route-key function is injected, which
 * keeps this module testable on its own.
 */

const MAX_DEPTH = 4
const MAX_KEYS = 50
const MAX_SHAPE_NODES = 2000
const MAX_ROUTE_ENTRIES = 50
const TRUNCATED = "truncated"
// The provider can remount on navigation, but buffered vitals still belong to the same document.
const documentRoutes = new WeakMap()

/**
 * Describe a value's shape: keys and types only, at most 4 levels deep; arrays become
 * `array(n)<shape of first item>`; at most 50 keys per object. Never returns values.
 */
export function describeShape(value, depth = 0, budget = { remaining: MAX_SHAPE_NODES }) {
    if (budget.remaining === 0) return TRUNCATED
    budget.remaining--
    if (value === null) return "null"
    if (value === undefined) return "undefined"
    const t = typeof value
    if (t === "string" || t === "number" || t === "boolean" || t === "bigint") return t
    if (t === "function") return "function"
    if (value instanceof Date) return "Date"
    if (depth >= MAX_DEPTH) return Array.isArray(value) ? `array(${value.length})` : "object"
    if (Array.isArray(value)) {
        if (!value.length) return "array(0)"
        const inner = budget.remaining ? describeShape(value[0], depth + 1, budget) : TRUNCATED
        return `array(${value.length})<${typeof inner === "string" ? inner : inline(inner)}>`
    }
    // no prototype: a `__proto__` key in the data must stay an ordinary key.
    const out = Object.create(null)
    const keys = Object.keys(value)
    for (const k of keys.slice(0, MAX_KEYS)) {
        if (budget.remaining === 0) {
            out["…"] = TRUNCATED
            return out
        }
        out[k] = describeShape(value[k], depth + 1, budget)
    }
    if (keys.length > MAX_KEYS) out["…"] = `${keys.length - MAX_KEYS} more keys`
    return out
}

function* orderedRouteKeys(data, matchedKeys) {
    const preferred = new Set([...matchedKeys].reverse())
    for (const key of preferred) if (Object.hasOwn(data, key)) yield key
    for (const key in data) if (Object.hasOwn(data, key) && !preferred.has(key)) yield key
}

// `{ id: number, name: string }` — compact form for an array's item shape.
function inline(shape) {
    if (typeof shape === "string") return shape
    return `{ ${Object.entries(shape)
        .map(([k, v]) => `${k}: ${inline(v)}`)
        .join(", ")} }`
}

/**
 * Start Web Vitals observers (buffered: true, so entries from before the provider
 * mounted are kept). Returns a getter with a `stop()` that disconnects every observer
 * (call it on unmount, or remounting leaves old observers running). Missing entry
 * types (older browsers) give null.
 *   ttfb  navigation entry responseStart
 *   fcp   paint entry 'first-contentful-paint'
 *   lcp   last 'largest-contentful-paint' entry
 *   cls   sum of 'layout-shift' values without recent input (approximation; no session windows)
 *   inp   longest 'event' entry duration (approximation)
 */
export function startVitals() {
    const v = { ttfb: null, fcp: null, lcp: null, cls: null, inp: null }
    // CLS is summed unrounded and rounded only when read, so many tiny shifts still add up.
    let clsSum = null
    const observers = []
    const read = () => ({ ...v, cls: clsSum == null ? null : Math.round(clsSum * 1000) / 1000 })
    read.stop = () => {
        for (const po of observers.splice(0)) {
            try {
                po.disconnect()
            } catch {
                /* already disconnected */
            }
        }
    }
    if (typeof window === "undefined") return read

    const page = window
    const canObserve = typeof PerformanceObserver !== "undefined"
    let initialRoute = page.location ? page.location.pathname + page.location.search : null
    try {
        const nav = performance.getEntriesByType("navigation")[0]
        if (nav && canObserve) v.ttfb = Math.round(nav.responseStart)
        // Use the document URL even when the tracker starts after a client-side navigation.
        if (nav?.name) {
            const url = new URL(nav.name)
            initialRoute = url.pathname + url.search
        }
    } catch {
        /* navigation timing unavailable */
    }
    let documentRoute = documentRoutes.get(page)
    if (!documentRoute) {
        documentRoute = { initialRoute, hasNavigated: false }
        documentRoutes.set(page, documentRoute)
    }
    read.hasNavigated = (pathname, search = "") => {
        if (documentRoute.initialRoute && pathname && pathname + search !== documentRoute.initialRoute) {
            documentRoute.hasNavigated = true
        }
        return documentRoute.hasNavigated
    }
    read.hasNavigated(page.location?.pathname, page.location?.search)
    if (!canObserve) return read

    const observe = (type, onEntries, extra = {}) => {
        try {
            const po = new PerformanceObserver((list) => onEntries(list.getEntries()))
            po.observe({ type, buffered: true, ...extra })
            observers.push(po)
        } catch {
            /* entry type not supported in this browser */
        }
    }

    observe("paint", (entries) => {
        for (const e of entries) if (e.name === "first-contentful-paint") v.fcp = Math.round(e.startTime)
    })
    observe("largest-contentful-paint", (entries) => {
        const last = entries[entries.length - 1]
        if (last) v.lcp = Math.round(last.startTime)
    })
    observe("layout-shift", (entries) => {
        for (const e of entries) if (!e.hadRecentInput) clsSum = (clsSum || 0) + e.value
    })
    observe(
        "event",
        (entries) => {
            for (const e of entries) v.inp = Math.max(v.inp || 0, Math.round(e.duration))
        },
        { durationThreshold: 40 }
    )

    return read
}

/**
 * Build the get_runtime_snapshot tool.
 *
 * @param getFacts      () => { pathname, search, pattern, params, matches }  (WebMcpProvider's routeFactsRef)
 * @param getRouteData  () => object  (live RouterContext value from useRouterData())
 * @param getVitals     () => { ttfb, fcp, lcp, cls, inp }  (from startVitals())
 * @param routeKeyOf    (match, search) => string  (catalyst-core's generateRouteKey, injected)
 */
export function runtimeSnapshotTool(getFacts, getRouteData, getVitals, routeKeyOf) {
    return {
        name: "get_runtime_snapshot",
        description:
            "Dev builds only. Report this page's runtime state: the route, every route-data entry " +
            "with its real key (including the `index` prefix for routes with children), whether its " +
            "fetch failed (an `error` of {} counts), the SHAPE of its data (keys and types, never " +
            "values), and Web Vitals measured so far. Call this first when debugging a Catalyst page.",
        inputSchema: { type: "object", properties: {} },
        annotations: { readOnlyHint: true },
        execute: async () => {
            const notes = []
            let facts = {}
            try {
                facts = getFacts() || {}
            } catch (err) {
                notes.push(`route facts unavailable: ${err && err.message}`)
            }
            const search = facts.search || ""

            // 1. Route
            const route = {
                pathname: facts.pathname || null,
                search,
                pattern: facts.pattern || null,
                params: facts.params || {},
            }

            // 2. Matched keys — the innermost match is `current`, parents are `matched`.
            const matches = Array.isArray(facts.matches) ? facts.matches : []
            const matchedKeys = []
            for (const m of matches) {
                try {
                    if (m && m.route) matchedKeys.push(routeKeyOf(m, search))
                } catch {
                    /* a match without a route object; skip */
                }
            }
            const currentKey = matchedKeys.length ? matchedKeys[matchedKeys.length - 1] : null

            // 3. Route data (skip the non-entry `refetch` function the context carries)
            const routeData = []
            let all = {}
            try {
                all = getRouteData() || {}
            } catch (err) {
                notes.push(`route data unavailable: ${err && err.message}`)
            }
            let lostMessage = false
            let routesTruncated = false
            const shapeBudget = { remaining: MAX_SHAPE_NODES }
            for (const key of orderedRouteKeys(all, matchedKeys)) {
                const entry = all[key]
                if (!entry || typeof entry !== "object") continue
                if (routeData.length === MAX_ROUTE_ENTRIES) {
                    routesTruncated = true
                    notes.push(`Route data truncated to ${MAX_ROUTE_ENTRIES} entries (current and matched entries first).`)
                    break
                }
                const hasError = entry.error != null
                const message = entry.error instanceof Error ? entry.error.message : null
                if (hasError && !message) lostMessage = true
                routeData.push({
                    key,
                    current: key === currentKey,
                    matched: matchedKeys.includes(key),
                    has_error: hasError,
                    error_message: message,
                    isFetching: Boolean(entry.isFetching),
                    isFetched: Boolean(entry.isFetched),
                    data_shape: shapeBudget.remaining ? describeShape(entry.data, 0, shapeBudget) : TRUNCATED,
                })
            }
            if (lostMessage) {
                notes.push(
                    "error is set but its message was lost in serialisation (SSR); check the server terminal."
                )
            }
            if (!routesTruncated && routeData.length && routeData.every(({ data_shape }) => data_shape === "undefined" || data_shape === "null")) {
                notes.push(
                    "No route data on this page (all entries are empty). This page may load its data through its own state (Redux, serverFetcher), so look there for data problems."
                )
            }

            // 4. Missing current entry
            if (currentKey && !routeData.some((r) => r.key === currentKey)) {
                notes.push(
                    `No route data for the current key "${currentKey}". Existing keys: ${routeData.map((r) => r.key).join(", ") || "(none)"}.`
                )
            }

            // 5. Vitals
            let vitals = null
            try {
                vitals = getVitals ? getVitals() : null
                if (getVitals?.hasNavigated?.(route.pathname, route.search)) {
                    notes.push(
                        "Web Vitals cover the whole document session since first load, not just this route (client-side navigations add to LCP/CLS). For this route's own numbers, reload the page on it."
                    )
                }
            } catch {
                notes.push("vitals unavailable")
            }

            // 6–7. Build is always dev (the tool only exists in dev). Never throws.
            return {
                route,
                build: "dev",
                current_key: currentKey,
                route_data: routeData,
                vitals,
                _notes: notes.length ? notes : undefined,
            }
        },
    }
}
