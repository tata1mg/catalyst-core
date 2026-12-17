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
export declare class ChunkExtractor {
    manifest: any;
    assetManifest: any;
    components: Set<any>;
    publicPath: string;
    critical: {
        js: Set<any>;
        css: Set<any>;
    };
    deferred: {
        js: Set<any>;
        css: Set<any>;
    };
    _allCssPaths: Set<any>;
    depsOnly: Set<string>;
    includeStaticImports: boolean;
    /**
     * @param includeStaticImports - also track each chunk's static imports as preload-only JS (no <script>
     *   of their own). Off by default, so the rendered HTML is unchanged.
     * @param registerGlobal - false for extractors that never render (Early Hints), so they don't replace
     *   global.__CHUNK_EXTRACTOR__ during a render.
     */
    constructor({ manifest, assetManifest, registerGlobal, includeStaticImports, }?: any);
    _loadEssentialEntrypoints(): void;
    preloadRouteCss(allMatches?: any): void;
    addComponent(cacheKey: any): void;
    _addAssets(manifestEntry: any, bucket: any): void;
    _addStaticImports(manifestEntry: any, bucket: any): void;
    _toUrl(filePath: string): string;
    _toCssUrl(filePath: string): string;
    /** Public URL of a CSS file given its relative build path (as the manifest lists it). */
    toCssUrl(filePath: string): string;
    _rootScripts(jsUrls: string[]): string[];
    /**
     * Critical: CSS as relative file paths (for inlining from disk), JS as URLs.
     * `js` is every URL to preload/hint; `scripts` is the subset that needs a <script type="module">.
     */
    getCriticalAssets(): {
        js: any[];
        scripts: string[];
        css: any[];
    };
    /** Deferred: CSS as URLs (external <link>), JS as URLs. See getCriticalAssets for `scripts`. */
    getDeferredAssets(): {
        js: any[];
        scripts: string[];
        css: any[];
    };
    getRenderedComponentKeys(): any[];
    /**
     * JS URLs of non-essential chunks that essential chunks import statically, directly or
     * through other such chunks (e.g. a shared chunk that also holds split() targets). They load
     * on every page, so they get a modulepreload instead of a request waterfall, but stay out of
     * `critical`: they must keep executing through their importer, and their CSS already comes
     * with the chunks that use it. Depends only on the manifests, so it is computed once.
     */
    getStaticImportPreloadUrls(): string[];
}
export default ChunkExtractor;
