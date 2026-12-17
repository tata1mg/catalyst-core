import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
    generateCssLinkStrings,
    generateCustomLinkHeader,
    generateLinkHeader,
    generateInlinedCssMarkerElements,
    generateInlinedCssMarkerStrings,
    generateModulePreloadLinkElements,
    generateScriptElements,
    generateScriptStrings,
    getCachedDeferredCssPathsForRoute,
    getDeferredPreloadScriptUrls,
    getDeferredRouteKey,
    readCssFromDisk,
    registerDeferredAssetsForRoute,
} from "../../src/server/renderer/extract.js"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

// Pure asset-string / deferred-route-registry helpers pulled in by
// handler.jsx and _renderMarkUp (#348 coverage). The registry lives on
// process.deferredAssetsByRoute (module-level Map) — cleared between
// tests so cases don't leak.

beforeEach(() => {
    ;(process as any).deferredAssetsByRoute = new Map()
})
afterEach(() => {
    ;(process as any).deferredAssetsByRoute = new Map()
})

describe("getDeferredRouteKey", () => {
    it("returns the last matched route's path", () => {
        const matches = [{ route: { path: "/" } }, { route: { path: "/product/:id" } }]
        expect(getDeferredRouteKey({}, matches)).toBe("/product/:id")
    })
    it("returns null for no matches", () => {
        expect(getDeferredRouteKey({}, [])).toBeNull()
        expect(getDeferredRouteKey({})).toBeNull()
    })
})

describe("registerDeferredAssetsForRoute / getCachedDeferredCssPathsForRoute", () => {
    it("records new CSS paths once and reports only the not-yet-seen ones", () => {
        const first = registerDeferredAssetsForRoute("/r", { css: ["a.css", "b.css"] } as any)
        expect(first.newCssPaths).toEqual(["a.css", "b.css"])

        const second = registerDeferredAssetsForRoute("/r", { css: ["b.css", "c.css"] } as any)
        expect(second.newCssPaths).toEqual(["c.css"])

        expect(getCachedDeferredCssPathsForRoute("/r").sort()).toEqual(["a.css", "b.css", "c.css"])
    })

    it("skips JS URLs for bot requests but still records CSS", () => {
        registerDeferredAssetsForRoute("/r", { css: ["x.css"], js: ["x.js"] } as any, true)
        expect(getCachedDeferredCssPathsForRoute("/r")).toEqual(["x.css"])
        expect(getDeferredPreloadScriptUrls("/r")).toEqual([])
    })

    it("records JS URLs for non-bot requests", () => {
        registerDeferredAssetsForRoute("/r", { js: ["a.js", "b.js"] } as any, false)
        expect(getDeferredPreloadScriptUrls("/r").sort()).toEqual(["a.js", "b.js"])
    })

    it("no-ops for a falsy routeKey", () => {
        expect(registerDeferredAssetsForRoute(null, { css: ["a.css"] } as any)).toEqual({ newCssPaths: [] })
        expect(getCachedDeferredCssPathsForRoute(null)).toEqual([])
    })

    it("skips falsy entries in the css list", () => {
        const { newCssPaths } = registerDeferredAssetsForRoute("/r", {
            css: ["a.css", "", null, "b.css"],
        } as any)
        expect(newCssPaths).toEqual(["a.css", "b.css"])
    })
})

describe("getDeferredPreloadScriptUrls", () => {
    it("excludes URLs already loaded as critical scripts", () => {
        registerDeferredAssetsForRoute("/r", { js: ["keep.js", "crit.js"] } as any, false)
        expect(getDeferredPreloadScriptUrls("/r", ["crit.js"])).toEqual(["keep.js"])
    })
    it("returns [] when the route has no record", () => {
        expect(getDeferredPreloadScriptUrls("/never")).toEqual([])
    })
})

describe("HTML / React element generators", () => {
    it("generateScriptElements dedupes and emits module <script> elements", () => {
        const els = generateScriptElements(["a.js", "a.js", "b.js"])
        expect(els).toHaveLength(2)
        expect(els[0].props).toMatchObject({ type: "module", src: "a.js" })
    })

    it("generateModulePreloadLinkElements dedupes and honors the key prefix", () => {
        const els = generateModulePreloadLinkElements(["a.js", "a.js"], "crit")
        expect(els).toHaveLength(1)
        expect(els[0].key).toBe("crit-0")
        expect(els[0].props).toMatchObject({ rel: "modulepreload", href: "a.js" })
    })

    it("generateCssLinkStrings builds deduped <link rel=stylesheet> strings", () => {
        expect(generateCssLinkStrings(["a.css", "a.css", "b.css"])).toBe(
            '<link rel="stylesheet" href="a.css"><link rel="stylesheet" href="b.css">'
        )
    })

    it("generateScriptStrings builds deduped module <script> strings", () => {
        expect(generateScriptStrings(["a.js", "a.js"])).toBe('<script type="module" src="a.js"></script>')
    })
})

describe("script integrity (SRI) from the integrity manifest", () => {
    const hash = "sha384-YxXJh6SJ9O4vCdR2fb9/lg26CbNfX98m5EldbvHRax5/NZz0AQ0ZED7fat7rrdCp"
    const integrityManifest = {
        "https://cdn.test/a.js": hash,
        "https://cdn.test/bad.js": 'x" onload="alert(1)',
    }

    it("adds integrity and crossOrigin to script elements with an entry, and leaves the rest unchanged", () => {
        const els = generateScriptElements(
            ["https://cdn.test/a.js", "https://cdn.test/b.js"],
            "n1",
            integrityManifest
        )
        expect(els[0].props).toMatchObject({ integrity: hash, crossOrigin: "anonymous", nonce: "n1" })
        expect(els[1].props).not.toHaveProperty("integrity")
        expect(els[1].props).not.toHaveProperty("crossOrigin")
    })

    it("adds integrity and crossOrigin to modulepreload links", () => {
        const els = generateModulePreloadLinkElements(
            ["https://cdn.test/a.js"],
            "crit",
            undefined,
            integrityManifest
        )
        expect(els[0].props).toMatchObject({ integrity: hash, crossOrigin: "anonymous" })
    })

    it("adds integrity and crossorigin to deferred script strings", () => {
        expect(generateScriptStrings(["https://cdn.test/a.js"], "n1", integrityManifest)).toBe(
            `<script type="module" nonce="n1" integrity="${hash}" crossorigin="anonymous" src="https://cdn.test/a.js"></script>`
        )
    })

    it("ignores an entry whose value is not a valid hash", () => {
        expect(generateScriptStrings(["https://cdn.test/bad.js"], undefined, integrityManifest)).toBe(
            '<script type="module" src="https://cdn.test/bad.js"></script>'
        )
        expect(
            generateScriptElements(["https://cdn.test/bad.js"], undefined, integrityManifest)[0].props
        ).not.toHaveProperty("integrity")
    })
})

describe("readCssFromDisk", () => {
    it("returns an empty string when given no paths", () => {
        expect(readCssFromDisk([], "/whatever")).toBe("")
    })

    it("returns an empty string (not a throw) when the CSS files do not exist on disk", () => {
        const out = readCssFromDisk(["does-not-exist.css"], "/tmp/nonexistent-build-dir")
        expect(out).toBe("")
    })

    it("skips http(s)-prefixed and duplicate asset entries", () => {
        // http-prefixed -> not read from disk; duplicate -> read once.
        const out = readCssFromDisk(
            ["https://cdn.example.com/x.css", "dup.css", "dup.css", ""],
            "/tmp/nonexistent-build-dir"
        )
        expect(out).toBe("")
    })
})

describe("Early Hints Link header values", () => {
    it("generateLinkHeader preloads each JS URL once, in CORS mode, with an optional priority", () => {
        expect(generateLinkHeader(["/a.js", "/a.js", "/b.js"], "high")).toEqual([
            "</a.js>; rel=preload; as=script; crossorigin; fetchpriority=high",
            "</b.js>; rel=preload; as=script; crossorigin; fetchpriority=high",
        ])
        expect(generateLinkHeader(["/c.js"])).toEqual(["</c.js>; rel=preload; as=script; crossorigin"])
    })

    it("generateCustomLinkHeader formats preconnect/preload entries and drops anything else", () => {
        expect(
            generateCustomLinkHeader([
                { url: "https://api.example.com", rel: "preconnect" },
                {
                    url: "/font.woff2",
                    rel: "preload",
                    as: "font",
                    type: "font/woff2",
                    crossorigin: true,
                    fetchPriority: "low",
                },
                { url: "/x.css", rel: "stylesheet" } as any,
                { rel: "preload" } as any,
            ])
        ).toEqual([
            "<https://api.example.com>; rel=preconnect",
            '</font.woff2>; rel=preload; as=font; type="font/woff2"; crossorigin; fetchpriority=low',
        ])
    })

    it("generateCustomLinkHeader skips entries that are not visible ASCII or would break the syntax", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
        expect(
            generateCustomLinkHeader([
                { url: "https://cdn.example.com/बैनर.webp", rel: "preload", as: "image" },
                { url: "https://cdn.example.com/a\r\nX: y", rel: "preload", as: "image" },
                { url: "https://cdn.example.com/a b.webp", rel: "preload", as: "image" },
                { url: "https://cdn.example.com/a>.webp", rel: "preload", as: "image" },
                { url: "/font.woff2", rel: "preload", as: "font", type: 'font/woff2"' },
                { url: "/ok.webp", rel: "preload", as: "image" },
            ])
        ).toEqual(["</ok.webp>; rel=preload; as=image"])
        expect(warn).toHaveBeenCalledTimes(5)
        warn.mockRestore()
    })
})

describe("inlined CSS markers", () => {
    let dir: string
    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-css-"))
        fs.writeFileSync(path.join(dir, "a.css"), ".a{}")
        fs.writeFileSync(path.join(dir, "b.css"), ".b{}")
        fs.writeFileSync(path.join(dir, "empty.css"), "")
        ;(process as any).cssFileCache = {}
    })
    afterEach(() => {
        fs.rmSync(dir, { recursive: true, force: true })
        ;(process as any).cssFileCache = {}
    })

    it("readCssFromDisk records each path it inlined once, and skips missing, empty, remote and duplicate ones", () => {
        const inlined: string[] = []
        const out = readCssFromDisk(
            ["a.css", "missing.css", "a.css", "empty.css", "https://cdn.example.com/x.css", "b.css"],
            dir,
            inlined
        )
        expect(out).toBe(".a{}\n.b{}")
        expect(inlined).toEqual(["a.css", "b.css"])
    })

    it("readCssFromDisk records cached paths on later calls too", () => {
        readCssFromDisk(["a.css"], dir)
        const inlined: string[] = []
        readCssFromDisk(["a.css"], dir, inlined)
        expect(inlined).toEqual(["a.css"])
    })

    it("element and string markers are disabled stylesheet links with an unsupported type, deduped", () => {
        const urls = ["https://cdn/x.css", "https://cdn/x.css", "https://cdn/y.css"]
        const elements = generateInlinedCssMarkerElements(urls)
        expect(elements).toHaveLength(2)
        expect(elements[0].props).toMatchObject({
            rel: "stylesheet",
            type: "text/x-inlined",
            href: "https://cdn/x.css",
            disabled: true,
            "data-inlined": "",
        })
        expect(generateInlinedCssMarkerStrings(urls)).toBe(
            '<link rel="stylesheet" type="text/x-inlined" href="https://cdn/x.css" disabled data-inlined>' +
                '<link rel="stylesheet" type="text/x-inlined" href="https://cdn/y.css" disabled data-inlined>'
        )
    })

    it("string markers escape the href", () => {
        expect(generateInlinedCssMarkerStrings(['a"><script>&.css'])).toContain(
            'href="a&quot;&gt;&lt;script&gt;&amp;.css"'
        )
    })
})
