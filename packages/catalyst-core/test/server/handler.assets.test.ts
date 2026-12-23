import { validateHeaderValue } from "node:http"
import { Writable } from "node:stream"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// SSR handler — manifest → chunk → markup coverage (#348 follow-up).
//
// handler.test.ts proves the request lifecycle (200 / 404 / fetcher status,
// stream completion, error propagation) but runs with:
//   - the fixture's CustomDocument always present, so handler.jsx:242 always
//     short-circuits and the built-in Head/Body never render; and
//   - NODE_ENV unset, so manifestCache returns null and _collectAssets
//     builds a ChunkExtractor over {} / {} — every asset path executes with
//     empty inputs and asserts nothing.
//
// This file drives the other side: no CustomDocument (built-in document),
// a populated fake manifest so preloadRouteCss / addComponent resolve real
// chunks, real CSS files on disk so readCssFromDisk returns content, and a
// bot UA so the !isBot gates in Head.jsx / registerDeferredAssetsForRoute
// are exercised end-to-end in a rendered response.
//
// Deliberately NOT here: real split() + lazy + Suspense streaming (that is
// Split.server.test.jsx, #454) and browser behavior (Playwright, #412).
// The fixture WidgetPage self-registers with global.__CHUNK_EXTRACTOR__ the
// exact way Split.jsx:53-54 does on the server, so the deferred-asset
// plumbing downstream of that call is covered without pulling the whole
// split() machinery in.

const TEMPLATE_DOC = "@catalyst/template/server/document"
const MANIFEST_CACHE = "../../src/server/manifestCache.js"
const HOOKS = "@catalyst/template/server/index.js"

// Fake build manifest. HomePage's __cacheKey → a critical chunk with CSS;
// WIDGET_CACHE_KEY → a deferred chunk with its own CSS (registered during
// render via addComponent). `file` has no leading "assets/" — the emitted
// URL is PUBLIC_STATIC_ASSET_URL + PUBLIC_STATIC_ASSET_PATH + file.
const FAKE_MANIFEST = {
    "src/js/routes/HomePage": { file: "home.abc123.js", css: ["home.abc123.css"] },
    "src/js/components/Widget": { file: "widget.def456.js", css: ["widget.def456.css"] },
}

function mockManifest(integrityManifest: Record<string, unknown> = {}) {
    vi.doMock(MANIFEST_CACHE, () => ({
        getManifest: () => FAKE_MANIFEST,
        getAssetManifest: () => ({ ssrTrue: {}, ssrFalse: {}, essential: {} }),
        getIntegrityManifest: () => integrityManifest,
    }))
}

// Server hooks with overrides. Every name handler.jsx reads must be defined (as undefined if unused):
// vitest throws on reading an export a mock factory does not define.
const HOOK_NAMES = [
    "onRouteMatch",
    "onFetcherSuccess",
    "onFetcherError",
    "onAppServerSideSuccess",
    "onAppServerSideError",
    "onRenderError",
    "onRequestError",
    "getEarlyHintLinks",
]
function mockHooks(overrides: Record<string, unknown>) {
    const none = Object.fromEntries(HOOK_NAMES.map((name) => [name, undefined]))
    vi.doMock(HOOKS, () => ({ ...none, ...overrides }))
}

// A real Writable so renderToPipeableStream's Transform → res pipe works.
function makeReqRes(url = "/", userAgent = "test") {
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
    res.locals = {}
    res.append = vi.fn((k: string, v: string) => {
        // Throws ERR_INVALID_CHAR on the same values a real ServerResponse rejects.
        validateHeaderValue(k, v)
        res.headers[k] = res.headers[k] ? `${res.headers[k]}, ${v}` : v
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
        headers: { "user-agent": userAgent },
        get(name: string) {
            return this.headers[name.toLowerCase()]
        },
    }
    return { req, res }
}

let buildDir: string

beforeEach(() => {
    // A real build dir so readCssFromDisk (fs.readFileSync) returns content.
    // src_path + BUILD_OUTPUT_PATH is how handler.jsx:205 computes it.
    buildDir = fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-assets-"))
    fs.writeFileSync(path.join(buildDir, "home.abc123.css"), ".home{color:red}")
    fs.writeFileSync(path.join(buildDir, "widget.def456.css"), ".widget{color:blue}")

    process.env.src_path = path.dirname(buildDir)
    process.env.BUILD_OUTPUT_PATH = path.basename(buildDir)
    process.env.APPLICATION = "test"
    process.env.PUBLIC_STATIC_ASSET_URL = "http://localhost"
    process.env.PUBLIC_STATIC_ASSET_PATH = "/assets/"
    vi.spyOn(console, "error").mockImplementation(() => {})
    vi.spyOn(console, "log").mockImplementation(() => {})
    vi.spyOn(console, "warn").mockImplementation(() => {})
})

afterEach(() => {
    vi.restoreAllMocks()
    vi.resetModules()
    vi.doUnmock(TEMPLATE_DOC)
    vi.doUnmock(MANIFEST_CACHE)
    vi.doUnmock(HOOKS)
    try {
        fs.rmSync(buildDir, { recursive: true, force: true })
    } catch {
        // best-effort cleanup
    }
    // ChunkExtractor's constructor sets this and nothing clears it; a leak
    // would let one test's extractor catch the next test's addComponent.
    delete (global as any).__CHUNK_EXTRACTOR__
    // extract.js keeps its deferred-route cache and CSS-body cache on
    // `process` — reset so cross-request-cache tests start clean and the
    // first render of a route never sees a prior run's deferred paths.
    delete (process as any).deferredAssetsByRoute
    delete (process as any).cssFileCache
})

describe("SSR handler — built-in document (no CustomDocument)", () => {
    it("renders the built-in Head/Body when the app exports no CustomDocument", async () => {
        vi.doMock(TEMPLATE_DOC, () => ({ default: undefined }))
        mockManifest()

        const { default: handler } = await import("../../src/server/renderer/handler.jsx")
        const { req, res } = makeReqRes("/")

        await handler(req, res)
        await res.waitForEnd()

        const html = res.getHtml()
        // Built-in Head markers — never present when the fixture
        // CustomDocument (which renders <title>fixture</title> +
        // data-testid="doc-root") takes the branch.
        expect(html).toContain('<meta charSet="utf-8"')
        expect(html).toContain('<link rel="preconnect" href="http://localhost/assets/"')
        expect(html).not.toContain('data-testid="doc-root"')
        // Built-in Body marker.
        expect(html).toContain("window.__SAFE_AREA_INITIAL__")
        expect(res.isEnded()).toBe(true)
    })

    it("flags PREFLIGHT-021 and falls back to the built-in document when CustomDocument is not a function", async () => {
        vi.doMock(TEMPLATE_DOC, () => ({ default: { not: "a function" } }))
        mockManifest()

        const { default: handler } = await import("../../src/server/renderer/handler.jsx")
        const { req, res } = makeReqRes("/")

        await handler(req, res)
        await res.waitForEnd()

        // validateCustomDocument -> handleError -> console.log (default
        // output mode), not console.error.
        const logged = (console.log as any).mock.calls.flat().join("\n")
        expect(logged).toContain("PREFLIGHT-021")

        // Fallback actually happened: built-in Head rendered, fixture
        // CustomDocument did not.
        const html = res.getHtml()
        expect(html).toContain('<meta charSet="utf-8"')
        expect(html).not.toContain('data-testid="doc-root"')
    })
})

describe("SSR handler — critical asset collection", () => {
    it("resolves the matched route's chunk from the manifest: inlines its CSS and emits its module script + modulepreload in <head>", async () => {
        vi.doMock(TEMPLATE_DOC, () => ({ default: undefined }))
        mockManifest()

        const { default: handler } = await import("../../src/server/renderer/handler.jsx")
        const { req, res } = makeReqRes("/")

        await handler(req, res)
        await res.waitForEnd()

        const html = res.getHtml()
        const headEnd = html.indexOf("</head>")

        // Critical CSS inlined as <style> from disk.
        expect(html).toContain("<style>.home{color:red}</style>")
        expect(html.indexOf("<style>.home{color:red}</style>")).toBeLessThan(headEnd)

        // Critical JS as <script type="module"> + a modulepreload link, both
        // in <head>. URL = PUBLIC_STATIC_ASSET_URL + PUBLIC_STATIC_ASSET_PATH
        // + manifest file.
        const jsUrl = "http://localhost/assets/home.abc123.js"
        expect(html).toContain(`<script type="module" src="${jsUrl}">`)
        expect(html).toContain(`<link rel="modulepreload" href="${jsUrl}"`)
        expect(html.indexOf(`<script type="module" src="${jsUrl}">`)).toBeLessThan(headEnd)
    })

    it("suppresses module scripts and modulepreload links for a bot UA, but still inlines critical CSS", async () => {
        vi.doMock(TEMPLATE_DOC, () => ({ default: undefined }))
        mockManifest()

        const { default: handler } = await import("../../src/server/renderer/handler.jsx")
        const { req, res } = makeReqRes(
            "/",
            "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"
        )

        await handler(req, res)
        await res.waitForEnd()

        const html = res.getHtml()
        expect(html).toContain("window.__CATALYST_IS_BOT__=true")
        // CSS is not JS — bots still get it inlined (no FOUC).
        expect(html).toContain("<style>.home{color:red}</style>")
        // !isBot gates in Head.jsx (jsScripts, criticalPreloadLinks).
        expect(html).not.toContain('<script type="module" src="http://localhost/assets/home.abc123.js">')
        expect(html).not.toContain('rel="modulepreload"')
    })
})

describe("SSR handler — deferred assets discovered during render", () => {
    it("adds integrity and crossorigin to critical and deferred scripts listed in the integrity manifest", async () => {
        const homeUrl = "http://localhost/assets/home.abc123.js"
        const widgetUrl = "http://localhost/assets/widget.def456.js"
        const homeHash = "sha384-nrRBJlKm9Dvo5pXLPVhxDdZA1L+cmiRxZeD4vsLg5KD91ezcV2K4jNTgM1coLR63"
        const widgetHash = "sha384-YxXJh6SJ9O4vCdR2fb9/lg26CbNfX98m5EldbvHRax5/NZz0AQ0ZED7fat7rrdCp"
        vi.doMock(TEMPLATE_DOC, () => ({ default: undefined }))
        mockManifest({
            [homeUrl]: homeHash,
            [widgetUrl]: widgetHash,
        })

        const { default: handler } = await import("../../src/server/renderer/handler.jsx")

        // Critical script and its modulepreload link, rendered in <head>.
        const home = makeReqRes("/")
        await handler(home.req, home.res)
        await home.res.waitForEnd()
        const homeHtml = home.res.getHtml()
        const script = homeHtml.match(/<script type="module"[^>]*home\.abc123\.js[^>]*>/)?.[0] ?? ""
        const preload = homeHtml.match(/<link rel="modulepreload"[^>]*home\.abc123\.js[^>]*>/)?.[0] ?? ""
        for (const tag of [script, preload]) {
            expect(tag).toContain(`integrity="${homeHash}"`)
            expect(tag).toContain('crossorigin="anonymous"')
        }

        // Deferred script, streamed after the document.
        const widget = makeReqRes("/widget")
        await handler(widget.req, widget.res)
        await widget.res.waitForEnd()
        expect(widget.res.getHtml()).toContain(
            `<script type="module" integrity="${widgetHash}" crossorigin="anonymous" src="${widgetUrl}"></script>`
        )
    })

    it("serializes render-tracked component keys and flushes deferred CSS/JS after the document", async () => {
        vi.doMock(TEMPLATE_DOC, () => ({ default: undefined }))
        mockManifest()

        const { default: handler } = await import("../../src/server/renderer/handler.jsx")
        const { req, res } = makeReqRes("/widget")

        await handler(req, res)
        await res.waitForEnd()

        const html = res.getHtml()
        const htmlEnd = html.indexOf("</html>")

        // WidgetPage called chunkExtractor.addComponent(WIDGET_CACHE_KEY)
        // during render (the Split.jsx server path). getRenderedComponentKeys
        // now reflects it.
        expect(html).toContain('window.__SSR_RENDERED_COMPONENTS__=new Set(["src/js/components/Widget"])')

        // Deferred chunk's CSS is flushed as a post-</html> <style> on the
        // first visit (not yet route-cached), and its JS as a module script.
        const deferredStyleIdx = html.indexOf("<style>.widget{color:blue}</style>")
        expect(deferredStyleIdx).toBeGreaterThan(htmlEnd)
        // ...followed by a disabled marker link, so Vite's preload helper does not fetch it again.
        expect(html.slice(deferredStyleIdx)).toContain(
            '<link rel="stylesheet" type="text/x-inlined" href="http://localhost/assets/widget.def456.css" disabled data-inlined>'
        )
        expect(html).toContain(
            '<script type="module" src="http://localhost/assets/widget.def456.js"></script>'
        )
        expect(html.indexOf('src="http://localhost/assets/widget.def456.js"')).toBeGreaterThan(htmlEnd)
    })

    it("inlines previously-deferred CSS in <head> on the second visit to the same route", async () => {
        vi.doMock(TEMPLATE_DOC, () => ({ default: undefined }))
        mockManifest()

        const { default: handler } = await import("../../src/server/renderer/handler.jsx")

        // First visit — deferred CSS learned, flushed after </html>.
        const first = makeReqRes("/widget")
        await handler(first.req, first.res)
        await first.res.waitForEnd()
        const firstHtml = first.res.getHtml()
        expect(firstHtml.indexOf("<style>.widget{color:blue}</style>")).toBeGreaterThan(
            firstHtml.indexOf("</html>")
        )

        // Second visit — same route key. getCachedDeferredCssPathsForRoute
        // now returns widget.def456.css, so it is inlined in <head> via
        // deferredRouteInlineCss (Head.jsx:42) and NOT re-flushed after body
        // (registerDeferredAssetsForRoute reports it as already seen).
        const second = makeReqRes("/widget")
        await handler(second.req, second.res)
        await second.res.waitForEnd()
        const secondHtml = second.res.getHtml()

        const headEnd = secondHtml.indexOf("</head>")
        const htmlEnd = secondHtml.indexOf("</html>")
        const styleIdx = secondHtml.indexOf("<style>.widget{color:blue}</style>")
        expect(styleIdx).toBeGreaterThan(-1)
        expect(styleIdx).toBeLessThan(headEnd)
        const markerIdx = secondHtml.indexOf(
            'type="text/x-inlined" href="http://localhost/assets/widget.def456.css"'
        )
        expect(markerIdx).toBeGreaterThan(styleIdx)
        expect(markerIdx).toBeLessThan(headEnd)
        // No second post-body <style> for the same CSS.
        expect(secondHtml.indexOf("<style>.widget{color:blue}</style>", htmlEnd)).toBe(-1)

        // Warm-cache modulepreload for the deferred JS learned last visit
        // (getDeferredPreloadScriptUrls -> deferredPreloadLinks, Head.jsx:33).
        const preloadIdx = secondHtml.indexOf(
            '<link rel="modulepreload" href="http://localhost/assets/widget.def456.js"'
        )
        expect(preloadIdx).toBeGreaterThan(-1)
        expect(preloadIdx).toBeLessThan(headEnd)
    })

    it("does not flush deferred JS after the document for a bot UA", async () => {
        vi.doMock(TEMPLATE_DOC, () => ({ default: undefined }))
        mockManifest()

        const { default: handler } = await import("../../src/server/renderer/handler.jsx")
        const { req, res } = makeReqRes(
            "/widget",
            "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"
        )

        await handler(req, res)
        await res.waitForEnd()

        const html = res.getHtml()
        const htmlEnd = html.indexOf("</html>")
        // Deferred CSS still flushed (bots get styles); deferred JS is gated
        // behind !isBot in the tail flush (handler.jsx:312) and skipped in
        // registerDeferredAssetsForRoute.
        expect(html.indexOf("<style>.widget{color:blue}</style>")).toBeGreaterThan(htmlEnd)
        expect(html).not.toContain("widget.def456.js")
        expect(html).not.toContain("text/x-inlined")
    })
})

describe("SSR handler — CSP nonce (CSP_NONCE_ENABLE)", () => {
    let realEnv: NodeJS.ProcessEnv

    beforeEach(() => {
        realEnv = process.env
    })

    afterEach(() => {
        process.env = realEnv
    })

    async function renderWithNonce(url: string, presetNonce?: string) {
        // config.json booleans reach process.env as real booleans because
        // loadEnvironmentVariables reassigns process.env with a plain object
        // (assigning through the real process.env would coerce to "true").
        // The handler reads the flag at import time.
        process.env = { ...process.env, CSP_NONCE_ENABLE: true as any }
        vi.doMock(TEMPLATE_DOC, () => ({ default: undefined }))
        mockManifest()

        const { default: handler } = await import("../../src/server/renderer/handler.jsx")
        const { req, res } = makeReqRes(url)
        res.locals = presetNonce ? { cspNonce: presetNonce } : {}

        await handler(req, res)
        await res.waitForEnd()
        return { html: res.getHtml() as string, res }
    }

    it("stamps one per-request nonce on every script and modulepreload in the document, but not on <style>", async () => {
        const { html, res } = await renderWithNonce("/")

        const nonce = res.locals.cspNonce
        expect(nonce).toMatch(/^[A-Za-z0-9+/]+=*$/)

        const scripts = html.match(/<script\b[^>]*>/gi) || []
        expect(scripts.length).toBeGreaterThan(0)
        for (const tag of scripts) expect(tag).toContain(`nonce="${nonce}"`)

        const preloads = html.match(/<link rel="modulepreload"[^>]*>/g) || []
        expect(preloads.length).toBeGreaterThan(0)
        for (const tag of preloads) expect(tag).toContain(`nonce="${nonce}"`)

        expect(html).toContain("<style>.home{color:red}</style>")
        expect(html).not.toMatch(/<style[^>]*nonce=/)
    })

    it("reuses res.locals.cspNonce set by app middleware, including on the scripts flushed after the document", async () => {
        const { html, res } = await renderWithNonce("/widget", "app-nonce-123")

        expect(res.locals.cspNonce).toBe("app-nonce-123")
        const htmlEnd = html.indexOf("</html>")
        const tail = html.slice(htmlEnd)
        expect(tail).toContain('<script nonce="app-nonce-123">window.__CATALYST_IS_BOT__=false;</script>')
        expect(tail).toContain('<script nonce="app-nonce-123">window.__SSR_RENDERED_COMPONENTS__=')
        expect(tail).toContain(
            '<script type="module" nonce="app-nonce-123" src="http://localhost/assets/widget.def456.js"></script>'
        )
        expect(tail).toContain("<style>.widget{color:blue}</style>")
    })

    it("replaces an app-supplied nonce that could break out of the attribute", async () => {
        const { html, res } = await renderWithNonce("/widget", 'x"><script>alert(1)</script>')

        expect(res.locals.cspNonce).toMatch(/^[A-Za-z0-9+/]+=*$/)
        expect(html).not.toContain("alert(1)")
        expect(html).toContain(
            `<script nonce="${res.locals.cspNonce}">window.__CATALYST_IS_BOT__=false;</script>`
        )
    })

    it("renders no nonce attributes when the flag is off", async () => {
        vi.doMock(TEMPLATE_DOC, () => ({ default: undefined }))
        mockManifest()

        const { default: handler } = await import("../../src/server/renderer/handler.jsx")
        const { req, res } = makeReqRes("/widget")
        res.locals = {}

        await handler(req, res)
        await res.waitForEnd()

        expect(res.getHtml()).not.toContain("nonce=")
        expect(res.locals.cspNonce).toBeUndefined()
    })
})

describe("SSR handler — Early Hints Link header (CLOUDFLARE_EARLY_HINTS_ENABLE)", () => {
    // At runtime process.env is replaced by a plain object built from config.json, so booleans stay
    // booleans; the real process.env would turn `true` into "true".
    let realEnv: NodeJS.ProcessEnv
    beforeEach(() => {
        realEnv = process.env
        process.env = { ...realEnv }
    })
    afterEach(() => {
        process.env = realEnv
    })

    it("sends the route script and its static imports as a Link header; imports get no <script> of their own", async () => {
        ;(process.env as any).CLOUDFLARE_EARLY_HINTS_ENABLE = true
        process.env.EARLY_HINTS_LINKS = JSON.stringify([
            { url: "https://api.example.com", rel: "preconnect" },
        ])
        vi.doMock(TEMPLATE_DOC, () => ({ default: undefined }))
        vi.doMock(MANIFEST_CACHE, () => ({
            getManifest: () => ({
                ...FAKE_MANIFEST,
                "src/js/routes/HomePage": {
                    ...FAKE_MANIFEST["src/js/routes/HomePage"],
                    imports: ["_vendor.js"],
                },
                "_vendor.js": { file: "vendor.111.js" },
            }),
            getAssetManifest: () => ({ ssrTrue: {}, ssrFalse: {}, essential: {} }),
            getIntegrityManifest: () => ({}),
        }))

        const { default: handler } = await import("../../src/server/renderer/handler.jsx")
        const { req, res } = makeReqRes("/")

        await handler(req, res)
        await res.waitForEnd()

        const home = "http://localhost/assets/home.abc123.js"
        const vendor = "http://localhost/assets/vendor.111.js"
        expect(res.headers.link).toBe(
            [
                `<${home}>; rel=preload; as=script; crossorigin; fetchpriority=high`,
                "<https://api.example.com>; rel=preconnect",
                `<${vendor}>; rel=preload; as=script; crossorigin; fetchpriority=high`,
            ].join(", ")
        )
        const html = res.getHtml()
        expect(html).toContain(`<script type="module" src="${home}">`)
        // PRELOAD_STATIC_IMPORTS_ENABLE is off: the header hints the import, the HTML does not repeat it
        expect(html).not.toContain(`<link rel="modulepreload" href="${vendor}"`)
        expect(html).not.toContain(`<script type="module" src="${vendor}">`)
    })

    it("renders a modulepreload for each static import when PRELOAD_STATIC_IMPORTS_ENABLE is on", async () => {
        ;(process.env as any).PRELOAD_STATIC_IMPORTS_ENABLE = true
        vi.doMock(TEMPLATE_DOC, () => ({ default: undefined }))
        vi.doMock(MANIFEST_CACHE, () => ({
            getManifest: () => ({
                ...FAKE_MANIFEST,
                "src/js/routes/HomePage": {
                    ...FAKE_MANIFEST["src/js/routes/HomePage"],
                    imports: ["_vendor.js"],
                },
                "_vendor.js": { file: "vendor.111.js" },
            }),
            getAssetManifest: () => ({ ssrTrue: {}, ssrFalse: {}, essential: {} }),
            getIntegrityManifest: () => ({}),
        }))

        try {
            const { default: handler } = await import("../../src/server/renderer/handler.jsx")
            const { req, res } = makeReqRes("/")

            await handler(req, res)
            await res.waitForEnd()

            const vendor = "http://localhost/assets/vendor.111.js"
            const html = res.getHtml()
            expect(res.headers.link).toBeUndefined()
            expect(html).toContain(`<link rel="modulepreload" href="${vendor}"`)
            expect(html).not.toContain(`<script type="module" src="${vendor}">`)
        } finally {
            delete (process.env as any).PRELOAD_STATIC_IMPORTS_ENABLE
        }
    })

    it.each([
        ["a sync", (links: any) => () => links],
        ["an async", (links: any) => async () => links],
    ])("adds entries returned by %s getEarlyHintLinks hook", async (_label, makeHook) => {
        ;(process.env as any).CLOUDFLARE_EARLY_HINTS_ENABLE = true
        const hook = vi.fn(makeHook([{ url: "https://cdn.example.com", rel: "preconnect" }]))
        mockHooks({ getEarlyHintLinks: hook })
        vi.doMock(TEMPLATE_DOC, () => ({ default: undefined }))
        mockManifest()

        const { default: handler } = await import("../../src/server/renderer/handler.jsx")
        const { req, res } = makeReqRes("/")

        await handler(req, res)
        await res.waitForEnd()

        expect(hook).toHaveBeenCalledWith(expect.objectContaining({ req, res }))
        expect(res.headers.link).toBe(
            [
                "<http://localhost/assets/home.abc123.js>; rel=preload; as=script; crossorigin; fetchpriority=high",
                "<https://cdn.example.com>; rel=preconnect",
            ].join(", ")
        )
    })

    it("counts the header budget in UTF-8 bytes, not string length", async () => {
        ;(process.env as any).CLOUDFLARE_EARLY_HINTS_ENABLE = true
        const route =
            "<http://localhost/assets/home.abc123.js>; rel=preload; as=script; crossorigin; fetchpriority=high"
        // "é" is 1 UTF-16 code unit but 2 UTF-8 bytes; 20 of them make the entry 20 bytes longer on the
        // wire than its .length. Budget = exact .length of both entries, so only a byte count drops it.
        const vendor = `<http://localhost/assets/vendor.${"é".repeat(20)}.js>; rel=preload; as=script; crossorigin; fetchpriority=high`
        ;(process.env as any).EARLY_HINTS_MAX_LINK_BYTES = route.length + 2 + vendor.length
        vi.doMock(TEMPLATE_DOC, () => ({ default: undefined }))
        vi.doMock(MANIFEST_CACHE, () => ({
            getManifest: () => ({
                ...FAKE_MANIFEST,
                "src/js/routes/HomePage": {
                    ...FAKE_MANIFEST["src/js/routes/HomePage"],
                    imports: ["_vendor.js"],
                },
                "_vendor.js": { file: `vendor.${"é".repeat(20)}.js` },
            }),
            getAssetManifest: () => ({ ssrTrue: {}, ssrFalse: {}, essential: {} }),
            getIntegrityManifest: () => ({}),
        }))

        const { default: handler } = await import("../../src/server/renderer/handler.jsx")
        const { req, res } = makeReqRes("/")

        await handler(req, res)
        await res.waitForEnd()

        expect(res.headers.link).toBe(route)
    })

    it("skips app entries Node would reject in a header and still renders the page", async () => {
        ;(process.env as any).CLOUDFLARE_EARLY_HINTS_ENABLE = true
        process.env.EARLY_HINTS_LINKS = JSON.stringify([
            { url: "https://cdn.example.com/बैनर.webp", rel: "preload", as: "image" },
        ])
        mockHooks({
            getEarlyHintLinks: () => [
                { url: "https://cdn.example.com/a\r\nSet-Cookie: x=1", rel: "preload", as: "image" },
                { url: "https://api.example.com", rel: "preconnect" },
            ],
        })
        vi.doMock(TEMPLATE_DOC, () => ({ default: undefined }))
        mockManifest()

        const { default: handler } = await import("../../src/server/renderer/handler.jsx")
        const { req, res } = makeReqRes("/")

        await handler(req, res)
        await res.waitForEnd()

        expect(res.statusCode).toBe(200)
        expect(res.headers.link).toBe(
            [
                "<http://localhost/assets/home.abc123.js>; rel=preload; as=script; crossorigin; fetchpriority=high",
                "<https://api.example.com>; rel=preconnect",
            ].join(", ")
        )
        expect(res.getHtml()).toContain("<html")
    })

    it("renders the page without the header when Node rejects the Link value", async () => {
        ;(process.env as any).CLOUDFLARE_EARLY_HINTS_ENABLE = true
        vi.doMock(TEMPLATE_DOC, () => ({ default: undefined }))
        // Manifest file names are not filtered; one above U+00FF makes the whole value invalid.
        vi.doMock(MANIFEST_CACHE, () => ({
            getManifest: () => ({
                ...FAKE_MANIFEST,
                "src/js/routes/HomePage": { ...FAKE_MANIFEST["src/js/routes/HomePage"], file: "होम.js" },
            }),
            getAssetManifest: () => ({ ssrTrue: {}, ssrFalse: {}, essential: {} }),
            getIntegrityManifest: () => ({}),
        }))

        const { default: handler } = await import("../../src/server/renderer/handler.jsx")
        const { req, res } = makeReqRes("/")

        await handler(req, res)
        await res.waitForEnd()

        expect(res.append).toHaveBeenCalled()
        expect(res.statusCode).toBe(200)
        expect(res.headers.link).toBeUndefined()
        expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("Link header skipped"))
        expect(res.getHtml()).toContain("<html")
    })

    it.each([
        ["an array from config.json", [{ url: "https://api.example.com", rel: "preconnect" }], 4096, true],
        ["a JSON string that does not parse", "[{", 4096, false],
        ["a JSON value that is not an array", '{"url":"https://api.example.com"}', 4096, false],
        ["no byte budget (negative)", [{ url: "https://api.example.com", rel: "preconnect" }], -1, true],
    ])("reads EARLY_HINTS_LINKS given as %s", async (_label, links, budget, included) => {
        ;(process.env as any).CLOUDFLARE_EARLY_HINTS_ENABLE = true
        ;(process.env as any).EARLY_HINTS_LINKS = links
        ;(process.env as any).EARLY_HINTS_MAX_LINK_BYTES = budget
        vi.doMock(TEMPLATE_DOC, () => ({ default: undefined }))
        mockManifest()

        const { default: handler } = await import("../../src/server/renderer/handler.jsx")
        const { req, res } = makeReqRes("/")

        await handler(req, res)
        await res.waitForEnd()

        expect(res.headers.link).toContain("<http://localhost/assets/home.abc123.js>; rel=preload")
        expect(res.headers.link.includes("<https://api.example.com>; rel=preconnect")).toBe(included)
    })

    it("skips the rest of the request when the getEarlyHintLinks hook sends a response", async () => {
        ;(process.env as any).CLOUDFLARE_EARLY_HINTS_ENABLE = true
        const onAppServerSideSuccess = vi.fn()
        mockHooks({
            getEarlyHintLinks: async ({ res }: any) => {
                res.status(302).send()
                return []
            },
            onAppServerSideSuccess,
        })
        vi.doMock(TEMPLATE_DOC, () => ({ default: undefined }))
        mockManifest()

        const { default: handler } = await import("../../src/server/renderer/handler.jsx")
        const { req, res } = makeReqRes("/")

        await handler(req, res)

        expect(res.statusCode).toBe(302)
        expect(onAppServerSideSuccess).not.toHaveBeenCalled()
        expect(res.getHtml()).toBe("")
    })

    it("sends no Link header when the flag is off", async () => {
        vi.doMock(TEMPLATE_DOC, () => ({ default: undefined }))
        mockManifest()

        const { default: handler } = await import("../../src/server/renderer/handler.jsx")
        const { req, res } = makeReqRes("/")

        await handler(req, res)
        await res.waitForEnd()

        expect(res.headers.link).toBeUndefined()
        expect(res.append).not.toHaveBeenCalled()
    })

    it("gives each script entry the hash of its script tag when SCRIPT_INTEGRITY_ENABLE is on", async () => {
        ;(process.env as any).CLOUDFLARE_EARLY_HINTS_ENABLE = true
        vi.doMock(TEMPLATE_DOC, () => ({ default: undefined }))
        const home = "http://localhost/assets/home.abc123.js"
        const hash = "sha384-" + "A".repeat(64)
        mockManifest({ [home]: hash })

        const { default: handler } = await import("../../src/server/renderer/handler.jsx")
        const { req, res } = makeReqRes("/")
        await handler(req, res)
        await res.waitForEnd()

        // Chrome uses a preload for a script with `integrity` only when the preload has the same hash.
        expect(res.headers.link).toBe(
            `<${home}>; rel=preload; as=script; crossorigin; fetchpriority=high; integrity="${hash}"`
        )
        expect(res.getHtml()).toContain(`integrity="${hash}"`)
    })

    describe("on a real response", () => {
        // A real ServerResponse: the header is added when the response starts, whichever path writes it.
        const serve = async (handler: any) => {
            const express = (await import("express")).default
            const app = express()
            app.use((req: any, res: any) => handler(req, res))
            const server = await new Promise<any>((resolve) => {
                const s = app.listen(0, "127.0.0.1", () => resolve(s))
            })
            const base = `http://127.0.0.1:${server.address().port}`
            return { base, close: () => new Promise((resolve) => server.close(resolve)) }
        }
        const home =
            "<http://localhost/assets/home.abc123.js>; rel=preload; as=script; crossorigin; fetchpriority=high"

        it("adds the Link header to a 200 page", async () => {
            ;(process.env as any).CLOUDFLARE_EARLY_HINTS_ENABLE = true
            vi.doMock(TEMPLATE_DOC, () => ({ default: undefined }))
            mockManifest()
            const { default: handler } = await import("../../src/server/renderer/handler.jsx")
            const { base, close } = await serve(handler)
            try {
                const response = await fetch(`${base}/`)
                await response.text()
                expect(response.status).toBe(200)
                expect(response.headers.get("link")).toBe(home)
            } finally {
                await close()
            }
        })

        it("adds it to a page another path writes with res.end, and leaves it off a redirect", async () => {
            ;(process.env as any).CLOUDFLARE_EARLY_HINTS_ENABLE = true
            vi.doMock(TEMPLATE_DOC, () => ({ default: undefined }))
            mockManifest()
            const AppModule: any = await import("./fixtures/template/src/js/containers/App/index.jsx")
            vi.spyOn(AppModule.default, "serverSideFunction").mockImplementation(
                async ({ req, res }: any) => {
                    if (req.query.moved !== undefined) res.redirect(301, "/")
                    // e.g. a page replayed from a cache
                    else if (req.query.cached !== undefined) res.status(200).end("<html>cached</html>")
                }
            )
            const { default: handler } = await import("../../src/server/renderer/handler.jsx")
            const { base, close } = await serve(handler)
            try {
                const cached = await fetch(`${base}/?cached`)
                expect(await cached.text()).toBe("<html>cached</html>")
                expect(cached.headers.get("link")).toContain("home.abc123.js")
                const moved = await fetch(`${base}/?moved`, { redirect: "manual" })
                await moved.text()
                expect(moved.status).toBe(301)
                expect(moved.headers.get("link")).toBeNull()
            } finally {
                await close()
            }
        })
    })
})
