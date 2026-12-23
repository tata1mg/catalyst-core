import { describe, it, expect, vi, afterEach } from "vitest"
import { describeShape, startVitals, runtimeSnapshotTool } from "./runtimeSnapshot.js"

describe("describeShape", () => {
    it("returns keys and types, never values", () => {
        expect(describeShape({ id: 7, name: "secret", tags: ["a"] })).toEqual({ id: "number", name: "string", tags: "array(1)<string>" })
    })

    it("keeps a __proto__ key as an ordinary key", () => {
        const parsed = JSON.parse('{"__proto__": {"x": 1}, "ok": true}')
        const shape = describeShape(parsed)
        expect(Object.keys(shape).sort()).toEqual(["__proto__", "ok"])
        expect(shape.__proto__).toEqual({ x: "number" })
    })
})

describe("startVitals", () => {
    afterEach(() => vi.unstubAllGlobals())

    function stubObservers() {
        const made = []
        class PO {
            constructor(cb) {
                this.cb = cb
                this.disconnect = vi.fn()
                made.push(this)
            }
            observe(opts) {
                this.type = opts.type
            }
        }
        vi.stubGlobal("window", {})
        vi.stubGlobal("PerformanceObserver", PO)
        vi.stubGlobal("performance", { getEntriesByType: () => [] })
        return made
    }

    it("adds up many tiny layout shifts before rounding", () => {
        const made = stubObservers()
        const read = startVitals()
        const shifts = Array.from({ length: 100 }, () => ({ value: 0.0004, hadRecentInput: false }))
        made.find((o) => o.type === "layout-shift").cb({ getEntries: () => shifts })
        expect(read().cls).toBe(0.04)
    })

    it("ignores shifts that follow user input", () => {
        const made = stubObservers()
        const read = startVitals()
        made.find((o) => o.type === "layout-shift").cb({ getEntries: () => [{ value: 0.5, hadRecentInput: true }] })
        expect(read().cls).toBeNull()
    })

    it("stop() disconnects every observer it registered", () => {
        const made = stubObservers()
        const read = startVitals()
        expect(made.length).toBe(4)
        read.stop()
        for (const o of made) expect(o.disconnect).toHaveBeenCalledTimes(1)
        read.stop()
        for (const o of made) expect(o.disconnect).toHaveBeenCalledTimes(1)
    })
})

describe("describeShape limits", () => {
    it("describes nulls, dates, functions, nested arrays and depth limits without values", () => {
        expect(describeShape(null)).toBe("null")
        expect(describeShape(undefined)).toBe("undefined")
        expect(describeShape(new Date())).toBe("Date")
        expect(describeShape(() => 1)).toBe("function")
        expect(describeShape([])).toBe("array(0)")
        expect(describeShape([{ id: 1, name: "x" }, { id: 2 }])).toBe("array(2)<{ id: number, name: string }>")
        expect(describeShape({ a: { b: { c: { d: { e: 1 } } } } }).a.b.c.d).toBe("object")
        expect(describeShape({ a: { b: { c: { d: [1, 2] } } } }).a.b.c.d).toBe("array(2)")
    })

    it("caps an object at 50 keys", () => {
        const big = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`k${i}`, i]))
        const shape = describeShape(big)
        expect(Object.keys(shape)).toHaveLength(51)
        expect(shape["…"]).toBe("10 more keys")
    })
})

describe("startVitals readings", () => {
    afterEach(() => vi.unstubAllGlobals())

    it("reads ttfb, fcp, lcp and inp from observers", () => {
        const made = []
        class PO {
            constructor(cb) {
                this.cb = cb
                this.disconnect = vi.fn()
                made.push(this)
            }
            observe(opts) {
                this.type = opts.type
            }
        }
        vi.stubGlobal("window", {})
        vi.stubGlobal("PerformanceObserver", PO)
        vi.stubGlobal("performance", { getEntriesByType: () => [{ responseStart: 120.4 }] })
        const read = startVitals()
        const emit = (type, entries) => made.find((m) => m.type === type).cb({ getEntries: () => entries })
        emit("paint", [{ name: "first-paint", startTime: 5 }, { name: "first-contentful-paint", startTime: 300.2 }])
        emit("largest-contentful-paint", [{ startTime: 400 }, { startTime: 900.6 }])
        emit("event", [{ duration: 80.2 }, { duration: 120.7 }])
        expect(read()).toEqual({ ttfb: 120, fcp: 300, lcp: 901, cls: null, inp: 121 })
    })

    it("returns all-null vitals outside a browser", () => {
        expect(startVitals()()).toEqual({ ttfb: null, fcp: null, lcp: null, cls: null, inp: null })
    })

    it("skips an entry type the browser does not support", () => {
        class PO {
            constructor() {
                this.disconnect = vi.fn()
            }
            observe() {
                throw new Error("unsupported")
            }
        }
        vi.stubGlobal("window", {})
        vi.stubGlobal("PerformanceObserver", PO)
        vi.stubGlobal("performance", {
            getEntriesByType: () => {
                throw new Error("no navigation timing")
            },
        })
        expect(startVitals()().lcp).toBeNull()
    })
})

describe("runtimeSnapshotTool", () => {
    afterEach(() => vi.unstubAllGlobals())

    const vitalsNote =
        "Web Vitals cover the whole document session since first load, not just this route (client-side navigations add to LCP/CLS). For this route's own numbers, reload the page on it."
    const emptyRouteDataNote =
        "No route data on this page (all entries are empty). This page may load its data through its own state (Redux, serverFetcher), so look there for data problems."
    const keyOf = (m, search) => `${m.route.index ? "index" : ""}${m.pathname}${search}`
    const facts = {
        pathname: "/shop",
        search: "?a=1",
        pattern: "/shop",
        params: { id: "7" },
        matches: [{ pathname: "/", route: { index: true } }, { pathname: "/shop", route: {} }, { pathname: "/x" }],
    }
    const run = (f, d, v) => runtimeSnapshotTool(() => f, () => d, () => v, keyOf).execute()

    it("names the tool and is read-only", () => {
        const tool = runtimeSnapshotTool(() => ({}), () => ({}), null, keyOf)
        expect(tool.name).toBe("get_runtime_snapshot")
        expect(tool.annotations.readOnlyHint).toBe(true)
    })

    it("reports the route, entry keys, errors, shapes and vitals, never values", async () => {
        const out = await run(
            facts,
            {
                refetch: () => {},
                "/shop?a=1": { data: { items: [1, 2], title: "secret" }, error: null, isFetching: false, isFetched: true },
                "index/?a=1": { data: null, error: new Error("boom"), isFetching: true, isFetched: false },
                "/lost?a=1": { data: undefined, error: {}, isFetching: false, isFetched: true },
            },
            { lcp: 1200 }
        )
        expect(out.build).toBe("dev")
        expect(out.route).toEqual({ pathname: "/shop", search: "?a=1", pattern: "/shop", params: { id: "7" } })
        expect(out.current_key).toBe("/shop?a=1")
        const byKey = Object.fromEntries(out.route_data.map((r) => [r.key, r]))
        expect(byKey["/shop?a=1"]).toMatchObject({ current: true, matched: true, has_error: false })
        expect(byKey["/shop?a=1"].data_shape).toEqual({ items: "array(2)<number>", title: "string" })
        expect(byKey["index/?a=1"]).toMatchObject({ matched: true, has_error: true, error_message: "boom", isFetching: true })
        expect(byKey["/lost?a=1"]).toMatchObject({ has_error: true, error_message: null })
        expect(out._notes.join(" ")).toMatch(/message was lost/)
        expect(out.vitals).toEqual({ lcp: 1200 })
        expect(JSON.stringify(out)).not.toContain("secret")
    })

    it("says so when the current route has no data entry", async () => {
        const out = await run(facts, {}, null)
        expect(out._notes.join(" ")).toMatch(/No route data for the current key "\/shop\?a=1"/)
        expect(out.vitals).toBeNull()
    })

    it("adds the document vitals note once after navigation and keeps it when returning to the initial route", async () => {
        const location = { pathname: "/shop", search: "?a=1" }
        vi.stubGlobal("window", { location })
        vi.stubGlobal("PerformanceObserver", undefined)
        vi.stubGlobal("performance", { getEntriesByType: () => [{ name: "https://example.test/shop?a=1" }] })
        const snapshot = (read) => runtimeSnapshotTool(() => location, () => ({}), read, keyOf).execute()
        const read = startVitals()
        expect((await snapshot(read))._notes).toBeUndefined()

        location.search = "?a=2"
        expect((await snapshot(read))._notes).toEqual([vitalsNote])

        location.search = "?a=1"
        expect((await snapshot(startVitals()))._notes).toEqual([vitalsNote])
    })

    it("uses the original document URL when the tracker starts on a later route", async () => {
        vi.stubGlobal("window", { location: { pathname: "/shop", search: "?a=1" } })
        vi.stubGlobal("PerformanceObserver", undefined)
        vi.stubGlobal("performance", { getEntriesByType: () => [{ name: "https://example.test/" }] })
        const tool = runtimeSnapshotTool(() => ({ pathname: "/shop", search: "?a=1" }), () => ({}), startVitals(), keyOf)
        expect((await tool.execute())._notes).toEqual([vitalsNote])
    })

    it("remembers the initial route across tracker restarts when the navigation URL is invalid", async () => {
        const location = { pathname: "/shop", search: "" }
        vi.stubGlobal("window", { location })
        vi.stubGlobal("PerformanceObserver", undefined)
        vi.stubGlobal("performance", { getEntriesByType: () => [{ name: "invalid-url" }] })
        const snapshot = (read) => runtimeSnapshotTool(() => location, () => ({}), read, keyOf).execute()
        const first = startVitals()
        expect((await snapshot(first))._notes).toBeUndefined()

        location.pathname = "/cart"
        const afterRemount = await snapshot(startVitals())
        expect(afterRemount.vitals).toEqual({ ttfb: null, fcp: null, lcp: null, cls: null, inp: null })
        expect(afterRemount._notes).toEqual([vitalsNote])
    })

    it("lists retained route-data keys when the current entry is missing", async () => {
        const out = await run(facts, { "/previous": { data: { items: [] } } }, null)

        expect(out.route_data).toMatchObject([{ key: "/previous", current: false }])
        expect(out._notes).toEqual(['No route data for the current key "/shop?a=1". Existing keys: /previous.'])
    })

    it("keeps the current and matched entries when capping a large route cache", async () => {
        const cache = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`/cached/${i}`, { data: i }]))
        cache["index/?a=1"] = { data: { parent: true } }
        cache["/shop?a=1"] = { data: { current: true } }
        const out = await run(facts, cache, null)

        expect(out.route_data).toHaveLength(50)
        expect(out.route_data.slice(0, 2).map(({ key }) => key)).toEqual(["/shop?a=1", "index/?a=1"])
        expect(out.route_data[0].data_shape).toEqual({ current: "boolean" })
        expect(out._notes).toContain("Route data truncated to 50 entries (current and matched entries first).")
    })

    it("shares a bounded shape traversal across route entries", async () => {
        let reads = 0
        const wide = (depth) => Object.fromEntries(Array.from({ length: 20 }, (_, i) => [
            `key${i}`, depth ? wide(depth - 1) : null,
        ]))
        const leaf = wide(2)
        for (const container of Object.values(leaf)) {
            for (const branch of Object.values(container)) {
                for (const key of Object.keys(branch)) {
                    Object.defineProperty(branch, key, { enumerable: true, get() { reads++; return "private"; } })
                }
            }
        }
        const out = await run(facts, {
            "/shop?a=1": { data: leaf },
            "index/?a=1": { data: { cached: true } },
        }, null)

        expect(reads).toBeGreaterThan(0)
        expect(reads).toBeLessThanOrEqual(2000)
        expect(out.route_data[0].data_shape.key0.key0.key0).toBe("string")
        expect(out.route_data[1].data_shape).toBe("truncated")
        expect(JSON.stringify(out)).not.toContain("private")
    })

    it("does not claim unused route data when the populated entry may be beyond the cap", async () => {
        const cache = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`/cached/${i}`, { data: null }]))
        cache["/more"] = { data: { populated: true } }
        const out = await run({ pathname: "/shop" }, cache, null)

        expect(out.route_data).toHaveLength(50)
        expect(out._notes).toEqual(["Route data truncated to 50 entries (current and matched entries first)."])
    })

    it("explains route data when every entry has an empty shape", async () => {
        const out = await run(facts, { "/shop?a=1": { data: undefined }, "index/?a=1": { data: null } }, null)
        expect(out._notes).toEqual([emptyRouteDataNote])
    })

    it("omits the empty route data note when an entry has data", async () => {
        const out = await run(facts, { "/shop?a=1": { data: false }, "index/?a=1": { data: null } }, null)
        expect(out._notes).toBeUndefined()
    })

    it("omits the empty route data note when there are no entries", async () => {
        const out = await run({ pathname: "/shop" }, { refetch: () => {} }, null)
        expect(out.route_data).toEqual([])
        expect(out._notes).toBeUndefined()
    })

    it("never throws when the getters fail", async () => {
        const tool = runtimeSnapshotTool(
            () => {
                throw new Error("no facts")
            },
            () => {
                throw new Error("no data")
            },
            () => {
                throw new Error("no vitals")
            },
            keyOf
        )
        const out = await tool.execute()
        expect(out.route.pathname).toBeNull()
        expect(out._notes.join(" ")).toMatch(/route facts unavailable: no facts/)
        expect(out._notes.join(" ")).toMatch(/route data unavailable: no data/)
        expect(out._notes).toContain("vitals unavailable")
    })
})
