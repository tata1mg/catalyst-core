import { describe, it, expect, vi, afterEach } from "vitest"
import { describeShape, startVitals } from "./runtimeSnapshot.js"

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
