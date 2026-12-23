import { Writable } from "node:stream"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// SSR request handler tests (#348).
//
// handler.jsx statically imports the consumer app's App / routes / store /
// document through "@catalyst/template". vitest.config.ts's "node" project
// aliases that specifier to test/server/fixtures/template so the module
// can load at all. The fixture App defines `serverSideFunction` (the
// implicit contract handler.jsx calls unconditionally).
//
// Scope, matching #348's acceptance criteria:
//   - successful render: 200 + streamed HTML containing the app tree
//   - streaming completes: the returned promise resolves, res ends
//   - error propagation: a throwing serverSideFunction / fetcher is
//     caught, logged via logSSRError, and still produces a response
//
// This file covers the request lifecycle only. The manifest -> chunk ->
// markup path (critical CSS inlining, module scripts / modulepreload, bot
// gating, the deferred-asset flush and its cross-request cache, and the
// PREFLIGHT-021 built-in-document fallback) is covered in
// handler.assets.test.ts, which runs with a populated fake manifest and no
// CustomDocument. Real split() + lazy + Suspense streaming stays in
// Split.server.test.jsx (#347/#348); browser behavior in Playwright (#412).

// A real Writable so renderToPipeableStream's Transform -> res pipe works;
// a bag of vi.fn()s would hang. Collects chunks and exposes the express
// surface handler.jsx actually touches.
function makeReqRes(url = "/") {
    const chunks: Buffer[] = []
    let ended = false

    const res: any = new Writable({
        write(chunk, _enc, cb) {
            chunks.push(Buffer.from(chunk))
            cb()
        },
        final(cb) {
            ended = true
            cb()
        },
    })
    const endPromise = new Promise<void>((resolve) => {
        res.on("finish", resolve)
        res.on("close", resolve)
    })
    res.headers = {}
    res.statusCode = 200
    res.headersSent = false
    res.set = vi.fn((obj: Record<string, string>) => {
        Object.assign(res.headers, obj)
        return res
    })
    res.setHeader = vi.fn((k: string, v: string) => {
        res.headers[k] = v
        return res
    })
    res.status = vi.fn((code: number) => {
        res.statusCode = code
        return res
    })
    res.send = vi.fn(() => {
        res.headersSent = true
        return res
    })
    res.getHtml = () => Buffer.concat(chunks).toString("utf8")
    res.waitForEnd = () => endPromise
    res.isEnded = () => ended

    const req: any = {
        originalUrl: url,
        url,
        method: "GET",
        query: {},
        headers: { "user-agent": "test" },
        get(name: string) {
            return this.headers[name.toLowerCase()]
        },
    }
    return { req, res }
}

// Set the env handler.jsx + its render helpers read at module load /
// render time before the first import. In production these are always set
// by serve.js / start.js.
beforeEach(() => {
    process.env.src_path = process.cwd()
    process.env.BUILD_OUTPUT_PATH = "build"
    process.env.APPLICATION = "test"
    process.env.PUBLIC_STATIC_ASSET_URL = "http://localhost"
    process.env.PUBLIC_STATIC_ASSET_PATH = "/assets/"
    vi.spyOn(console, "error").mockImplementation(() => {})
})

afterEach(() => {
    vi.restoreAllMocks()
    vi.resetModules()
})

describe("SSR handler", () => {
    it("renders a matched route: sets 200, streams HTML containing the document root", async () => {
        const { default: handler } = await import("../../src/server/renderer/handler.jsx")
        const { req, res } = makeReqRes("/")

        await handler(req, res)
        await res.waitForEnd()

        expect(res.status).toHaveBeenCalledWith(200)
        const html = res.getHtml()
        expect(html).toContain('data-testid="doc-root"')
        expect(html).toContain("<html")
        // the bot marker script the tail transform always appends
        expect(html).toContain("window.__CATALYST_IS_BOT__=false")
        expect(res.isEnded()).toBe(true)
    })

    it("keeps charset=utf-8 on the content-type once the shell starts streaming (#231)", async () => {
        const { default: handler } = await import("../../src/server/renderer/handler.jsx")
        const { req, res } = makeReqRes("/")

        await handler(req, res)
        await res.waitForEnd()

        // onShellReady used to overwrite this with a bare "text/html", so
        // browsers fell back to a non-UTF-8 decoding for non-ASCII text.
        expect(res.headers["content-type"]).toBe("text/html; charset=utf-8")
    })

    it("returns a 404 status for a catch-all (no concrete) route match", async () => {
        const { default: handler } = await import("../../src/server/renderer/handler.jsx")
        const { req, res } = makeReqRes("/does-not-exist")

        await handler(req, res)
        await res.waitForEnd()

        expect(res.status).toHaveBeenCalledWith(404)
        expect(res.getHtml()).toContain("<html")
    })

    it("renders with the fetcher error's status_code when a route serverFetcher rejects", async () => {
        const { default: handler } = await import("../../src/server/renderer/handler.jsx")
        const { req, res } = makeReqRes("/fetcher-error")

        await handler(req, res)
        await res.waitForEnd()

        // serverDataFetcher caught the reject into fetcherData[url].error;
        // _handler used err.status_code (503) for the render.
        expect(res.status).toHaveBeenCalledWith(503)
        expect(res.getHtml()).toContain("<html")
    })

    it("keeps the fetcher error's status_code when the URL has several query params", async () => {
        const { default: handler } = await import("../../src/server/renderer/handler.jsx")
        const { req, res } = makeReqRes("/fetcher-error?a=1&b=2")
        req.query = { a: "1", b: "2" }

        await handler(req, res)
        await res.waitForEnd()

        expect(res.status).toHaveBeenCalledWith(503)
    })

    it("keeps the fetcher error's status_code for an encoded path param and several query params", async () => {
        // The route-data key uses the decoded match pathname ("/product/a b"), not the raw URL.
        const Product: any = () => null
        Product.serverFetcher = async () => {
            throw Object.assign(new Error("upstream down"), { status_code: 503 })
        }
        Product.load = () => Promise.resolve({ default: Product })
        vi.doMock("./fixtures/template/src/js/routes/index.jsx", () => ({
            default: [{ path: "/product/:slug", component: Product }],
        }))
        try {
            const { default: handler } = await import("../../src/server/renderer/handler.jsx")
            const { req, res } = makeReqRes("/product/a%20b?a=1&b=2")
            req.query = { a: "1", b: "2" }

            await handler(req, res)
            await res.waitForEnd()

            expect(res.status).toHaveBeenCalledWith(503)
        } finally {
            vi.doUnmock("./fixtures/template/src/js/routes/index.jsx")
        }
    })

    it("passes setMetaData its own route's server entry, params and location, for the leaf and the parent", async () => {
        // A layout route with a child, both with a serverFetcher, requested with a query string.
        const page = (name: string, serverFetcher: any) => {
            const Page: any = () => null
            Page.serverFetcher = serverFetcher
            Page.setMetaData = vi.fn(() => [])
            Page.load = () => Promise.resolve({ default: Page })
            Page.displayName = name
            return Page
        }
        const Shop = page("Shop", async () => ({ name: "Shop" }))
        const Item = page("Item", async ({ params }: any) => ({ name: `Item ${params.id}` }))
        vi.doMock("./fixtures/template/src/js/routes/index.jsx", () => ({
            default: [{ path: "/shop", component: Shop, children: [{ path: ":id", component: Item }] }],
        }))
        try {
            const { default: handler } = await import("../../src/server/renderer/handler.jsx")
            const { req, res } = makeReqRes("/shop/42?a=1&b=2")
            req.query = { a: "1", b: "2" }

            await handler(req, res)
            await res.waitForEnd()

            const location = { pathname: "/shop/42", search: "?a=1&b=2" }
            const settled = {
                error: null,
                isFetching: false,
                isFetched: true,
                params: { id: "42" },
                location,
            }
            expect(Item.setMetaData).toHaveBeenCalledTimes(1)
            expect(Item.setMetaData.mock.calls[0][1]).toEqual({ ...settled, data: { name: "Item 42" } })
            expect(Shop.setMetaData.mock.calls[0][1]).toEqual({ ...settled, data: { name: "Shop" } })
            // the first argument is still the whole route-data map
            expect(Object.keys(Item.setMetaData.mock.calls[0][0]).sort()).toEqual([
                "/shop/42?a=1&amp;b=2",
                "index/shop?a=1&amp;b=2",
            ])
        } finally {
            vi.doUnmock("./fixtures/template/src/js/routes/index.jsx")
        }
    })

    it("renders a 404 and reports onFetcherError when the step after the fetchers throws", async () => {
        // getMetaData runs right after the fetchers; a throw there takes the FETCHER catch.
        let calls = 0
        vi.doMock("../../src/web-router/utils/metaDataUtils.jsx", async (importOriginal) => {
            const actual: any = await importOriginal()
            return {
                ...actual,
                getMetaData: (...args: any[]) => {
                    if (++calls === 1) throw new Error("meta boom")
                    return actual.getMetaData(...args)
                },
            }
        })
        const onFetcherError = vi.fn()
        vi.doMock("@catalyst/template/server/index.js", () => ({
            onRouteMatch: undefined,
            onFetcherSuccess: undefined,
            onFetcherError,
            onAppServerSideSuccess: undefined,
            onAppServerSideError: undefined,
            onRenderError: undefined,
            onRequestError: undefined,
            getEarlyHintLinks: undefined,
        }))
        try {
            const { default: handler } = await import("../../src/server/renderer/handler.jsx")
            const { req, res } = makeReqRes("/")

            await handler(req, res)
            await res.waitForEnd()

            expect(res.status).toHaveBeenCalledWith(404)
            expect(res.getHtml()).toContain("<html")
            expect(onFetcherError).toHaveBeenCalledWith(
                expect.objectContaining({ error: expect.objectContaining({ message: "meta boom" }) })
            )
            const logged = (console.error as any).mock.calls.flat().join("\n")
            expect(logged).toMatch(/meta boom|FETCHER/)
        } finally {
            vi.doUnmock("../../src/web-router/utils/metaDataUtils.jsx")
            vi.doUnmock("@catalyst/template/server/index.js")
        }
    })

    it("answers 500 when the render throws before streaming starts, and restores the safe-area global", async () => {
        const previous = { top: 1, right: 2, bottom: 3, left: 4 }
        ;(globalThis as any).__SAFE_AREA_INITIAL__ = previous
        try {
            const { default: handler } = await import("../../src/server/renderer/handler.jsx")
            const { req, res } = makeReqRes("/")
            res.set = vi.fn(() => {
                throw new Error("set boom")
            })

            await handler(req, res)
            await res.waitForEnd()

            expect(res.statusCode).toBe(500)
            expect(res.getHtml()).toContain("Internal Server Error")
            expect((globalThis as any).__SAFE_AREA_INITIAL__).toBe(previous)
            const logged = (console.error as any).mock.calls.flat().join("\n")
            expect(logged).toMatch(/set boom|RENDER/)
        } finally {
            delete (globalThis as any).__SAFE_AREA_INITIAL__
        }
    })

    it("propagates a throwing App.serverSideFunction: logs SERVER_SIDE_FUNCTION, still responds", async () => {
        const AppModule = await import("../server/fixtures/template/src/js/containers/App/index.jsx")
        vi.spyOn(AppModule.default, "serverSideFunction").mockRejectedValueOnce(new Error("server-side boom"))

        const { default: handler } = await import("../../src/server/renderer/handler.jsx")
        const { req, res } = makeReqRes("/")

        await handler(req, res)
        await res.waitForEnd()

        // logSSRError -> console.error, stage tag in the formatted output
        const logged = (console.error as any).mock.calls.flat().join("\n")
        expect(logged).toMatch(/server-side boom|SERVER_SIDE_FUNCTION|RUNTIME-WEB/)
        // the catch branch still renders (error.status_code is undefined ->
        // _renderMarkUp computes a status and streams)
        expect(res.getHtml()).toContain("<html")
    })

    it("reports a component render error once and answers 500 instead of hanging", async () => {
        const { default: handler } = await import("../../src/server/renderer/handler.jsx")
        const { req, res } = makeReqRes("/render-error")

        await handler(req, res)
        await res.waitForEnd()

        // One report: the render failure used to be logged again by the
        // fetcher, serverSideFunction and request catch sites, each of which
        // re-rendered the same throwing tree.
        const logged = (console.error as any).mock.calls.flat().join("\n")
        expect(logged.match(/\[RUNTIME-WEB-\d+\]/g)).toEqual(["[RUNTIME-WEB-001]"])
        // And the request is finished rather than left open.
        expect(res.statusCode).toBe(500)
        expect(res.isEnded()).toBe(true)
    })

    it("fails the request with 500 (no render) when configureStore is not a function", async () => {
        // handler.jsx imports createStore as a module-scope default binding,
        // so swap the fixture module before the fresh import. A non-function
        // default makes validateConfigureStore return a CatalystError ->
        // _handler must handleError + 500 + return, not render with a null
        // store.
        vi.resetModules()
        vi.doMock("@catalyst/template/src/js/store/index.js", () => ({ default: {} }))
        const logSpy = vi.spyOn(console, "log").mockImplementation(() => {})
        try {
            const { default: handler } = await import("../../src/server/renderer/handler.jsx")
            const { req, res } = makeReqRes("/")

            await handler(req, res)

            expect(res.status).toHaveBeenCalledWith(500)
            expect(res.send).toHaveBeenCalledWith("Internal Server Error")
            // no HTML streamed
            expect(res.getHtml()).toBe("")
            // handleError logs the coded error (via console.log)
            const logged = logSpy.mock.calls.flat().join("\n")
            expect(logged).toMatch(/PREFLIGHT-01[0-9]|configureStore/i)
        } finally {
            vi.doUnmock("@catalyst/template/src/js/store/index.js")
            vi.resetModules()
        }
    })

    it("does not throw out of handler when request handling fails entirely", async () => {
        const { default: handler } = await import("../../src/server/renderer/handler.jsx")
        // a req with no originalUrl / no get() -> NestedMatchRoutes and
        // parseSafeAreaFromHeaders paths hit undefined; the outer
        // try/catch must swallow it (REQUEST_HANDLING stage).
        const res: any = new Writable({ write: (_c, _e, cb) => cb() })
        res.set = vi.fn().mockReturnThis()
        res.status = vi.fn().mockReturnThis()
        res.setHeader = vi.fn().mockReturnThis()
        res.headersSent = false

        await expect(handler({} as any, res)).resolves.toBeUndefined()
        const logged = (console.error as any).mock.calls.flat().join("\n")
        // wrapSSRError("REQUEST_HANDLING", …) -> RUNTIME-WEB-004; pin the
        // stage, not just "some SSR error".
        expect(logged).toContain("RUNTIME-WEB-004")
    })
})
