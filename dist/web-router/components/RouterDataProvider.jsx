import React, { useEffect, useState, createContext, useContext, useMemo, useRef } from "react";
import { useLocation, useMatch, useNavigate, useParams, useSearchParams, UNSAFE_RouteContext, matchRoutes } from "react-router";
import { OneMgRouterContext } from "../context.jsx";
import sanitizeHtml from "sanitize-html";

/**
 * Data a route fetcher produced, as exposed by useCurrentRouteData / useRouterData.
 */

/**
 * Route data keyed by route key (pathname plus query string).
 */

export const RouterContext = createContext({});

/**
 * Global RouterDataProvider configuration.
 */

/**
 * Initial State of context
 */
const INITIAL_DATA_STATE = {
  data: null,
  error: null,
  isFetching: false,
  isFetched: false,
  refetch: () => {},
  clear: () => {}
};

/**
 * Arguments handed to a route's clientFetcher / serverFetcher.
 */

/**
 * Arguments for the server-side fetch pass.
 */

/**
 * @description call this function to fetch data using fetchers defined in routes
 * @param serverFetchDataProps
 * @param fetcherArgs anything passed in fetcherArgs prop of RouterProvider
 * @returns RoutesData
 */
export const serverDataFetcher = async (serverFetchDataProps, fetcherArgs) => {
  const routesData = {};
  const {
    routes,
    url,
    req,
    res: responseInstance
  } = serverFetchDataProps;
  const matchedRoutes = matchRoutes(routes, url);
  if (matchedRoutes) {
    const searchParams = req.query;
    const params = matchedRoutes[matchedRoutes.length - 1].params;
    let searchParamsString = "";
    if (searchParams) {
      for (const key in searchParams) {
        searchParamsString += `${key}=${searchParams[key]}&`;
      }
      searchParamsString = searchParamsString.slice(0, -1);
      searchParamsString = searchParamsString ? `?${searchParamsString}` : searchParamsString;
    }
    await Promise.allSettled(matchedRoutes.map(async match => {
      const res = await fetchRouteData({
        req,
        res: responseInstance,
        route: match.route,
        params,
        searchParams
      }, fetcherArgs);
      routesData[generateRouteKey(match, searchParamsString)] = res;
    }));
  }
  return routesData;
};

/**
 * @description call this function to fetch data using fetchers defined in [page].fetcher.js
 * @param routerProps
 * @param fetcherArgs anything passed in fetcherArgs prop of RouterProvider
 * @param refetchArgs anything passed in argument of refetch function
 */
const fetchRouteData = async (routerProps, fetcherArgs, refetchArgs) => {
  const routeData = {
    ...INITIAL_DATA_STATE
  };
  const {
    route
  } = routerProps;
  const routeComponent = route.component || route.Component || route.element;
  let component = null;
  // If component is imported through loadable
  if (typeof routeComponent?.load === "function") {
    try {
      component = await routeComponent.load();
    } catch (err) {
      console.error("Error loading component", err);
    }
  }
  let fetcher = component?.default?.clientFetcher;
  if (typeof window === "undefined") {
    fetcher = component?.default?.serverFetcher;
  }
  if (fetcher && typeof fetcher === "function") {
    routeData.fetcherNotAvailable = false;
    try {
      const res = await fetcher(routerProps, fetcherArgs, refetchArgs);
      routeData.data = res;
    } catch (error) {
      // @ts-ignore
      routeData.error = error;
    } finally {
      routeData.isFetching = false;
      routeData.isFetched = true;
    }
  } else {
    routeData.fetcherNotAvailable = true;
  }
  return routeData;
};

/**
 *
 * @param routeContext route context object
 * @returns Array of matched routes
 */
const getMatchedRoutes = ({
  matches,
  outlet
}) => {
  if (outlet) {
    return getMatchedRoutes(outlet.props.routeContext);
  }
  return matches;
};

/**
 * Generates route key for given route using pathname and query params
 * @param match Router Match Object
 * @param searchParamsString Query params string
 * @returns routerKey
 */
const generateRouteKey = (match, searchParamsString = "") => {
  const {
    pathname,
    route
  } = match;
  // The key ends up JSON-serialized into an inline SSR <script> (fetcherData),
  // so strip markup from the request-controlled pathname and query string.
  const sanitizedPathname = sanitizeHtml(pathname);
  const sanitizedParams = sanitizeHtml(searchParamsString);
  if (route.children) {
    return `index${sanitizedPathname}${sanitizedParams}`;
  }
  return `${sanitizedPathname}${sanitizedParams}`;
};

/**
 * Props accepted by {@link RouterDataProvider}.
 */

/**
 * @description Render the child components with router context and execute data fetchers on path change
 */
export const RouterDataProvider = ({
  children,
  initialState,
  fetcherArgs = {},
  config = {}
}) => {
  const match = useMatch("*");
  const location = useLocation();
  const params = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isHydrated = useRef(false);
  const routeContext = useContext(UNSAFE_RouteContext);
  const matchedRoutes = useMemo(() => getMatchedRoutes(routeContext), [routeContext]);

  /**
   * @description HOF which returns a function to refetch the route data
   */
  const refetchData = (route, routeKey) => {
    return async args => {
      setRouteData(prevData => ({
        ...prevData,
        [routeKey]: {
          ...INITIAL_DATA_STATE,
          isFetching: true
        }
      }));
      const routerDataRes = await fetchRouteData({
        route,
        location,
        params,
        searchParams,
        navigate
      }, fetcherArgs, args);
      setRouteData(prevData => ({
        ...prevData,
        [routeKey]: {
          ...routerDataRes,
          fetcherNotAvailable: false
        }
      }));
    };
  };

  /**
   * @description HOF which returns a function to clear the route data immediately or after given time in ms
   */
  const clear = routeKey => (wait = 0) => {
    // TODO :: Need to think this use case
    // eslint-disable-next-line no-unused-vars
    const timeout = setTimeout(() => {
      setRouteData(prevData => ({
        ...prevData,
        [routeKey]: {
          ...INITIAL_DATA_STATE
        }
      }));
    }, [wait]);
  };
  const [routeData, setRouteData] = useState(initialState);

  /**
   * @description Check the config for refetching the data
   */
  const shouldFetch = route => {
    // do not refetch on first render if we get something in initialState
    if (!isHydrated.current && initialState) return false;

    // config at route level over rides config at global level
    if (typeof route.disableCaching === "boolean") {
      return route.disableCaching;
    } else if (typeof config.disableCaching === "boolean") {
      // refetch if caching is disabled at global level
      return config.disableCaching;
    }
    return false;
  };
  useEffect(() => {
    matchedRoutes.forEach(async match => {
      const route = match.route;
      const routeKey = generateRouteKey(match, location.search);
      if (routeData[routeKey]?.isFetched && !shouldFetch(route)) return;
      setRouteData(prevData => ({
        ...(prevData || {}),
        [routeKey]: {
          ...INITIAL_DATA_STATE,
          isFetching: true
        }
      }));
      const routerDataRes = await fetchRouteData({
        route,
        location,
        params,
        searchParams,
        navigate
      }, fetcherArgs);
      setRouteData(prevData => ({
        ...prevData,
        [routeKey]: {
          ...routerDataRes
        }
      }));
    });
  }, [match.pathname, match.params]);
  return <OneMgRouterContext.Provider value={{
    matchedRoutes,
    refetchData,
    clear,
    location,
    params,
    navigate
  }}>
            <RouterContext.Provider value={{
      ...routeData,
      refetch: refetchData
    }}>
                {children}
            </RouterContext.Provider>
        </OneMgRouterContext.Provider>;
};

/**
 * @description returns current router context object with three values: data, error, isFetching, isFetched
 * @throws If used outside RouterDataProvider Context
 */
export const useCurrentRouteData = () => {
  const routeContext = useContext(UNSAFE_RouteContext);
  const currentPageMatch = routeContext.matches[routeContext.matches.length - 1];
  const context = useContext(RouterContext);
  const {
    refetchData,
    clear
  } = useContext(OneMgRouterContext);
  const location = useLocation();
  // Throw error if the hook is not used within a RouterProvider
  if (context === undefined) {
    throw new Error("useCurrentRouteData must be used within a RouterDataProvider");
  }
  const routeKey = generateRouteKey(currentPageMatch, location.search);
  let currentPageData = context[routeKey];
  useEffect(() => {
    if (currentPageData?.fetcherNotAvailable) {
      refetchData(currentPageMatch.route, routeKey)();
    }
  }, []);
  if (!currentPageData) return {
    ...INITIAL_DATA_STATE
  };
  if (currentPageData) {
    delete currentPageData.fetcherNotAvailable;
    currentPageData = {
      ...currentPageData,
      refetch: refetchData(currentPageMatch.route, routeKey),
      clear: clear(routeKey)
    };
  }
  return currentPageData;
};

/**
 * @description returns a router context object with data of all the fetchers in current route tree
 * @throws If used outside RouterDataProvider Context
 */
export const useRouterData = () => {
  const context = useContext(RouterContext);
  // Throw error if the hook is not used within a RouterProvider
  if (context === undefined) {
    throw new Error("useRouterData must be used within a RouterDataProvider");
  }
  return context;
};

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
export const useRouterState = () => {
  const context = useContext(OneMgRouterContext);
  if (context.location === undefined) {
    throw new Error("useRouterState must be used within a RouterDataProvider");
  }
  return {
    location: context.location,
    params: context.params || {},
    navigate: context.navigate,
    matchedRoutes: context.matchedRoutes || []
  };
};
