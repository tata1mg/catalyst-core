import type { ReactElement } from "react";
/**
 * Returns data used by the Head component for page rendering.
 */
export declare const renderStart: ({ inlineCss, deferredRouteInlineCss, inlinedCssMarkers, jsScripts, criticalPreloadLinks, deferredPreloadLinks, metaTags, isBot, fetcherData, }: {
    inlineCss: string;
    deferredRouteInlineCss: string;
    inlinedCssMarkers?: ReactElement[];
    jsScripts: ReactElement[];
    criticalPreloadLinks: ReactElement[];
    deferredPreloadLinks: ReactElement[];
    metaTags: any[];
    isBot: boolean;
    fetcherData: Record<string, any>;
}) => {
    inlineCss: string;
    deferredRouteInlineCss: string;
    inlinedCssMarkers: ReactElement<unknown, string | import("react").JSXElementConstructor<any>>[];
    jsScripts: ReactElement<unknown, string | import("react").JSXElementConstructor<any>>[];
    criticalPreloadLinks: ReactElement<unknown, string | import("react").JSXElementConstructor<any>>[];
    deferredPreloadLinks: ReactElement<unknown, string | import("react").JSXElementConstructor<any>>[];
    metaTags: any[];
    isBot: boolean;
    publicAssetPath: string;
    fetcherData: Record<string, any>;
};
/**
 * Returns data used by the Body component for page rendering.
 */
export declare const renderEnd: (initialState: Record<string, unknown>, _res: unknown, jsx: ReactElement, errorCode: number | null | undefined, fetcherData: Record<string, any>) => {
    initialState: Record<string, unknown>;
    firstFoldCss: string;
    firstFoldJS: string;
    jsx: ReactElement<unknown, string | import("react").JSXElementConstructor<any>>;
    errorCode: number;
    fetcherData: Record<string, any>;
};
