/**
 * NetworkTimingCollector.js
 *
 * Adds lightweight Catalyst timeline spans for fetch() and XMLHttpRequest.
 * Chrome already has detailed network timing; these spans exist to attach
 * network work to Catalyst interaction sessions via sessionId.
 */
export declare class NetworkTimingCollector {
    [key: string]: any;
    constructor(measure: any);
    setInteractionSource(fn: any): void;
    setWaterfallSource(fn: any): void;
    init(): void;
    _wrapFetch(): void;
    _wrapXhr(): void;
    _start(api: any, method: any, rawUrl: any): {
        api: any;
        method: string;
        url: string;
        label: string;
        requestId: string;
        startMark: string;
        startTime: number;
        interactionId: any;
    };
    _finish(span: any, result?: any): void;
    _normalizeUrl(rawUrl: any): string;
    _labelForUrl(url: any): string;
    _statusOk(status: any): boolean;
}
