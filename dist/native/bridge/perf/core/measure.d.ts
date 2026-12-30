/**
 * measure.js
 *
 * Shared _measure() and _colorFor() logic used by every collector.
 * Injected as a dependency — collectors never call performance.measure() directly.
 *
 * Chrome DevTools Extensibility API rules (Chrome 128+):
 *   - detail must be { devtools: { dataType:'track-entry', ... } }
 *   - custom data goes in properties[] as [key, value] pairs
 *   - start AND end must both be numeric ms timestamps — passing a mark name
 *     string as start causes silent fallback to Timings row (confirmed Chrome 145)
 */
export declare class Measure {
    [key: string]: any;
    constructor();
    /**
     * Record a LoAF entry so overlap detection stays current.
     * Called by RenderCollector whenever a long-animation-frame fires.
     */
    recordLoaf(start: any, end: any): void;
    overlapsLoaf(startMs: any, endMs: any): any;
    /**
     * Emit a performance.measure() with Chrome DevTools Extensibility API metadata.
     *
     * @param {string} name      - measure name (catalyst:...)
     * @param {string} startMark - name of the opening performance.mark()
     * @param {number} endTime   - end time in ms (performance.now()-space)
     * @param {object} detail    - arbitrary detail fields added as properties[]
     * @param {string} track     - Chrome DevTools track name (from TRACK constant)
     * @param {string} [color]   - override color; if omitted, derived from name+detail
     * @param {string} [trackGroup] - Chrome DevTools track group
     */
    emit(name: any, startMark: any, endTime: any, detail: {}, track: any, color?: any, trackGroup?: string): void;
    marker(name: any, startTime: any, detail?: {}, color?: string): void;
    _properties(detail: any): any[][];
    _propertyName(key: any): any;
    _propertyValue(value: any): string;
    _colorFor(name: any, detail: any, startTime: any, endTime: any): string;
}
