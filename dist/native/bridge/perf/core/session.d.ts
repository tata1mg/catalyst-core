/**
 * session.js
 *
 * Reusable open/close session pattern.
 * A session is a named span that stays open until explicitly closed.
 *
 * Usage:
 *   const session = new Session('catalyst:session/scroll', measure, TRACK.SCROLL)
 *   session.open({ loafCount: 0 })
 *   session.close({ loafCount: 3, janky: true })
 *
 * The session owns its own start mark so callers don't track mark names.
 */
export declare class Session {
    [key: string]: any;
    /**
     * @param {string}  name    - base measure name (catalyst:session/...)
     * @param {Measure} measure - shared Measure instance
     * @param {string}  track   - Chrome DevTools track name
     */
    constructor(name: any, measure: any, track: any);
    get isOpen(): boolean;
    get startTime(): any;
    /**
     * Open the session.
     * @param {object} extra - any fields to carry in state (e.g. loafCount)
     * @param {number} [atTime] - override start time (default: performance.now())
     */
    open(extra?: {}, atTime?: any): void;
    /**
     * Close the session and emit the measure.
     * @param {object} detail - fields added to properties[] in DevTools
     * @param {number} [atTime] - override end time (default: performance.now())
     * @param {string} [color]  - override color
     */
    close(detail?: {}, atTime?: any, color?: any): void;
    /**
     * Read a value stored in session state (e.g. loafCount).
     */
    get(key: any): any;
    /**
     * Update a value in session state without closing.
     */
    set(key: any, value: any): void;
    /**
     * Increment a numeric counter in session state.
     */
    increment(key: any): void;
}
