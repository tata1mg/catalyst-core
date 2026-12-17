import React from "react";
import type { Location, NavigateFunction, Params, RouteMatch, RouteObject } from "react-router";
/**
 * Data a route fetcher produced, as exposed by useCurrentRouteData / useRouterData.
 */
export interface RouteData {
    data: any;
    error: any;
    isFetching: boolean;
    isFetched: boolean;
    /**
     * Refetches this route's data. Returns a promise when supplied by the
     * provider; the initial-state placeholder is a synchronous no-op.
     */
    refetch?: (args?: any) => void | Promise<void>;
    clear?: (wait?: number) => void;
    /** Internal marker: set when the route defines no fetcher. Stripped before return. */
    fetcherNotAvailable?: boolean;
}
/**
 * Route data keyed by route key (pathname plus query string).
 */
export type RoutesData = Record<string, RouteData>;
export declare const RouterContext: React.Context<RoutesData>;
/**
 * Global RouterDataProvider configuration.
 */
export interface RouterDataProviderConfig {
    /** disableCaching disable caching of fetched data - default is false */
    disableCaching?: boolean;
}
/**
 * Arguments handed to a route's clientFetcher / serverFetcher.
 */
export interface RouterFetcherProps {
    /** route object */
    route: any;
    /** the current location object, which represents the current URL in web browsers. */
    location?: Location;
    /** object of key/value pairs of the dynamic params from the current URL that were matched by the route path. */
    params?: Params;
    /** search parameters via URLSearchParams interface. */
    searchParams?: URLSearchParams | any;
    /** function to navigate to other pages based on response. */
    navigate?: NavigateFunction;
    /** Express request object, present on the server only. */
    req?: any;
    /** Express response object, present on the server only. */
    res?: any;
}
/**
 * Arguments for the server-side fetch pass.
 */
export interface ServerFetchDataProps {
    /** routes Array */
    routes: RouteObject[];
    /** current url */
    url: string;
    /** Express request object */
    req: any;
    /** Express response object */
    res?: any;
}
/**
 * @description call this function to fetch data using fetchers defined in routes
 * @param serverFetchDataProps
 * @param fetcherArgs anything passed in fetcherArgs prop of RouterProvider
 * @returns RoutesData
 */
export declare const serverDataFetcher: (serverFetchDataProps: ServerFetchDataProps, fetcherArgs?: Record<string, any>) => Promise<RoutesData>;
/**
 * Generates route key for given route using pathname and query params
 * @param match Router Match Object
 * @param searchParamsString Query params string
 * @returns routerKey
 */
export declare const generateRouteKey: (match: RouteMatch, searchParamsString?: string) => string;
/**
 * Props accepted by {@link RouterDataProvider}.
 */
export interface RouterDataProviderProps {
    /** Initial State of Data Provider - Mostly used to hydrate client with data from server */
    initialState?: any;
    children?: any;
    /** anything passed in fetcherArgs is passed to all the fetcher functions */
    fetcherArgs?: Record<string, any>;
    /** Global router data provider config */
    config?: RouterDataProviderConfig;
}
/**
 * @description Render the child components with router context and execute data fetchers on path change
 */
export declare const RouterDataProvider: ({ children, initialState, fetcherArgs, config, }: RouterDataProviderProps) => any;
/**
 * @description returns current router context object with three values: data, error, isFetching, isFetched
 * @throws If used outside RouterDataProvider Context
 */
export declare const useCurrentRouteData: () => RouteData;
/**
 * @description returns a router context object with data of all the fetchers in current route tree
 * @throws If used outside RouterDataProvider Context
 */
export declare const useRouterData: () => RoutesData;
/**
 * Router state (location, params, navigate, the matched-route chain) read
 * through OneMgRouterContext rather than react-router's own hooks directly.
 *
 * Exists so a `catalyst-core/*` SUBPATH package (e.g. `catalyst-core/webmcp`)
 * can read router state without importing react-router itself. A subpath is
 * a separate module resolution root from the app's own react-router import
 * under Vite's dev SSR (react-router is deliberately excluded from
 * vite.config.js's `dedupe`), so two `useLocation()` calls made from two
 * different entry points can land on two different react-router module
 * instances with two different, mutually invisible RouterContexts — the
 * hook throws "may be used only in the context of a <Router> component"
 * even though a <Router> genuinely is an ancestor. Going through this
 * context instead relies only on `react`'s context identity, and `react`
 * (unlike react-router) IS deduped.
 *
 * @throws If used outside RouterDataProvider Context
 */
export declare const useRouterState: () => {
    location: Location;
    params: Params;
    navigate: NavigateFunction;
    matchedRoutes: RouteMatch<string, RouteObject>[];
};
