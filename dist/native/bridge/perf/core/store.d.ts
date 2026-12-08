export declare class PerfStore {
    [key: string]: any;
    constructor(nativeToWeb: any);
    expose(): void;
    snapshot(): any;
    clear(): void;
    recordNativeEvent(event: any, source?: string): void;
    recordNavigation(data: any): void;
    recordInteraction(data: any): void;
    recordNetwork(data: any): void;
    recordNativeApi(data: any): void;
    recordRender(data: any): void;
    recordHook(data: any): void;
    recordScroll(data: any): void;
    recordKeyboard(data: any): void;
    recordInsight(data: any): void;
    _recordNativeDerivedData(event: any, time: any): void;
    _recordCacheRequest(event: any, time: any): void;
    _recordHwAccel(event: any, time: any): void;
    _updateMemorySummary(event: any, time: any): void;
    _nativeEventTime(event: any): any;
    _nativeEventLabel(event: any): any;
    _eventKind(type: any): "cache" | "event" | "keyboard" | "page-load" | "render" | "scroll" | "startup";
    _renderLabel(data: any): any;
    _renderUnit(metric: any): "fps" | "ms" | "score";
    _add(bucket: any, record: any): any;
    _id(prefix: any): string;
    _createData(): {
        version: number;
        createdAt: string;
        events: undefined[];
        requests: undefined[];
        sessions: undefined[];
        metrics: undefined[];
        insights: undefined[];
    };
}
