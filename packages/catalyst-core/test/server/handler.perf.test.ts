import React, { Suspense, lazy } from "react"
import { Writable } from "node:stream"
import zlib from "node:zlib"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import sanitizeHtml from "sanitize-html"
import { generateRouteKey } from "../../src/web-router/components/RouterDataProvider.jsx"

const TEMPLATE_DOC = "@catalyst/template/server/document"
const MANIFEST_CACHE = "../../src/server/manifestCache.js"
const ROUTES_INDEX = "./fixtures/template/src/js/routes/index.jsx"

const LARGE_CSS = ".card{display:flex;padding:12px;margin:8px;border:1px solid #eee}".repeat(60)
const FAKE_MANIFEST = {
    "src/js/routes/HomePage": { file: "home.abc123.js", css: ["home.abc123.css"] },
}

function makeReqRes(url = "/", headers: Record<string, string> = {}) {
    const chunks: Buffer[] = []
    let ended = false

    const res: any = new Writable({
        write(chunk, _enc, cb) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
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
    res.headers = {} as Record<string, any>
    res.locals = {}
    res.statusCode = 200
    res.headersSent = false
    res.set = vi.fn((obj: Record<string, any>) => {
        for (const [k, v] of Object.entries(obj)) res.headers[k.toLowerCase()] = v
        return res
    })
    res.setHeader = vi.fn((k: string, v: any) => {
        res.headers[k.toLowerCase()] = v
        return res
    })
    res.getHeader = vi.fn((k: string) => res.headers[k.toLowerCase()])
    res.status = vi.fn((code: number) => {
        res.statusCode = code
        return res
    })
    res.send = vi.fn((body: any) => {
        res.headersSent = true
        res.end(body)
        return res
    })
    res.getRawBody = () => Buffer.concat(chunks)
    res.getHtml = () => {
        const buf = Buffer.concat(chunks)
        const enc = res.headers["content-encoding"]
        if (enc === "gzip") return zlib.gunzipSync(buf).toString("utf8")
        if (enc === "br") return zlib.brotliDecompressSync(buf).toString("utf8")
        return buf.toString("utf8")
    }
    res.waitForEnd = () => endPromise
    res.isEnded = () => ended

    const normalizedHeaders: Record<string, string> = { "user-agent": "Mozilla/5.0 test" }
    for (const [k, v] of Object.entries(headers)) normalizedHeaders[k.toLowerCase()] = v

    const req: any = {
        originalUrl: url,
        url,
        method: "GET",
        query: Object.fromEntries(new URLSearchParams(url.split("?")[1] || "")),
        headers: normalizedHeaders,
        get(name: string) {
            return this.headers[name.toLowerCase()]
        },
    }
    return { req, res }
}

let buildDir: string
let realEnv: NodeJS.ProcessEnv

beforeEach(() => {
    realEnv = process.env
    buildDir = fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-perf-"))
    fs.writeFileSync(path.join(buildDir, "home.abc123.css"), LARGE_CSS)
    process.env = {
        ...realEnv,
        src_path: path.dirname(buildDir),
        BUILD_OUTPUT_PATH: path.basename(buildDir),
        APPLICATION: "test",
        PUBLIC_STATIC_ASSET_URL: "http://localhost",
        PUBLIC_STATIC_ASSET_PATH: "/assets/",
    }
    vi.doMock(MANIFEST_CACHE, () => ({
        getManifest: () => FAKE_MANIFEST,
        getAssetManifest: () => ({ ssrTrue: {}, ssrFalse: {}, essential: {} }),
        getIntegrityManifest: () => ({}),
    }))
    vi.spyOn(console, "error").mockImplementation(() => {})
    vi.spyOn(console, "log").mockImplementation(() => {})
    vi.spyOn(console, "warn").mockImplementation(() => {})
})

afterEach(() => {
    process.env = realEnv
    vi.restoreAllMocks()
    vi.resetModules()
    vi.doUnmock(TEMPLATE_DOC)
    vi.doUnmock(MANIFEST_CACHE)
    vi.doUnmock(ROUTES_INDEX)
    try {
        fs.rmSync(buildDir, { recursive: true, force: true })
    } catch {
        // best effort
    }
    delete (global as any).__CHUNK_EXTRACTOR__
    delete (process as any).deferredAssetsByRoute
    delete (process as any).cssFileCache
})

describe("SSR performance fast paths", () => {
    it("emits a single-member RFC 1952 gzip stream (Chromium-safe) with full HTML parity", async () => {
        vi.doMock(TEMPLATE_DOC, () => ({ default: undefined }))
        const { default: handler } = await import("../../src/server/renderer/handler.jsx")
        const { req, res } = makeReqRes("/", { "accept-encoding": "gzip, deflate, br" })

        await handler(req, res)
        await res.waitForEnd()

        const gzBuf = res.getRawBody()
        expect(res.status).toHaveBeenCalledWith(200)
        expect(res.headers["content-encoding"]).toBe("gzip")
        expect(res.headers["vary"]).toContain("Accept-Encoding")
        expect(res.headers["content-length"]).toBe(gzBuf.length)

        // Verify valid 10-byte RFC 1952 header with no optional FEXTRA/FNAME/FCOMMENT/FHCRC flags
        expect(gzBuf[0]).toBe(0x1f)
        expect(gzBuf[1]).toBe(0x8b)
        expect(gzBuf[2]).toBe(0x08)
        expect(gzBuf[3]).toBe(0x00)

        // Regression guard: ensure exactly ONE gzip member (10-byte header + deflate + 8-byte trailer
        // consumes the entire payload — Chromium's GzipSourceStream stops at the first Z_STREAM_END).
        const deflatePayload = gzBuf.subarray(10, gzBuf.length - 8)
        const inflated = (zlib.inflateRawSync as any)(deflatePayload, { info: true }) as {
            buffer: Buffer
            engine: { bytesWritten: number }
        }
        expect(inflated.engine.bytesWritten).toBe(deflatePayload.length)
        const html = inflated.buffer.toString("utf8")
        expect(html).toBe(res.getHtml())
        expect(gzBuf.readUInt32LE(gzBuf.length - 4)).toBe(inflated.buffer.length >>> 0)
        expect(html).toContain("<!DOCTYPE html>")
        expect(html).toContain('<meta charSet="utf-8"/>')
        expect(html).toContain(`<style>${LARGE_CSS}</style>`)
        expect(html).toContain("</head><body>")
        expect(html).toContain('<div id="app">')
        expect(html).toContain("window.__INITIAL_STATE__")
        expect(html).toContain("window.__ROUTER_INITIAL_DATA__")
        expect(html).toContain("window.__CATALYST_IS_BOT__=false;")
        expect(html).toContain("window.__SSR_RENDERED_COMPONENTS__=new Set(")
    })

    it("stamps unique per-request CSP nonces with gzip enabled (never on <style>)", async () => {
        process.env = { ...process.env, CSP_NONCE_ENABLE: true as any }
        vi.doMock(TEMPLATE_DOC, () => ({ default: undefined }))
        const { default: handler } = await import("../../src/server/renderer/handler.jsx")

        const r1 = makeReqRes("/", { "accept-encoding": "gzip" })
        const r2 = makeReqRes("/", { "accept-encoding": "gzip" })
        await handler(r1.req, r1.res)
        await handler(r2.req, r2.res)
        await Promise.all([r1.res.waitForEnd(), r2.res.waitForEnd()])

        const n1 = r1.res.locals.cspNonce
        const n2 = r2.res.locals.cspNonce
        expect(n1).toBeTruthy()
        expect(n2).toBeTruthy()
        expect(n1).not.toBe(n2)

        for (const [res, nonce] of [
            [r1.res, n1],
            [r2.res, n2],
        ] as const) {
            expect(res.headers["content-encoding"]).toBe("gzip")
            const html = res.getHtml()
            const scripts = html.match(/<script\b[^>]*>/gi) || []
            expect(scripts.length).toBeGreaterThan(0)
            for (const tag of scripts) expect(tag).toContain(`nonce="${nonce}"`)
            const preloads = html.match(/<link rel="modulepreload"[^>]*>/g) || []
            expect(preloads.length).toBeGreaterThan(0)
            for (const tag of preloads) expect(tag).toContain(`nonce="${nonce}"`)
            expect(html).not.toMatch(/<style[^>]*nonce=/)
        }
    })

    it("supports CustomDocument wrapping Head/Body with extra children and dynamic lang without leaking", async () => {
        const { Head } = await import("../../src/server/renderer/document/Head.jsx")
        const { Body } = await import("../../src/server/renderer/document/Body.jsx")
        vi.doMock(TEMPLATE_DOC, () => ({
            default: (props: any) =>
                React.createElement(
                    "html",
                    { lang: props.req.query.lang || "en" },
                    React.createElement(
                        Head,
                        props,
                        React.createElement("link", {
                            rel: "preconnect",
                            href: "https://fonts.googleapis.com",
                        })
                    ),
                    React.createElement(Body, props)
                ),
        }))

        const { default: handler } = await import("../../src/server/renderer/handler.jsx")
        const a = makeReqRes("/?lang=hi", { "accept-encoding": "gzip" })
        const b = makeReqRes("/?lang=en", { "accept-encoding": "gzip" })
        await handler(a.req, a.res)
        await a.res.waitForEnd()
        await handler(b.req, b.res)
        await b.res.waitForEnd()

        const htmlA = a.res.getHtml()
        const htmlB = b.res.getHtml()
        expect(htmlA).toContain('<html lang="hi">')
        expect(htmlA).toContain("fonts.googleapis.com")
        expect(htmlB).toContain('<html lang="en">')
        expect(htmlB).not.toContain('<html lang="hi">')
    })

    it("falls back to renderToPipeableStream when a Suspense boundary suspends", async () => {
        vi.doMock(TEMPLATE_DOC, () => ({ default: undefined }))
        const AsyncResolved = lazy(
            () =>
                new Promise<{ default: React.ComponentType }>((resolve) => {
                    setTimeout(
                        () => resolve({ default: () => React.createElement("span", null, "resolved-async") }),
                        10
                    )
                })
        )
        const SuspendedPage: any = () =>
            React.createElement(
                "div",
                null,
                React.createElement("p", null, "shell-visible"),
                React.createElement(
                    Suspense,
                    { fallback: React.createElement("span", null, "suspense-fb") },
                    React.createElement(AsyncResolved)
                )
            )
        SuspendedPage.__cacheKey = "src/js/routes/HomePage"
        vi.doMock(ROUTES_INDEX, () => ({
            default: [{ path: "/suspended", component: SuspendedPage }],
        }))

        const { default: handler } = await import("../../src/server/renderer/handler.jsx")
        const { req, res } = makeReqRes("/suspended")
        await handler(req, res)
        await res.waitForEnd()

        const html = res.getHtml()
        expect(html).toContain("shell-visible")
        expect(html).toContain("resolved-async")
    })

    it("serves pre-compressed brotli, gzip, and identity from staticPageCache", async () => {
        vi.doMock(TEMPLATE_DOC, () => ({ default: undefined }))
        const BigStaticPage: any = () =>
            React.createElement("div", null, "static-content-".repeat(120))
        BigStaticPage.renderMode = "static"
        BigStaticPage.__cacheKey = "src/js/routes/HomePage"
        vi.doMock(ROUTES_INDEX, () => ({
            default: [{ path: "/static", component: BigStaticPage }],
        }))
        const { default: handler } = await import("../../src/server/renderer/handler.jsx")

        // First request warms cache (static-cache-miss)
        const miss = makeReqRes("/static")
        await handler(miss.req, miss.res)
        await miss.res.waitForEnd()
        expect(miss.res.headers["x-rendering-mode"]).toBe("static-cache-miss")
        const expectedHtml = miss.res.getHtml()

        // Hit with brotli
        const brHit = makeReqRes("/static", { "accept-encoding": "gzip, deflate, br" })
        await handler(brHit.req, brHit.res)
        await brHit.res.waitForEnd()
        expect(brHit.res.headers["x-rendering-mode"]).toBe("static-cache-hit")
        expect(brHit.res.headers["content-encoding"]).toBe("br")
        expect(brHit.res.getHtml()).toBe(expectedHtml)

        // Hit with gzip only
        const gzHit = makeReqRes("/static", { "accept-encoding": "gzip" })
        await handler(gzHit.req, gzHit.res)
        await gzHit.res.waitForEnd()
        expect(gzHit.res.headers["x-rendering-mode"]).toBe("static-cache-hit")
        expect(gzHit.res.headers["content-encoding"]).toBe("gzip")
        expect(gzHit.res.getHtml()).toBe(expectedHtml)

        // Hit with no accept-encoding
        const plainHit = makeReqRes("/static")
        await handler(plainHit.req, plainHit.res)
        await plainHit.res.waitForEnd()
        expect(plainHit.res.headers["x-rendering-mode"]).toBe("static-cache-hit")
        expect(plainHit.res.headers["content-encoding"]).toBeUndefined()
        expect(plainHit.res.getHtml()).toBe(expectedHtml)
    })

    it("generateRouteKey matches sanitizeHtml byte-for-byte across safe, legacy-entity, and XSS inputs", () => {
        const cases: [string, string][] = [
            ["/breed/labrador", ""],
            ["/product/a b", "?a=1&b=2"],
            ["/page", "?q=a%20b&tag=x+y&tag=z"],
            ["/page", "?a=1&copy=1&reg=in&not=0&para=2&prod=3&curren=4&shy=1&sect=2&amp=1"],
            ["/page", "?x=1&amp;y=2"],
            ["/page", '?x="hello"&y=\'world\''],
            ["/page", '?lang="></script><script>alert(1)</script>'],
            ["/path/<img src=x onerror=alert(1)>", ""],
            ["/foo", "?a=1>2&b=3"],
            ["/page", "?a=1&&#x3c;script&#x3e;"],
        ]
        for (const [pathname, search] of cases) {
            const key = generateRouteKey({ pathname, pathnameBase: pathname, params: {}, route: {} } as any, search)
            expect(key).toBe(`${sanitizeHtml(pathname)}${sanitizeHtml(search)}`)
        }
    })

    it("mounts production renderer with app.use('*') to preserve Express req.baseUrl and req.path", async () => {
        const expressServerPath = path.resolve(__dirname, "../../src/server/expressServer.ts")
        const source = fs.readFileSync(expressServerPath, "utf8")
        expect(source).toMatch(/if \(isProduction\) \{[\s\S]*?app\.use\("\*",\s*\(req:/)

        const { default: express } = await import("express")
        const targetPath = "/labs/test/cbc-complete-blood-count-1717"

        const checkApp = (mount: (app: any, handler: any) => void) =>
            new Promise<{ baseUrl: string; path: string }>((resolve, reject) => {
                const app = express()
                mount(app, (req: any, res: any) => {
                    resolve({ baseUrl: req.baseUrl, path: req.path })
                    res.end("ok")
                })
                const req: any = {
                    method: "GET",
                    url: targetPath,
                    originalUrl: targetPath,
                    headers: { host: "localhost" },
                    socket: {},
                    connection: {},
                }
                const res: any = new Writable({
                    write(_chunk, _enc, cb) {
                        cb()
                    },
                })
                res.statusCode = 200
                res.setHeader = () => res
                res.getHeader = () => undefined
                res.removeHeader = () => res
                app.handle(req, res, (err: any) => {
                    if (err) reject(err)
                    else reject(new Error("Express did not match route"))
                })
            })

        const wildcard = await checkApp((app, h) => app.use("*", h))
        expect(wildcard).toEqual({ baseUrl: targetPath, path: "/" })

        const bare = await checkApp((app, h) => app.use(h))
        expect(bare.baseUrl).toBe("")
    })

    it("recovers onto the sync fast path after a cold split() Suspense fallback on request #1", async () => {
        vi.doMock(TEMPLATE_DOC, () => ({ default: undefined }))
        let resolved = false
        const ColdSplitPage: any = () => {
            if (!resolved) {
                return React.createElement(
                    Suspense,
                    { fallback: React.createElement("span", null, "loading") },
                    React.createElement(
                        lazy(
                            () =>
                                new Promise<{ default: React.ComponentType }>((resolve) => {
                                    setTimeout(() => {
                                        resolved = true
                                        resolve({
                                            default: () => React.createElement("div", null, "warm-split-content".repeat(60)),
                                        })
                                    }, 10)
                                })
                        )
                    )
                )
            }
            return React.createElement("div", null, "warm-split-content".repeat(60))
        }
        ColdSplitPage.__cacheKey = "src/js/routes/HomePage"
        vi.doMock(ROUTES_INDEX, () => ({
            default: [{ path: "/cold-split", component: ColdSplitPage }],
        }))

        const { default: handler } = await import("../../src/server/renderer/handler.jsx")

        // Request #1 suspends during renderToString and falls back to streaming
        const r1 = makeReqRes("/cold-split", { "accept-encoding": "gzip" })
        await handler(r1.req, r1.res)
        await r1.res.waitForEnd()
        expect(r1.res.getHtml()).toContain("warm-split-content")
        expect(resolved).toBe(true)

        // Request #2+ must NOT be permanently banned from the sync fast path
        const r2 = makeReqRes("/cold-split", { "accept-encoding": "gzip" })
        await handler(r2.req, r2.res)
        await r2.res.waitForEnd()
        expect(r2.res.headers["content-encoding"]).toBe("gzip")
        expect(r2.res.headers["content-length"]).toBeDefined()
        const raw = r2.res.getRawBody()
        const deflatePayload = raw.subarray(10, raw.length - 8)
        const inflated = (zlib.inflateRawSync as any)(deflatePayload, { info: true }) as {
            buffer: Buffer
            engine: { bytesWritten: number }
        }
        expect(inflated.engine.bytesWritten).toBe(deflatePayload.length)
        expect(r2.res.getHtml()).toContain("warm-split-content")
    })

    it("calls an exotic CustomDocument exactly once per request on Fast Path B", async () => {
        const { Head } = await import("../../src/server/renderer/document/Head.jsx")
        const { Body } = await import("../../src/server/renderer/document/Body.jsx")
        let docCalls = 0
        const ExtraHead = () => React.createElement("meta", { name: "custom-exotic", content: "yes" })

        vi.doMock(TEMPLATE_DOC, () => ({
            default: (props: any) => {
                docCalls += 1
                return React.createElement(
                    "html",
                    { lang: "en" },
                    React.createElement(Head, props, React.createElement(ExtraHead)),
                    React.createElement(Body, props)
                )
            },
        }))

        const { default: handler } = await import("../../src/server/renderer/handler.jsx")

        // Request #1 (mode unknown -> fast-b probe)
        const r1 = makeReqRes("/", { "accept-encoding": "gzip" })
        await handler(r1.req, r1.res)
        await r1.res.waitForEnd()
        expect(docCalls).toBe(1)
        expect(r1.res.headers["content-encoding"]).toBe("gzip")
        expect(r1.res.headers["content-length"]).toBeDefined()
        expect(r1.res.getHtml()).toContain('name="custom-exotic" content="yes"')

        // Request #2 (cached mode fast-b)
        const r2 = makeReqRes("/", { "accept-encoding": "gzip" })
        await handler(r2.req, r2.res)
        await r2.res.waitForEnd()
        expect(docCalls).toBe(2)
        expect(r2.res.headers["content-encoding"]).toBe("gzip")
        expect(r2.res.headers["content-length"]).toBeDefined()
        const raw = r2.res.getRawBody()
        const deflatePayload = raw.subarray(10, raw.length - 8)
        const inflated = (zlib.inflateRawSync as any)(deflatePayload, { info: true }) as {
            buffer: Buffer
            engine: { bytesWritten: number }
        }
        expect(inflated.engine.bytesWritten).toBe(deflatePayload.length)
        expect(r2.res.getHtml()).toContain('name="custom-exotic" content="yes"')
    })

    it("offloads large (>= 32 KB) gzip responses to async libuv pool as single-member RFC 1952 gzip", async () => {
        vi.doMock(TEMPLATE_DOC, () => ({ default: undefined }))
        const BigPayloadPage: any = () =>
            React.createElement("div", null, "large-ssr-payload-chunk-".repeat(2000))
        BigPayloadPage.__cacheKey = "src/js/routes/HomePage"
        vi.doMock(ROUTES_INDEX, () => ({
            default: [{ path: "/big", component: BigPayloadPage }],
        }))

        const { default: handler } = await import("../../src/server/renderer/handler.jsx")
        const { req, res } = makeReqRes("/big", { "accept-encoding": "gzip" })
        await handler(req, res)
        await res.waitForEnd()

        const gzBuf = res.getRawBody()
        expect(res.headers["content-encoding"]).toBe("gzip")
        expect(res.headers["vary"]).toContain("Accept-Encoding")
        expect(res.headers["content-length"]).toBe(gzBuf.length)

        // Verify valid single-member RFC 1952 gzip (Chromium-safe)
        expect(gzBuf[0]).toBe(0x1f)
        expect(gzBuf[1]).toBe(0x8b)
        const deflatePayload = gzBuf.subarray(10, gzBuf.length - 8)
        const inflated = (zlib.inflateRawSync as any)(deflatePayload, { info: true }) as {
            buffer: Buffer
            engine: { bytesWritten: number }
        }
        expect(inflated.engine.bytesWritten).toBe(deflatePayload.length)
        const html = inflated.buffer.toString("utf8")
        expect(html.length).toBeGreaterThan(32 * 1024)
        expect(html).toBe(res.getHtml())
        expect(html).toContain("large-ssr-payload-chunk-")
    })
})
