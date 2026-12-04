// @vitest-environment node
//
// Server-side coverage for serverDataFetcher / fetchRouteData (#347).
//
// fetchRouteData picks the fetcher like this:
//
//     let fetcher = component?.default?.clientFetcher
//     if (typeof window === "undefined") {
//         fetcher = component?.default?.serverFetcher
//     }
//
// The jsdom-environment tests in RouterDataProvider.test.jsx can only
// ever exercise the clientFetcher branch, because jsdom always defines
// `window`. This file runs in the "node" vitest project (no `window`),
// so it exercises the serverFetcher branch and the client/server
// precedence rule. Routed here by vitest.config.ts's `*.server.test.*`
// include/exclude split.

import { describe, expect, it, vi } from "vitest"
import { serverDataFetcher } from "./RouterDataProvider.jsx"

// Mirrors the loadable-component contract the production code relies on:
// `component` is only populated via `route.component.load()`.
function loadableComponent(mod) {
    return { load: () => Promise.resolve(mod) }
}

describe("serverDataFetcher (node environment — serverFetcher branch)", () => {
    it("sanity: this file runs with no `window` global", () => {
        expect(typeof window).toBe("undefined")
    })

    it("calls a matched route's serverFetcher (not clientFetcher) and keys the result by path", async () => {
        const serverFetcher = vi.fn().mockResolvedValue({ from: "server" })
        const clientFetcher = vi.fn().mockResolvedValue({ from: "client" })
        const routes = [
            { path: "/page", component: loadableComponent({ default: { serverFetcher, clientFetcher } }) },
        ]
        const req = { query: {} }

        const result = await serverDataFetcher({ routes, url: "/page", req }, { some: "arg" })
        const key = Object.keys(result)[0]

        expect(key).toBe("/page")
        expect(result[key].data).toEqual({ from: "server" })
        expect(result[key].error).toBeNull()
        expect(result[key].fetcherNotAvailable).toBe(false)
        expect(serverFetcher).toHaveBeenCalledWith(
            expect.objectContaining({ route: routes[0] }),
            { some: "arg" },
            undefined
        )
        expect(clientFetcher).not.toHaveBeenCalled()
    })

    it("records the error and marks isFetched when the serverFetcher throws", async () => {
        const serverFetcher = vi.fn().mockRejectedValue(new Error("upstream 500"))
        const routes = [{ path: "/page", component: loadableComponent({ default: { serverFetcher } }) }]
        const req = { query: {} }

        const result = await serverDataFetcher({ routes, url: "/page", req }, {})
        const key = Object.keys(result)[0]

        expect(result[key].error).toBeInstanceOf(Error)
        expect(result[key].error.message).toBe("upstream 500")
        expect(result[key].isFetched).toBe(true)
        expect(result[key].isFetching).toBe(false)
    })

    it("marks fetcherNotAvailable when the matched route has only a clientFetcher (server has no serverFetcher)", async () => {
        const clientFetcher = vi.fn().mockResolvedValue({ from: "client" })
        const routes = [{ path: "/page", component: loadableComponent({ default: { clientFetcher } }) }]
        const req = { query: {} }

        const result = await serverDataFetcher({ routes, url: "/page", req }, {})
        const key = Object.keys(result)[0]

        expect(result[key].fetcherNotAvailable).toBe(true)
        expect(clientFetcher).not.toHaveBeenCalled()
    })

    it("returns an empty object when no route matches", async () => {
        const routes = [{ path: "/known", component: loadableComponent({ default: {} }) }]
        const req = { query: {} }

        const result = await serverDataFetcher({ routes, url: "/unknown", req }, {})
        expect(result).toEqual({})
    })

    it("builds the query-string suffix onto the route key from the url's query string", async () => {
        const serverFetcher = vi.fn().mockResolvedValue({})
        const routes = [{ path: "/page", component: loadableComponent({ default: { serverFetcher } }) }]
        const req = { query: { a: "1", b: "2" } }

        const result = await serverDataFetcher({ routes, url: "/page?a=1&b=2", req }, {})
        // sanitizeHtml entity-encodes "&"; the client key goes through the same
        // function, so server and client keys still match.
        expect(Object.keys(result)[0]).toBe("/page?a=1&amp;b=2")
    })

    it("keys on the raw query string, matching the browser's location.search", async () => {
        // req.query is what Express decodes from the same URL; the key must not
        // be rebuilt from it ("%20" and "+" become spaces, repeats join with ",").
        const routes = [{ path: "/page", component: loadableComponent({ default: {} }) }]
        const req = { query: { q: "a b", tag: ["x y", "z"] } }

        const result = await serverDataFetcher({ routes, url: "/page?q=a%20b&tag=x+y&tag=z", req }, {})
        expect(Object.keys(result)[0]).toBe("/page?q=a%20b&amp;tag=x+y&amp;tag=z")
    })

    it("strips markup from a request-controlled query value before it becomes a route key", async () => {
        // The key is serialized into the inline SSR <script> as part of
        // window.__ROUTER_INITIAL_DATA__ (#471).
        const routes = [{ path: "/page", component: loadableComponent({ default: {} }) }]
        const lang = '"></script><script>alert(document.domain)</script>'
        const req = { query: { lang } }

        const result = await serverDataFetcher({ routes, url: `/page?lang=${lang}`, req }, {})
        const key = Object.keys(result)[0]

        expect(key.startsWith("/page?lang=")).toBe(true)
        expect(key).not.toContain("<script")
        expect(key).not.toContain("</script")
    })
})
