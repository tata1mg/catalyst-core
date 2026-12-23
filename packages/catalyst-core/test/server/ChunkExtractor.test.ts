import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { ChunkExtractor } from "../../src/server/renderer/ChunkExtractor.js"

// Asset bucketing used by handler.jsx's collectAssets / _renderMarkUp
// (#348 coverage). Critical = <head>, deferred = after </body>.

let savedUrl: string | undefined
let savedPath: string | undefined
beforeEach(() => {
    savedUrl = process.env.PUBLIC_STATIC_ASSET_URL
    savedPath = process.env.PUBLIC_STATIC_ASSET_PATH
    process.env.PUBLIC_STATIC_ASSET_URL = "https://cdn.example.com"
    process.env.PUBLIC_STATIC_ASSET_PATH = "/static/"
})
afterEach(() => {
    if (savedUrl === undefined) delete process.env.PUBLIC_STATIC_ASSET_URL
    else process.env.PUBLIC_STATIC_ASSET_URL = savedUrl
    if (savedPath === undefined) delete process.env.PUBLIC_STATIC_ASSET_PATH
    else process.env.PUBLIC_STATIC_ASSET_PATH = savedPath
})

describe("ChunkExtractor", () => {
    it("constructs with empty manifests and yields empty buckets", () => {
        const ce = new ChunkExtractor()
        expect(ce.getCriticalAssets()).toEqual({ js: [], scripts: [], css: [] })
        expect(ce.getDeferredAssets()).toEqual({ js: [], scripts: [], css: [] })
        expect(ce.getRenderedComponentKeys()).toEqual([])
    })

    it("loads essential entrypoints from assetManifest into the critical bucket as public URLs", () => {
        const ce = new ChunkExtractor({
            assetManifest: {
                essential: {
                    entry: { file: "assets/entry-abc.js", css: ["assets/entry-abc.css"] },
                },
            },
        })
        const critical = ce.getCriticalAssets()
        expect(critical.js).toEqual(["https://cdn.example.com/static/assets/entry-abc.js"])
        // CSS stays a relative path (read from disk later, not linked)
        expect(critical.css).toEqual(["assets/entry-abc.css"])
    })

    it("preloadRouteCss adds a matched route component's chunk to the critical bucket", () => {
        const ce = new ChunkExtractor({
            manifest: { "pages/Home": { file: "assets/home-xyz.js", css: ["assets/home-xyz.css"] } },
        })
        ce.preloadRouteCss([
            { route: { component: { __cacheKey: "pages/Home" } } },
            { route: {} }, // no component -> skipped, no throw
            null, // -> skipped
        ])
        const critical = ce.getCriticalAssets()
        expect(critical.js).toEqual(["https://cdn.example.com/static/assets/home-xyz.js"])
        expect(critical.css).toEqual(["assets/home-xyz.css"])
    })

    it("addComponent puts discovered chunks in the deferred bucket and tracks the key", () => {
        const ce = new ChunkExtractor({
            manifest: { "widgets/Cart": { file: "assets/cart-123.js", css: ["assets/cart-123.css"] } },
        })
        ce.addComponent("widgets/Cart")
        expect(ce.getRenderedComponentKeys()).toEqual(["widgets/Cart"])
        expect(ce.getDeferredAssets().js).toEqual(["https://cdn.example.com/static/assets/cart-123.js"])
    })

    it("addComponent falls back to a prefix (hashed) manifest key when the raw key is absent", () => {
        const ce = new ChunkExtractor({
            manifest: {
                "widgets/Modal.a1b2c3.js": { file: "assets/modal-a1b2c3.js", css: ["assets/modal.css"] },
            },
        })
        // raw "widgets/Modal.a1b2c3.js" isn't a key; "widgets/Modal" +
        // "." prefix-matches it.
        ce.addComponent("widgets/Modal")
        expect(ce.getDeferredAssets().js).toEqual(["https://cdn.example.com/static/assets/modal-a1b2c3.js"])
    })

    it("addComponent is a no-op (but still tracks the key) when no manifest entry matches at all", () => {
        const ce = new ChunkExtractor({ manifest: {} })
        ce.addComponent("widgets/Unknown")
        expect(ce.getRenderedComponentKeys()).toEqual(["widgets/Unknown"])
        expect(ce.getDeferredAssets()).toEqual({ js: [], scripts: [], css: [] })
    })

    it("does not double-count a JS URL already tracked as critical", () => {
        const ce = new ChunkExtractor({
            assetManifest: { essential: { e: { file: "assets/shared.js" } } },
            manifest: { "widgets/Shared": { file: "assets/shared.js" } },
        })
        ce.addComponent("widgets/Shared")
        expect(ce.getDeferredAssets().js).toEqual([])
        expect(ce.getCriticalAssets().js).toEqual(["https://cdn.example.com/static/assets/shared.js"])
    })

    it("leaves static imports out by default", () => {
        const ce = new ChunkExtractor({
            manifest: {
                "pages/Home": { file: "assets/home.js", imports: ["_vendor.js"] },
                "_vendor.js": { file: "assets/vendor.js" },
            },
        })
        ce.preloadRouteCss([{ route: { component: { __cacheKey: "pages/Home" } } }])
        const home = "https://cdn.example.com/static/assets/home.js"
        expect(ce.getCriticalAssets().js).toEqual([home])
        expect(ce.getCriticalAssets().scripts).toEqual([home])
    })

    it("adds static imports as preload-only JS: hinted in `js`, no <script> of their own in `scripts`", () => {
        const ce = new ChunkExtractor({
            includeStaticImports: true,
            manifest: {
                "pages/Home": { file: "assets/home.js", imports: ["_vendor.js"] },
                "_vendor.js": { file: "assets/vendor.js", imports: ["_util.js"] },
                "_util.js": { file: "assets/util.js" },
            },
        })
        ce.preloadRouteCss([{ route: { component: { __cacheKey: "pages/Home" } } }])
        const base = "https://cdn.example.com/static/assets/"
        expect(ce.getCriticalAssets().js).toEqual([`${base}home.js`, `${base}vendor.js`, `${base}util.js`])
        expect(ce.getCriticalAssets().scripts).toEqual([`${base}home.js`])
    })

    it("gives a chunk first seen as a static import its own script once it is requested directly", () => {
        const ce = new ChunkExtractor({
            includeStaticImports: true,
            manifest: {
                "pages/Home": { file: "assets/home.js", imports: ["widgets/Shared"] },
                "widgets/Shared": { file: "assets/shared.js", css: ["assets/shared.css"] },
            },
        })
        ce.preloadRouteCss([{ route: { component: { __cacheKey: "pages/Home" } } }])
        ce.addComponent("widgets/Shared")
        // The JS stays where it was hinted (critical) and now gets a <script>; its CSS, not
        // covered by the importer, goes to the bucket that requested it.
        expect(ce.getCriticalAssets().scripts).toContain("https://cdn.example.com/static/assets/shared.js")
        expect(ce.getDeferredAssets()).toEqual({ js: [], scripts: [], css: ["assets/shared.css"] })
    })

    it("skips static imports missing from the manifest and ones already tracked", () => {
        const ce = new ChunkExtractor({
            includeStaticImports: true,
            manifest: {
                "pages/Home": {
                    file: "assets/home.js",
                    imports: ["_missing.js", "_vendor.js", "_vendor.js"],
                },
                "_vendor.js": { file: "assets/vendor.js", imports: ["pages/Home"] },
            },
        })
        ce.preloadRouteCss([{ route: { component: { __cacheKey: "pages/Home" } } }])
        const base = "https://cdn.example.com/static/assets/"
        expect(ce.getCriticalAssets().js).toEqual([`${base}home.js`, `${base}vendor.js`])
        expect(ce.getCriticalAssets().scripts).toEqual([`${base}home.js`])
    })

    it("moves a static import of a deferred chunk to critical when a route then requests it", () => {
        const ce = new ChunkExtractor({
            includeStaticImports: true,
            manifest: {
                "widgets/Lazy": { file: "assets/lazy.js", imports: ["widgets/Shared"] },
                "widgets/Shared": { file: "assets/shared.js", css: ["assets/shared.css"] },
            },
        })
        ce.addComponent("widgets/Lazy")
        ce.preloadRouteCss([{ route: { component: { __cacheKey: "widgets/Shared" } } }])
        const shared = "https://cdn.example.com/static/assets/shared.js"
        expect(ce.getCriticalAssets()).toEqual({
            js: [shared],
            scripts: [shared],
            css: ["assets/shared.css"],
        })
        expect(ce.getDeferredAssets().js).toEqual(["https://cdn.example.com/static/assets/lazy.js"])
    })

    it("leaves global.__CHUNK_EXTRACTOR__ alone when registerGlobal is false", () => {
        const rendering = new ChunkExtractor()
        new ChunkExtractor({ registerGlobal: false })
        expect((global as any).__CHUNK_EXTRACTOR__).toBe(rendering)
        delete (global as any).__CHUNK_EXTRACTOR__
    })

    it("orders a chunk's CSS dependencies first, then its own CSS", () => {
        const ce = new ChunkExtractor({
            manifest: {
                "pages/Home": {
                    file: "assets/home.js",
                    css: ["assets/home.css"],
                    allCss: ["assets/base.css", "assets/button.css", "assets/home.css"],
                },
            },
        })
        ce.preloadRouteCss([{ route: { component: { __cacheKey: "pages/Home" } } }])
        expect(ce.getCriticalAssets().css).toEqual([
            "assets/base.css",
            "assets/button.css",
            "assets/home.css",
        ])
    })

    it("toCssUrl turns a relative CSS path into its public URL", () => {
        const ce = new ChunkExtractor()
        expect(ce.toCssUrl("/assets/a.css")).toBe("https://cdn.example.com/static/assets/a.css")
        expect(ce._toCssUrl("assets/a.css")).toBe("https://cdn.example.com/static/assets/a.css")
    })

    it("getStaticImportPreloadUrls walks static imports of essential chunks transitively", () => {
        const manifest = {
            "src/entry.js": { file: "assets/entry.js", imports: ["_shared.js", "_vendor.js"] },
            "_vendor.js": { file: "assets/vendor.js", imports: [] },
            "_shared.js": { file: "assets/shared.js", imports: ["_deep.js", "_vendor.js"] },
            "_deep.js": { file: "assets/deep.js", imports: ["_shared.js"] },
        }
        const assetManifest = {
            essential: {
                "src/entry.js": manifest["src/entry.js"],
                "_vendor.js": manifest["_vendor.js"],
            },
        }
        const ce = new ChunkExtractor({ manifest, assetManifest })
        // vendor is essential (already critical), shared + deep are not; cycle shared<->deep is safe
        expect(ce.getStaticImportPreloadUrls().sort()).toEqual([
            "https://cdn.example.com/static/assets/deep.js",
            "https://cdn.example.com/static/assets/shared.js",
        ])
    })

    it("getStaticImportPreloadUrls leaves out chunks already in the critical bucket", () => {
        const manifest = {
            "src/entry.js": { file: "assets/entry.js", imports: ["_shared.js"] },
            "_shared.js": { file: "assets/shared.js" },
            "pages/Home": { file: "assets/shared.js" },
        }
        const ce = new ChunkExtractor({
            manifest,
            assetManifest: { essential: { "src/entry.js": manifest["src/entry.js"] } },
        })
        expect(ce.getStaticImportPreloadUrls()).toEqual(["https://cdn.example.com/static/assets/shared.js"])
        ce.preloadRouteCss([{ route: { component: { __cacheKey: "pages/Home" } } }])
        expect(ce.getStaticImportPreloadUrls()).toEqual([])
    })
})
