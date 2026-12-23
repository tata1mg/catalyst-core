/**
 * ChunkExtractor — collects JS and CSS assets needed for the current SSR render.
 *
 * Two buckets:
 *   critical  — loaded in <head> (inline CSS via <style>, entry + route JS)
 *   deferred  — injected after </body> via onAllReady (external <link> CSS)
 *
 * Critical CSS is inlined as <style> to avoid FOUC/CLS.
 * With natural Vite code-splitting (no mega "main" chunk), critical CSS stays small (~15-25KB).
 */

interface CriticalSnapshot {
    js: string[]
    scripts: string[]
    css: string[]
    jsSet: Set<string>
    cssSet: Set<string>
    depsOnly: Set<string>
}

interface ManifestMeta {
    prefixIndex: Map<string, string>
    essentialCache: WeakMap<object, Map<string, CriticalSnapshot>>
    routeCriticalCache: WeakMap<object, Map<string, CriticalSnapshot>>
}

const manifestMetaCache = new WeakMap<object, ManifestMeta>()

function getManifestMeta(manifest: any): ManifestMeta {
    let meta = manifestMetaCache.get(manifest)
    if (!meta) {
        const prefixIndex = new Map<string, string>()
        const keys = Object.keys(manifest)
        for (let i = 0; i < keys.length; i++) {
            const k = keys[i]
            const dotIdx = k.indexOf(".")
            if (dotIdx !== -1) {
                const prefix = k.slice(0, dotIdx)
                if (!prefixIndex.has(prefix)) {
                    prefixIndex.set(prefix, k)
                }
            }
        }
        meta = {
            prefixIndex,
            essentialCache: new WeakMap(),
            routeCriticalCache: new WeakMap(),
        }
        manifestMetaCache.set(manifest, meta)
    }
    return meta
}

function getPublicPath(): string {
    const baseUrl = `${process.env.PUBLIC_STATIC_ASSET_URL || ""}${process.env.PUBLIC_STATIC_ASSET_PATH || ""}`
    return `${baseUrl.replace(/\/+$/, "")}/`
}

export class ChunkExtractor {
    manifest: any
    assetManifest: any
    components: Set<any>
    publicPath: string
    critical: { js: Set<any>; css: Set<any> }
    deferred: { js: Set<any>; css: Set<any> }
    _allCssPaths: Set<any>
    depsOnly: Set<string>
    includeStaticImports: boolean
    _criticalSnapshot: CriticalSnapshot | null
    _hasDeferred: boolean

    /**
     * @param includeStaticImports - also track each chunk's static imports as preload-only JS (no <script>
     *   of their own). Off by default, so the rendered HTML is unchanged.
     * @param registerGlobal - false for extractors that never render (Early Hints), so they don't replace
     *   global.__CHUNK_EXTRACTOR__ during a render.
     */
    constructor({
        manifest = {},
        assetManifest = {},
        registerGlobal = true,
        includeStaticImports = false,
        _skipEssential = false,
    }: any = {}) {
        this.includeStaticImports = includeStaticImports
        this.manifest = manifest
        this.assetManifest = assetManifest
        this.components = new Set()
        this.publicPath = getPublicPath()

        // JS tracked as full URLs, CSS tracked as relative file paths (for disk reading)
        this.critical = { js: new Set(), css: new Set() }
        this.deferred = { js: new Set(), css: new Set() }
        this._allCssPaths = new Set() // dedup across buckets

        // JS reached only as a static import: preloaded, but loaded by its importer.
        this.depsOnly = new Set()
        this._criticalSnapshot = null
        this._hasDeferred = false

        if (!_skipEssential) {
            this._loadEssentialEntrypoints()
        }

        if (registerGlobal && typeof global !== "undefined") {
            ;(global as any).__CHUNK_EXTRACTOR__ = this
        }
    }

    /**
     * Fast path for SSR requests: reuse a cached critical asset snapshot for the matched
     * leaf route + manifest pair so essential entries and route CSS/JS are computed once.
     */
    static fromRoute(
        manifest: any,
        assetManifest: any,
        allMatches: any[],
        includeStaticImports = false,
        registerGlobal = true
    ): ChunkExtractor {
        const m = manifest || {}
        const am = assetManifest || {}
        const publicPath = getPublicPath()
        const leafRoute = allMatches?.length ? allMatches[allMatches.length - 1]?.route : null
        const cacheKey = `${publicPath}|${includeStaticImports ? 1 : 0}|${allMatches?.length || 0}`

        // Build a stable route-component key so dynamic route-array wrappers still hit cache
        let routeCompKey = ""
        if (allMatches?.length) {
            for (let i = 0; i < allMatches.length; i++) {
                const route = allMatches[i]?.route
                const ck = (route?.Component || route?.component)?.__cacheKey || ""
                if (ck) routeCompKey += `${ck}\0`
            }
        }

        const meta = getManifestMeta(m)
        let byAssetManifest = meta.routeCriticalCache.get(am)
        if (!byAssetManifest) {
            byAssetManifest = new Map()
            meta.routeCriticalCache.set(am, byAssetManifest)
        }
        const fullKey = `${cacheKey}|${routeCompKey}`
        let snapshot = leafRoute ? byAssetManifest.get(fullKey) : undefined
        if (!snapshot) {
            const temp = new ChunkExtractor({
                manifest: m,
                assetManifest: am,
                registerGlobal: false,
                includeStaticImports,
            })
            temp.preloadRouteCss(allMatches)
            const critical = temp.getCriticalAssets()
            snapshot = {
                js: critical.js,
                scripts: critical.scripts,
                css: critical.css,
                jsSet: new Set(critical.js),
                cssSet: new Set(critical.css),
                depsOnly: new Set(temp.depsOnly),
            }
            if (leafRoute) {
                byAssetManifest.set(fullKey, snapshot)
            }
        }

        const ce = new ChunkExtractor({
            manifest: m,
            assetManifest: am,
            registerGlobal,
            includeStaticImports,
            _skipEssential: true,
        })
        ce._criticalSnapshot = snapshot
        ce.critical.js = snapshot.jsSet
        ce.critical.css = snapshot.cssSet
        ce._allCssPaths = snapshot.cssSet
        ce.depsOnly = snapshot.depsOnly
        return ce
    }

    // Clone shared read-only critical Sets on first mutation (rare: only when a deferred
    // chunk shares a static import with critical JS).
    _ensureMutableCritical() {
        if (!this._criticalSnapshot) return
        const snap = this._criticalSnapshot
        this.critical.js = new Set(snap.js)
        this.critical.css = new Set(snap.css)
        this._allCssPaths = new Set(snap.css)
        this.depsOnly = new Set(snap.depsOnly)
        this._criticalSnapshot = null
    }

    // ── Build-time essential chunks (entry + static deps) ──────────────
    _loadEssentialEntrypoints() {
        const essential = this.assetManifest.essential
        if (!essential) return
        for (const [, entry] of Object.entries(essential)) {
            this._addAssets(entry, this.critical)
        }
    }

    // ── Route-matched split chunks → critical (blocks first paint) ─────
    preloadRouteCss(allMatches: any = []) {
        const list = allMatches == null ? [] : Array.isArray(allMatches) ? allMatches : []
        for (const match of list) {
            const route = match?.route
            if (!route) continue

            const component = route.Component || route.component
            const cacheKey = component?.__cacheKey
            if (!cacheKey) continue

            const entry =
                this.assetManifest.ssrTrue?.[cacheKey] ||
                this.assetManifest.ssrFalse?.[cacheKey] ||
                this.manifest[cacheKey]

            if (entry) {
                this._addAssets(entry, this.critical)
            }
        }
    }

    // ── Components discovered during render → deferred ─────────────────
    addComponent(cacheKey: any) {
        this.components.add(cacheKey)

        let entry =
            this.assetManifest.ssrTrue?.[cacheKey] ||
            this.assetManifest.ssrFalse?.[cacheKey] ||
            this.manifest[cacheKey]

        if (!entry && typeof cacheKey === "string") {
            const meta = getManifestMeta(this.manifest)
            const resolvedKey = meta.prefixIndex.get(cacheKey)
            if (resolvedKey) {
                entry =
                    this.assetManifest.ssrTrue?.[resolvedKey] ||
                    this.assetManifest.ssrFalse?.[resolvedKey] ||
                    this.manifest[resolvedKey]
            }
        }

        if (entry) {
            this._hasDeferred = true
            this._addAssets(entry, this.deferred)
        }
    }

    // ── Internal: add JS URLs + CSS file paths to a bucket ─────────────
    _addAssets(manifestEntry: any, bucket: any) {
        if (!manifestEntry?.file) return

        const jsUrl = this._toUrl(manifestEntry.file)

        // A chunk first seen as a static dependency and now requested directly needs its own <script>.
        let wasDepOnly = false
        if (this.depsOnly.has(jsUrl)) {
            this._ensureMutableCritical()
            wasDepOnly = this.depsOnly.delete(jsUrl)
        }

        // Skip if already tracked in either bucket
        if (!wasDepOnly && (this.critical.js.has(jsUrl) || this.deferred.js.has(jsUrl))) return

        if (!wasDepOnly) {
            if (bucket === this.critical) this._ensureMutableCritical()
            bucket.js.add(jsUrl)
        } else if (bucket === this.critical && this.deferred.js.delete(jsUrl)) {
            this._ensureMutableCritical()
            this.critical.js.add(jsUrl)
        }

        // Collect direct + transitive CSS as relative file paths (not URLs)
        const cssPart = Array.isArray(manifestEntry.css) ? manifestEntry.css : []
        const allCssPart = Array.isArray(manifestEntry.allCss) ? manifestEntry.allCss : []
        const totalCss = cssPart.length + allCssPart.length
        if (totalCss > 0) {
            if (bucket === this.critical) this._ensureMutableCritical()
            for (let i = 0; i < cssPart.length; i++) {
                const cssFile = cssPart[i]
                if (!this._allCssPaths.has(cssFile)) {
                    this._ensureMutableCritical()
                    this._allCssPaths.add(cssFile)
                    bucket.css.add(cssFile)
                }
            }
            for (let i = 0; i < allCssPart.length; i++) {
                const cssFile = allCssPart[i]
                if (!this._allCssPaths.has(cssFile)) {
                    this._ensureMutableCritical()
                    this._allCssPaths.add(cssFile)
                    bucket.css.add(cssFile)
                }
            }
        }

        if (this.includeStaticImports) this._addStaticImports(manifestEntry, bucket)
    }

    // Static imports always load with their importer, so announcing them saves a waterfall level.
    // Dynamic imports stay lazy; CSS is already in the importer's allCss.
    _addStaticImports(manifestEntry: any, bucket: any) {
        const imports = manifestEntry.imports
        if (!imports) return
        for (let i = 0; i < imports.length; i++) {
            const importKey = imports[i]
            const imported = this.manifest[importKey]
            if (!imported?.file) continue

            const jsUrl = this._toUrl(imported.file)
            if (this.critical.js.has(jsUrl) || this.deferred.js.has(jsUrl)) continue

            if (bucket === this.critical) this._ensureMutableCritical()
            else this._ensureMutableCritical()
            bucket.js.add(jsUrl)
            this.depsOnly.add(jsUrl)
            this._addStaticImports(imported, bucket)
        }
    }

    _toUrl(filePath: string) {
        const cleaned = filePath.charCodeAt(0) === 47 ? filePath.replace(/^\/+/, "") : filePath
        return `${this.publicPath}${cleaned}`
    }

    _toCssUrl(filePath: string) {
        const cleaned = filePath.charCodeAt(0) === 47 ? filePath.replace(/^\/+/, "") : filePath
        return `${this.publicPath}${cleaned}`
    }

    // ── Public getters ─────────────────────────────────────────────────
    _rootScripts(jsUrls: string[]) {
        if (this.depsOnly.size === 0) return jsUrls
        return jsUrls.filter((url) => !this.depsOnly.has(url))
    }

    /**
     * Critical: CSS as relative file paths (for inlining from disk), JS as URLs.
     * `js` is every URL to preload/hint; `scripts` is the subset that needs a <script type="module">.
     */
    getCriticalAssets() {
        if (this._criticalSnapshot) {
            return {
                js: this._criticalSnapshot.js,
                scripts: this._criticalSnapshot.scripts,
                css: this._criticalSnapshot.css,
            }
        }
        const js = Array.from(this.critical.js)
        return {
            js,
            scripts: this._rootScripts(js),
            css: Array.from(this.critical.css),
        }
    }

    /** Deferred: CSS as URLs (external <link>), JS as URLs. See getCriticalAssets for `scripts`. */
    getDeferredAssets() {
        if (!this._hasDeferred && this.deferred.js.size === 0 && this.deferred.css.size === 0) {
            return { js: [], scripts: [], css: [] }
        }
        const js = Array.from(this.deferred.js)
        return {
            js,
            scripts: this._rootScripts(js),
            css: Array.from(this.deferred.css),
        }
    }

    getRenderedComponentKeys() {
        if (this.components.size === 0) return []
        return Array.from(this.components)
    }
}

export default ChunkExtractor
