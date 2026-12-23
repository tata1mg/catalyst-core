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
    }: any = {}) {
        this.includeStaticImports = includeStaticImports
        this.manifest = manifest
        this.assetManifest = assetManifest
        this.components = new Set()

        const baseUrl = `${process.env.PUBLIC_STATIC_ASSET_URL || ""}${process.env.PUBLIC_STATIC_ASSET_PATH || ""}`
        this.publicPath = `${baseUrl.replace(/\/+$/, "")}/`

        // JS tracked as full URLs, CSS tracked as relative file paths (for disk reading)
        this.critical = { js: new Set(), css: new Set() }
        this.deferred = { js: new Set(), css: new Set() }
        this._allCssPaths = new Set() // dedup across buckets

        // JS reached only as a static import: preloaded, but loaded by its importer.
        this.depsOnly = new Set()

        this._loadEssentialEntrypoints()

        if (registerGlobal && typeof global !== "undefined") {
            ;(global as any).__CHUNK_EXTRACTOR__ = this
        }
    }

    // ── Build-time essential chunks (entry + static deps) ──────────────
    _loadEssentialEntrypoints() {
        for (const [, entry] of Object.entries(this.assetManifest.essential || {})) {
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

        // Try assetManifest first by raw cacheKey — addSourcePathAliases writes
        // source-path entries here even when the chunk is anonymous in manifest.json
        // (shared / multi-importer dynamic chunks). Falling back to manifest.json
        // last keeps the existing prefix-match behavior intact.
        let entry =
            this.assetManifest.ssrTrue?.[cacheKey] ||
            this.assetManifest.ssrFalse?.[cacheKey] ||
            this.manifest[cacheKey]

        if (!entry) {
            const resolvedKey = Object.keys(this.manifest).find((k) => k.startsWith(cacheKey + "."))
            if (resolvedKey) {
                entry =
                    this.assetManifest.ssrTrue?.[resolvedKey] ||
                    this.assetManifest.ssrFalse?.[resolvedKey] ||
                    this.manifest[resolvedKey]
            }
        }

        if (entry) {
            this._addAssets(entry, this.deferred)
        }
    }

    // ── Internal: add JS URLs + CSS file paths to a bucket ─────────────
    _addAssets(manifestEntry: any, bucket: any) {
        if (!manifestEntry?.file) return

        const jsUrl = this._toUrl(manifestEntry.file)

        // A chunk first seen as a static dependency and now requested directly needs its own <script>.
        const wasDepOnly = this.depsOnly.delete(jsUrl)

        // Skip if already tracked in either bucket
        if (!wasDepOnly && (this.critical.js.has(jsUrl) || this.deferred.js.has(jsUrl))) return

        if (!wasDepOnly) bucket.js.add(jsUrl)
        // a deferred chunk's static dep requested as critical moves to the critical bucket
        else if (bucket === this.critical && this.deferred.js.delete(jsUrl)) this.critical.js.add(jsUrl)

        // Collect transitive + direct CSS as relative file paths (not URLs). allCss is dependencies-first
        // and already ends with the chunk's own CSS, so it goes first to keep that order.
        const cssPart = Array.isArray(manifestEntry.css) ? manifestEntry.css : []
        const allCssPart = Array.isArray(manifestEntry.allCss) ? manifestEntry.allCss : []
        const cssFiles = [...allCssPart, ...cssPart]
        for (const cssFile of cssFiles) {
            if (!this._allCssPaths.has(cssFile)) {
                this._allCssPaths.add(cssFile)
                bucket.css.add(cssFile)
            }
        }

        if (this.includeStaticImports) this._addStaticImports(manifestEntry, bucket)
    }

    // Static imports always load with their importer, so announcing them saves a waterfall level.
    // Dynamic imports stay lazy; CSS is already in the importer's allCss.
    _addStaticImports(manifestEntry: any, bucket: any) {
        for (const importKey of manifestEntry.imports || []) {
            const imported = this.manifest[importKey]
            if (!imported?.file) continue

            const jsUrl = this._toUrl(imported.file)
            if (this.critical.js.has(jsUrl) || this.deferred.js.has(jsUrl)) continue

            bucket.js.add(jsUrl)
            this.depsOnly.add(jsUrl)
            this._addStaticImports(imported, bucket)
        }
    }

    _toUrl(filePath: string) {
        const cleaned = filePath.replace(/^\/+/, "")
        return `${this.publicPath}${cleaned}`
    }

    _toCssUrl(filePath: string) {
        return this.toCssUrl(filePath)
    }

    /** Public URL of a CSS file given its relative build path (as the manifest lists it). */
    toCssUrl(filePath: string) {
        const cleaned = filePath.replace(/^\/+/, "")
        return `${this.publicPath}${cleaned}`
    }

    // ── Public getters ─────────────────────────────────────────────────
    _rootScripts(jsUrls: string[]) {
        return jsUrls.filter((url) => !this.depsOnly.has(url))
    }

    /**
     * Critical: CSS as relative file paths (for inlining from disk), JS as URLs.
     * `js` is every URL to preload/hint; `scripts` is the subset that needs a <script type="module">.
     */
    getCriticalAssets() {
        const js = Array.from(this.critical.js)
        return {
            js,
            scripts: this._rootScripts(js),
            css: Array.from(this.critical.css),
        }
    }

    /** Deferred: CSS as URLs (external <link>), JS as URLs. See getCriticalAssets for `scripts`. */
    getDeferredAssets() {
        const js = Array.from(this.deferred.js)
        return {
            js,
            scripts: this._rootScripts(js),
            css: Array.from(this.deferred.css),
        }
    }

    getRenderedComponentKeys() {
        return Array.from(this.components)
    }

    /**
     * JS URLs of non-essential chunks that essential chunks import statically, directly or
     * through other such chunks (e.g. a shared chunk that also holds split() targets). They load
     * on every page, so they get a modulepreload instead of a request waterfall, but stay out of
     * `critical`: they must keep executing through their importer, and their CSS already comes
     * with the chunks that use it. Depends only on the manifests, so it is computed once.
     */
    getStaticImportPreloadUrls() {
        let files = staticImportFilesCache.get(this.assetManifest)
        if (!files) {
            files = collectStaticImportFiles(this.assetManifest.essential || {}, this.manifest)
            staticImportFilesCache.set(this.assetManifest, files)
        }
        return files.map((file) => this._toUrl(file)).filter((url) => !this.critical.js.has(url))
    }
}

const staticImportFilesCache = new WeakMap<object, string[]>()

function collectStaticImportFiles(essential: Record<string, any>, manifest: Record<string, any>): string[] {
    const files = new Set<string>()
    const visited = new Set<string>()
    const stack: string[] = []
    for (const entry of Object.values(essential)) stack.push(...(entry?.imports || []))
    while (stack.length) {
        const key = stack.pop() as string
        if (visited.has(key) || essential[key]) continue
        visited.add(key)
        const chunk = manifest[key]
        if (!chunk?.file) continue
        files.add(chunk.file)
        stack.push(...(chunk.imports || []))
    }
    return [...files]
}

export default ChunkExtractor
