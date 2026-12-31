import React, { useEffect, useState, createContext, useContext, useMemo, useRef } from "react"
import {
    useLocation,
    useMatch,
    useNavigate,
    useParams,
    useSearchParams,
    UNSAFE_RouteContext,
} from "react-router"
import type { Location, NavigateFunction, Params, RouteMatch, RouteObject } from "react-router"
import { OneMgRouterContext } from "../context.jsx"
import { fastMatchRoutes } from "../../router/fastMatchRoutes.js"
import sanitizeHtml from "sanitize-html"

// All 106 HTML4 legacy named character references that htmlparser2 (used by sanitize-html)
// decodes even without a trailing semicolon (e.g. "&copy=1", "&reg=in", "&not=0").
const LEGACY_ENTITY_RE =
    /&(?:AElig|AMP|Aacute|Acirc|Agrave|Aring|Atilde|Auml|COPY|Ccedil|ETH|Eacute|Ecirc|Egrave|Euml|GT|Iacute|Icirc|Igrave|Iuml|LT|Ntilde|Oacute|Ocirc|Ograve|Oslash|Otilde|Ouml|QUOT|REG|THORN|Uacute|Ucirc|Ugrave|Uuml|Yacute|aacute|acirc|acute|aelig|agrave|amp|aring|atilde|auml|brvbar|ccedil|cedil|cent|copy|curren|deg|divide|eacute|ecirc|egrave|eth|euml|frac12|frac14|frac34|gt|iacute|icirc|iexcl|igrave|iquest|iuml|laquo|lt|macr|micro|middot|nbsp|not|ntilde|oacute|ocirc|ograve|ordf|ordm|oslash|otilde|ouml|para|plusmn|pound|quot|raquo|reg|sect|shy|sup1|sup2|sup3|szlig|thorn|times|uacute|ucirc|ugrave|uml|uuml|yacute|yen|yuml)/
const NEEDS_SANITIZE_RE = /[<>&]/
const HAS_SPECIAL_ENTITY_CHARS_RE = /[<>#;]/
const SANITIZE_CACHE_MAX = 512
const sanitizeCache = new Map<string, string>()

function sanitizeRoutePart(value: string): string {
    if (!value || !NEEDS_SANITIZE_RE.test(value)) return value
    if (!HAS_SPECIAL_ENTITY_CHARS_RE.test(value) && !LEGACY_ENTITY_RE.test(value)) {
        return value.replace(/&/g, "&amp;")
    }
    if (value.length <= 256) {
        const cached = sanitizeCache.get(value)
        if (cached !== undefined) {
            sanitizeCache.delete(value)
            sanitizeCache.set(value, cached)
            return cached
        }
        const cleaned = sanitizeHtml(value)
        if (sanitizeCache.size >= SANITIZE_CACHE_MAX) {
            sanitizeCache.delete(sanitizeCache.keys().next().value as string)
        }
        sanitizeCache.set(value, cleaned)
        return cleaned
    }
    return sanitizeHtml(value)
}

const NOOP = () => {}
const SERVER_REFETCH_DATA = () => NOOP
const SERVER_CLEAR = () => NOOP

/**
 * Data a route fetcher produced, as exposed by useCurrentRouteData / useRouterData.
 */
export interface RouteData {
    data: any
    error: any
    isFetching: boolean
    isFetched: boolean
    /**
     * Refetches this route's data. Returns a promise when supplied by the
     * provider; the initial-state placeholder is a synchronous no-op.
     */
    refetch?: (args?: any) => void | Promise<void>
    clear?: (wait?: number) => void
    /** Internal marker: set when the route defines no fetcher. Stripped before return. */
    fetcherNotAvailable?: boolean
}

/**
 * Route data keyed by route key (pathname plus query string).
 */
export type RoutesData = Record<string, RouteData>

export const RouterContext = createContext<RoutesData>({})

/**
 * Global RouterDataProvider configuration.
 */
export interface RouterDataProviderConfig {
    /** disableCaching disable caching of fetched data - default is false */
    disableCaching?: boolean
}

/**
 * Initial State of context
 */
const INITIAL_DATA_STATE: RouteData = {
    data: null,
    error: null,
    isFetching: false,
    isFetched: false,
    refetch: NOOP,
    clear: NOOP,
}

/**
 * Arguments handed to a route's clientFetcher / serverFetcher.
 */
export interface RouterFetcherProps {
    /** route object */
    route: any
    /** the current location object, which represents the current URL in web browsers. */
    location?: Location
    /** object of key/value pairs of the dynamic params from the current URL that were matched by the route path. */
    params?: Params
    /** search parameters via URLSearchParams interface. */
    searchParams?: URLSearchParams | any
    /** function to navigate to other pages based on response. */
    navigate?: NavigateFunction
    /** Express request object, present on the server only. */
    req?: any
    /** Express response object, present on the server only. */
    res?: any
}

/**
 * Arguments for the server-side fetch pass.
 */
export interface ServerFetchDataProps {
    /** routes Array */
    routes: RouteObject[]
    /** current url */
    url: string
    /** Express request object */
    req: any
    /** Express response object */
    res?: any
    /** Pre-matched route array to skip re-running matchRoutes inside serverDataFetcher */
    matchedRoutes?: RouteMatch[] | null
}

/**
 * @description call this function to fetch data using fetchers defined in routes
 * @param serverFetchDataProps
 * @param fetcherArgs anything passed in fetcherArgs prop of RouterProvider
 * @returns RoutesData
 */
export const serverDataFetcher = async (
    serverFetchDataProps: ServerFetchDataProps,
    fetcherArgs?: Record<string, any>
): Promise<RoutesData> => {
    const routesData: RoutesData = {}
    const { routes, url, req, res: responseInstance } = serverFetchDataProps
    const matchedRoutes =
        serverFetchDataProps.matchedRoutes !== undefined
            ? serverFetchDataProps.matchedRoutes
            : fastMatchRoutes(routes, url)
    if (matchedRoutes && matchedRoutes.length > 0) {
        const searchParams = req.query
        const params = matchedRoutes[matchedRoutes.length - 1].params
        // Key on the raw query string, as the browser does with location.search.
        // Rebuilding it from the decoded req.query gave a different key for
        // encoded values ("%20", "+") and repeated params.
        const queryStart = url.indexOf("?")
        const searchParamsString =
            queryStart === -1 || queryStart === url.length - 1 ? "" : url.slice(queryStart)
        let pending: Promise<void>[] | null = null
        for (let i = 0; i < matchedRoutes.length; i++) {
            const match = matchedRoutes[i]
            const key = generateRouteKey(match, searchParamsString)
            const r: any = match.route
            const rc: any = r.component || r.Component || r.element
            const hasLoad = typeof rc?.load === "function"
            const isProdLoaded = process.env.NODE_ENV === "production" && rc?.__loadedModule != null
            if (!hasLoad || isProdLoaded) {
                const mod = isProdLoaded ? rc.__loadedModule : null
                const fetcher = typeof window === "undefined" ? mod?.default?.serverFetcher : mod?.default?.clientFetcher
                if (!fetcher || typeof fetcher !== "function") {
                    routesData[key] = { ...INITIAL_DATA_STATE, fetcherNotAvailable: true }
                    continue
                }
            }
            const p = fetchRouteData(
                { req, res: responseInstance, route: match.route, params, searchParams },
                fetcherArgs
            ).then((res) => {
                routesData[key] = res
            })
            if (!pending) pending = [p]
            else pending.push(p)
        }
        if (pending) {
            await Promise.allSettled(pending)
        }
    }
    return routesData
}

/**
 * @description call this function to fetch data using fetchers defined in [page].fetcher.js
 * @param routerProps
 * @param fetcherArgs anything passed in fetcherArgs prop of RouterProvider
 * @param refetchArgs anything passed in argument of refetch function
 */
const fetchRouteData = async (
    routerProps: RouterFetcherProps,
    fetcherArgs?: Record<string, any>,
    refetchArgs?: Record<string, any>
): Promise<RouteData> => {
    const routeData: RouteData = { ...INITIAL_DATA_STATE }
    const { route } = routerProps
    const routeComponent = route.component || route.Component || route.element
    let component: any = null
    if (process.env.NODE_ENV === "production" && routeComponent?.__loadedModule != null) {
        component = routeComponent.__loadedModule
    } else if (typeof routeComponent?.load === "function") {
        // If component is imported through loadable
        try {
            component = await routeComponent.load()
        } catch (err) {
            console.error("Error loading component", err)
        }
    }

    let fetcher = component?.default?.clientFetcher

    if (typeof window === "undefined") {
        fetcher = component?.default?.serverFetcher
    }

    if (fetcher && typeof fetcher === "function") {
        routeData.fetcherNotAvailable = false
        try {
            const res = await fetcher(routerProps, fetcherArgs, refetchArgs)
            routeData.data = res
        } catch (error) {
            // @ts-ignore
            routeData.error = error
        } finally {
            routeData.isFetching = false
            routeData.isFetched = true
        }
    } else {
        routeData.fetcherNotAvailable = true
    }
    return routeData
}

const routeComponent = (route: any) => route.component || route.Component || route.element

const fetcherVersion = (route: any): number => routeComponent(route)?.__fetcherVersion || 0

/**
 *
 * @param routeContext route context object
 * @returns Array of matched routes
 */
const getMatchedRoutes = (routeContext: any): any[] => {
    if (!routeContext) return []
    const { matches, outlet } = routeContext
    const nextContext = outlet?.props?.routeContext ?? outlet?.props?.value
    if (nextContext) {
        return getMatchedRoutes(nextContext)
    }
    return matches || []
}

/**
 * Generates route key for given route using pathname and query params
 * @param match Router Match Object
 * @param searchParamsString Query params string
 * @returns routerKey
 */
// exported (no behaviour change) so the dev-only WebMCP tool
// get_runtime_snapshot (src/webmcp/runtimeSnapshot.js) builds route keys exactly
// the way Catalyst does, including the `index` prefix for routes with children.
export const generateRouteKey = (match: RouteMatch, searchParamsString = ""): string => {
    const { pathname, route } = match
    // The key ends up JSON-serialized into an inline SSR <script> (fetcherData),
    // so strip markup from the request-controlled pathname and query string.
    const sanitizedPathname = sanitizeRoutePart(pathname)
    const sanitizedParams = sanitizeRoutePart(searchParamsString)
    if (route.children) {
        return `index${sanitizedPathname}${sanitizedParams}`
    }
    return `${sanitizedPathname}${sanitizedParams}`
}

/**
 * Props accepted by {@link RouterDataProvider}.
 */
export interface RouterDataProviderProps {
    /** Initial State of Data Provider - Mostly used to hydrate client with data from server */
    initialState?: any
    children?: any
    /** anything passed in fetcherArgs is passed to all the fetcher functions */
    fetcherArgs?: Record<string, any>
    /** Global router data provider config */
    config?: RouterDataProviderConfig
}

/**
 * @description Render the child components with router context and execute data fetchers on path change
 */
export const RouterDataProvider = ({
    children,
    initialState,
    fetcherArgs = {},
    config = {},
}: RouterDataProviderProps): any => {
    // typeof window === "undefined" is process-invariant, keeping hook order identical per runtime.
    if (typeof window === "undefined") {
        const location = useLocation()
        const params = useParams()
        const navigate = useNavigate()
        const routeContext = useContext(UNSAFE_RouteContext)
        const matchedRoutes = getMatchedRoutes(routeContext)
        return (
            <OneMgRouterContext.Provider
                value={{
                    matchedRoutes,
                    refetchData: SERVER_REFETCH_DATA,
                    clear: SERVER_CLEAR,
                    location,
                    params,
                    navigate,
                }}
            >
                <RouterContext.Provider value={initialState as any}>
                    {children}
                </RouterContext.Provider>
            </OneMgRouterContext.Provider>
        )
    }

    const match = useMatch("*")
    const location = useLocation()
    const params = useParams()
    const navigate = useNavigate()
    const [searchParams] = useSearchParams()

    const isHydrated = useRef(false)
    // URL of the first fetch-effect pass (the hydration pass).
    const firstPassUrl = useRef<string | null>(null)
    // Dev HMR: latest request per route key, so an older in-flight fetch can't overwrite a newer one.
    const requestIds = useRef<Record<string, number>>({})
    // Dev HMR: the page's __fetcherVersion each route key was last fetched with.
    const fetchedVersions = useRef<Record<string, number>>({})
    const startRequest = (route: any, routeKey: string) => {
        if (process.env.NODE_ENV === "production") return () => true
        const id = (requestIds.current[routeKey] || 0) + 1
        requestIds.current[routeKey] = id
        fetchedVersions.current[routeKey] = fetcherVersion(route)
        return () => requestIds.current[routeKey] === id
    }
    const routeContext = useContext(UNSAFE_RouteContext)
    const matchedRoutes = useMemo(() => getMatchedRoutes(routeContext), [routeContext])
    // Dev HMR: route keys whose data came from SSR, with their page component.
    const ssrRoutes = useRef<Record<string, any> | null>(null)
    if (process.env.NODE_ENV !== "production" && ssrRoutes.current === null) {
        ssrRoutes.current = {}
        matchedRoutes.forEach((match: RouteMatch) => {
            const routeKey = generateRouteKey(match, location.search)
            if (initialState?.[routeKey]) ssrRoutes.current![routeKey] = routeComponent(match.route)
        })
    }

    /**
     * @description HOF which returns a function to refetch the route data
     */
    const refetchData = (route: RouteObject, routeKey: string) => {
        return async (args?: { [x: string]: any }) => {
            const isLatest = startRequest(route, routeKey)
            setRouteData((prevData) => ({
                ...prevData,
                [routeKey]: { ...INITIAL_DATA_STATE, isFetching: true },
            }))
            const routerDataRes = await fetchRouteData(
                { route, location, params, searchParams, navigate },
                fetcherArgs,
                args
            )
            if (process.env.NODE_ENV !== "production" && !isLatest()) return
            setRouteData((prevData) => ({
                ...prevData,
                [routeKey]: { ...routerDataRes, fetcherNotAvailable: false },
            }))
        }
    }

    /**
     * @description HOF which returns a function to clear the route data immediately or after given time in ms
     */
    const clear =
        (routeKey: string) =>
        (wait: any = 0) => {
            // TODO :: Need to think this use case
            // eslint-disable-next-line no-unused-vars
            const timeout = setTimeout(
                () => {
                    setRouteData((prevData) => ({ ...prevData, [routeKey]: { ...INITIAL_DATA_STATE } }))
                },
                [wait] as any
            )
        }

    const [routeData, setRouteData] = useState<RoutesData>(initialState)

    /**
     * @description Check the config for refetching the data
     */
    const shouldFetch = (route: any): boolean => {
        // do not refetch on first render if we get something in initialState
        if (!isHydrated.current && initialState) return false

        // config at route level over rides config at global level
        if (typeof route.disableCaching === "boolean") {
            return route.disableCaching
        } else if (typeof config.disableCaching === "boolean") {
            // refetch if caching is disabled at global level
            return config.disableCaching
        }
        return false
    }

    useEffect(() => {
        // The first pass keeps the server data. Hydration ends with the first pass for another
        // URL; a second pass for the same URL is React StrictMode replaying the mount in development.
        const url = `${location.pathname}${location.search}`
        if (firstPassUrl.current === null) firstPassUrl.current = url
        else if (firstPassUrl.current !== url) isHydrated.current = true
        matchedRoutes.forEach(async (match: RouteMatch) => {
            const route = match.route
            const routeKey = generateRouteKey(match, location.search)
            const fetcherEdited =
                process.env.NODE_ENV !== "production" &&
                (fetchedVersions.current[routeKey] ?? 0) !== fetcherVersion(route)
            if (routeData[routeKey]?.isFetched && !shouldFetch(route) && !fetcherEdited) return
            const isLatest = startRequest(route, routeKey)
            setRouteData((prevData) => ({
                ...(prevData || {}),
                [routeKey]: { ...INITIAL_DATA_STATE, isFetching: true },
            }))
            const routerDataRes = await fetchRouteData(
                { route, location, params, searchParams, navigate },
                fetcherArgs
            )
            if (process.env.NODE_ENV !== "production" && !isLatest()) return
            setRouteData((prevData) => ({ ...prevData, [routeKey]: { ...routerDataRes } }))
        })
    }, [match.pathname, match.params, location.search])

    // Dev HMR: a page module was hot-updated (see routeFetcherHmrPlugin).
    // Component-only edits are left to Fast Refresh. The handler is refreshed
    // after every render so it sees current routes; the listener is added once.
    // Compiled out in production builds via process.env.NODE_ENV === "production".
    const onModuleUpdated = useRef<((detail: any) => void) | null>(null)
    useEffect(() => {
        if (process.env.NODE_ENV === "production") return
        onModuleUpdated.current = (detail: any) => {
            const onScreen = matchedRoutes.filter((match: RouteMatch) =>
                detail.splits.includes(routeComponent(match.route))
            )
            if (detail.serverFetcherChanged) {
                // Only the server can rerun a serverFetcher. Data it produced that's still
                // shown needs a reload; if it's only cached, drop it so the next visit
                // fetches on the client, like any client-side navigation.
                const onScreenKeys = onScreen.map((match: RouteMatch) => generateRouteKey(match, location.search))
                for (const [routeKey, component] of Object.entries(ssrRoutes.current!)) {
                    if (!detail.splits.includes(component) || routeKey in fetchedVersions.current) continue
                    if (onScreenKeys.includes(routeKey)) {
                        detail.reload = true
                        return
                    }
                    delete ssrRoutes.current![routeKey]
                    setRouteData((prevData) => {
                        const { [routeKey]: _dropped, ...rest } = prevData || {}
                        return rest
                    })
                }
            }
            // Routes not on screen refetch on their next visit (see fetchedVersions).
            if (!detail.fetcherChanged) return
            onScreen.forEach((match: RouteMatch) => {
                refetchData(match.route, generateRouteKey(match, location.search))()
            })
        }
    })
    useEffect(() => {
        if (process.env.NODE_ENV === "production") return
        const listener = (event: any) => onModuleUpdated.current?.(event.detail)
        window.addEventListener("catalyst:route-module-updated", listener)
        return () => window.removeEventListener("catalyst:route-module-updated", listener)
    }, [])

    return (
        <OneMgRouterContext.Provider
            value={{ matchedRoutes, refetchData, clear, location, params, navigate }}
        >
            <RouterContext.Provider value={{ ...routeData, refetch: refetchData } as any}>
                {children}
            </RouterContext.Provider>
        </OneMgRouterContext.Provider>
    )
}

/**
 * @description returns current router context object with three values: data, error, isFetching, isFetched
 * @throws If used outside RouterDataProvider Context
 */
export const useCurrentRouteData = (): RouteData => {
    const routeContext = useContext(UNSAFE_RouteContext)
    const currentPageMatch = routeContext.matches[routeContext.matches.length - 1]
    const context = useContext(RouterContext)
    const { refetchData, clear } = useContext(OneMgRouterContext)
    const location = useLocation()
    // Throw error if the hook is not used within a RouterProvider
    if (context === undefined) {
        throw new Error("useCurrentRouteData must be used within a RouterDataProvider")
    }

    const routeKey = generateRouteKey(currentPageMatch, location.search)
    let currentPageData = context[routeKey]

    if (typeof window === "undefined") {
        if (!currentPageData) {
            return INITIAL_DATA_STATE
        }
        if ("fetcherNotAvailable" in currentPageData) {
            delete currentPageData.fetcherNotAvailable
        }
        return {
            ...currentPageData,
            refetch: NOOP,
            clear: NOOP,
        }
    }

    useEffect(() => {
        if (currentPageData?.fetcherNotAvailable) {
            refetchData(currentPageMatch.route, routeKey)()
        }
    }, [])

    // No entry for this key yet: refetch still loads it.
    if (!currentPageData) {
        if (!refetchData || !clear) return { ...INITIAL_DATA_STATE }
        return {
            ...INITIAL_DATA_STATE,
            refetch: refetchData(currentPageMatch.route, routeKey),
            clear: clear(routeKey),
        }
    }

    if (currentPageData) {
        delete currentPageData.fetcherNotAvailable
        currentPageData = {
            ...currentPageData,
            refetch: refetchData(currentPageMatch.route, routeKey),
            clear: clear(routeKey),
        }
    }
    return currentPageData
}

/**
 * @description returns a router context object with data of all the fetchers in current route tree
 * @throws If used outside RouterDataProvider Context
 */
export const useRouterData = (): RoutesData => {
    const context = useContext(RouterContext)
    // Throw error if the hook is not used within a RouterProvider
    if (context === undefined) {
        throw new Error("useRouterData must be used within a RouterDataProvider")
    }

    return context
}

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
    const context = useContext(OneMgRouterContext)
    if (context.location === undefined) {
        throw new Error("useRouterState must be used within a RouterDataProvider")
    }
    return {
        location: context.location as Location,
        params: (context.params || {}) as Params,
        navigate: context.navigate as NavigateFunction,
        matchedRoutes: context.matchedRoutes || [],
    }
}
