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
    /**
     * @param includeStaticImports - also track each chunk's static imports as preload-only JS (hinted and
     *   modulepreloaded, no <script> of their own). Off by default, so the rendered HTML is unchanged
     *   unless the app asks for it (PRELOAD_STATIC_IMPORTS_ENABLE) or the extractor only builds hints.
     * @param registerGlobal - false for extractors that never render (e.g. Early Hints), so they
     *   don't replace global.__CHUNK_EXTRACTOR__ while a render is in flight.
     */
    includeStaticImports: boolean;
    constructor({ manifest, assetManifest, registerGlobal, includeStaticImports, }?: any);
    _loadEssentialEntrypoints(): void;
    preloadRouteCss(allMatches?: any): void;
    addComponent(cacheKey: any): void;
    _addAssets(manifestEntry: any, bucket: any): void;
    _addStaticImports(manifestEntry: any, bucket: any): void;
    _toUrl(filePath: string): string;
    _toCssUrl(filePath: string): string;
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
}
export default ChunkExtractor;
