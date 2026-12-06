import { describe, it, expect } from "vitest"
import { describeShape, runtimeSnapshotTool, startVitals } from "./runtimeSnapshot.js"

// RFC(devtools-mcp): tests for the dev-only get_runtime_snapshot tool.
// A local copy of catalyst-core's generateRouteKey rule (RouterDataProvider.tsx) is
// injected, so this suite needs no React / router.
const routeKeyOf = (match, search = "") => `${match.route.children ? "index" : ""}${match.pathname}${search}`

const productsMatch = { pathname: "/products", route: { path: "/products", children: [{ path: ":id" }] } }
const facts = (over = {}) => ({
    pathname: "/products",
    search: "?cat=shoes",
    pattern: "/products",
    params: {},
    matches: [productsMatch],
    ...over,
})

const run = (getRouteData, getFacts = () => facts(), getVitals = () => ({ lcp: 1200 })) =>
    runtimeSnapshotTool(getFacts, getRouteData, getVitals, routeKeyOf).execute()

describe("describeShape", () => {
    it("returns keys and types, never values", () => {
        const shape = describeShape({ result: { items: [{ id: 1, name: "secret" }], total: 24 } })
        expect(shape).toEqual({ result: { items: "array(1)<{ id: number, name: string }>", total: "number" } })
        expect(JSON.stringify(shape)).not.toMatch(/secret/)
    })

    it("truncates depth at 4 levels", () => {
        expect(describeShape({ a: { b: { c: { d: { e: 1 } } } } })).toEqual({ a: { b: { c: { d: "object" } } } })
    })

    it("caps keys per object at 50", () => {
        const big = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`k${i}`, i]))
        const shape = describeShape(big)
        expect(Object.keys(shape)).toHaveLength(51)
        expect(shape["…"]).toBe("10 more keys")
    })

    it("handles null, empty arrays and dates", () => {
        expect(describeShape(null)).toBe("null")
        expect(describeShape([])).toBe("array(0)")
        expect(describeShape(new Date())).toBe("Date")
    })
})

describe("get_runtime_snapshot", () => {
    it("is read-only with an empty input schema", () => {
        const tool = runtimeSnapshotTool(() => ({}), () => ({}), null, routeKeyOf)
        expect(tool.name).toBe("get_runtime_snapshot")
        expect(tool.annotations.readOnlyHint).toBe(true)
        expect(tool.inputSchema.properties).toEqual({})
    })

    it("a route with children gets the index/ key and current: true", async () => {
        const out = await run(() => ({
            "index/products?cat=shoes": { data: { result: { items: [{ id: 1 }] } }, error: null, isFetched: true },
        }))
        expect(out.current_key).toBe("index/products?cat=shoes")
        expect(out.route_data[0]).toMatchObject({ key: "index/products?cat=shoes", current: true, matched: true, has_error: false })
        expect(out.build).toBe("dev")
        expect(out.vitals).toEqual({ lcp: 1200 })
    })

    it("error: {} counts as an error with no message, plus a note", async () => {
        const out = await run(() => ({ "index/products?cat=shoes": { data: null, error: {}, isFetched: true } }))
        expect(out.route_data[0]).toMatchObject({ has_error: true, error_message: null })
        expect(out._notes.join(" ")).toMatch(/server terminal/)
    })

    it("a real Error keeps its message (client-side fetch)", async () => {
        const out = await run(() => ({ "index/products?cat=shoes": { data: null, error: new Error("500 from API") } }))
        expect(out.route_data[0].error_message).toBe("500 from API")
        expect(out._notes).toBeUndefined()
    })

    it("skips the refetch function the context carries", async () => {
        const out = await run(() => ({ refetch: () => {}, "index/products?cat=shoes": { data: {} } }))
        expect(out.route_data.map((r) => r.key)).toEqual(["index/products?cat=shoes"])
    })

    it("a missing current entry is reported with the keys that exist", async () => {
        const out = await run(() => ({ "/products?cat=shoes": { data: {} } }))
        expect(out._notes.join(" ")).toMatch(/No route data for the current key "index\/products\?cat=shoes"/)
        expect(out._notes.join(" ")).toMatch(/\/products\?cat=shoes/)
    })

    it("never throws when a getter fails", async () => {
        const out = await run(
            () => {
                throw new Error("boom")
            },
            () => facts()
        )
        expect(out.route_data).toEqual([])
        expect(out._notes.join(" ")).toMatch(/route data unavailable/)
    })
})

describe("startVitals", () => {
    it("returns nulls outside a browser", () => {
        expect(startVitals()()).toEqual({ ttfb: null, fcp: null, lcp: null, cls: null, inp: null })
    })
})
