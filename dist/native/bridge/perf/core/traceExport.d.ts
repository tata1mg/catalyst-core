export declare function buildChromeTrace(data: any): {
    traceEvents: any[];
    metadata: {
        source: string;
        createdAt: string;
        storeCreatedAt: any;
        version: any;
    };
};
export declare function downloadChromeTrace(data: any, filename: any): void;
