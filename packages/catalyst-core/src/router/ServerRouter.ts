import React, { useContext } from "react"
import { useRoutes, UNSAFE_RouteContext, UNSAFE_NavigationContext } from "react-router"
import { preparedRoutes } from "@catalyst/template/src/js/routes/utils"
import { SsrRequestContext } from "../web-router/components/SsrRequestContext.jsx"
import type { Store } from "redux"

/**
 * Redux data handed to the server router by the SSR handler. `store` is the
 * app's redux store (created by the app's `createStore`); `intialData` is the
 * router initial state hydrated onto the client. The spelling of `intialData`
 * is part of the frozen internal shape and is deliberately preserved.
 */
export interface ServerRouterProps {
    store?: Store
    intialData?: any
}

const SAFE_PATH_RE = /^\/[A-Za-z0-9._~!$&'()*+,;=:@/-]*$/
const joinPaths = (paths: string[]) => paths.join("/").replace(/\/\/+/g, "/")

function encodeMatchPath(pathname: string, navigator: any): string {
    if (SAFE_PATH_RE.test(pathname) && !pathname.includes("//") && !pathname.includes("/..")) {
        return pathname
    }
    if (navigator?.encodeLocation) {
        return navigator.encodeLocation(
            pathname.replace(/%/g, "%25").replace(/\?/g, "%3F").replace(/#/g, "%23")
        ).pathname
    }
    return pathname
}

function tryBuildDirectMatches(prepared: any[], matchedRoutes: any[], indexPath: number[], navigator: any) {
    if (!Array.isArray(prepared) || !matchedRoutes.length || matchedRoutes.length !== indexPath.length) {
        return null
    }

    // Standard Catalyst shape wraps routes in a single pathless layout object containing RouterDataProvider + App
    let isWrapped = false
    let cursor = prepared
    if (
        prepared.length === 1 &&
        prepared[0] &&
        prepared[0].path == null &&
        !prepared[0].index &&
        Array.isArray(prepared[0].children)
    ) {
        isWrapped = true
        cursor = prepared[0].children
    }

    const leafParams = matchedRoutes[matchedRoutes.length - 1]?.params || {}
    const totalLen = matchedRoutes.length + (isWrapped ? 1 : 0)
    const renderedMatches = new Array(totalLen)
    let offset = 0

    if (isWrapped) {
        renderedMatches[0] = {
            params: leafParams,
            pathname: "/",
            pathnameBase: "/",
            route: prepared[0],
        }
        offset = 1
    }

    for (let i = 0; i < matchedRoutes.length; i++) {
        const idx = indexPath[i]
        const pNode = Array.isArray(cursor) ? cursor[idx] : undefined
        const m = matchedRoutes[i]
        const mRoute = m?.route
        if (!pNode || !mRoute) return null
        if (
            pNode.path !== mRoute.path ||
            pNode.index !== mRoute.index ||
            (pNode.component !== mRoute.component && pNode.Component !== mRoute.Component)
        ) {
            return null
        }
        const encodedPathname = encodeMatchPath(m.pathname, navigator)
        const encodedBase =
            m.pathnameBase === "/" ? "/" : encodeMatchPath(m.pathnameBase, navigator)
        renderedMatches[offset + i] = {
            params: m.params,
            pathname: joinPaths(["/", encodedPathname]),
            pathnameBase: encodedBase === "/" ? "/" : joinPaths(["/", encodedBase]),
            route: pNode,
        }
        cursor = pNode.children
    }

    return renderedMatches
}

function RenderedRoute({ routeContext, children }: { routeContext: any; children?: any }) {
    return React.createElement(UNSAFE_RouteContext.Provider, { value: routeContext }, children)
}

function renderMatchedTree(renderedMatches: any[]) {
    let outlet: any = null
    for (let i = renderedMatches.length - 1; i >= 0; i--) {
        const match = renderedMatches[i]
        const route = match.route
        let element: any
        if (route.Component) {
            element = React.createElement(route.Component, null)
        } else if (route.element) {
            element = route.element
        } else {
            element = outlet
        }
        outlet = React.createElement(
            RenderedRoute,
            {
                routeContext: {
                    outlet,
                    matches: renderedMatches.slice(0, i + 1),
                    isDataRoute: false,
                },
            },
            element
        )
    }
    return outlet
}

const ServerRouter = (reduxData: ServerRouterProps) => {
    const { store, intialData } = reduxData
    const ssrRequest = useContext(SsrRequestContext)
    const parentRouteCtx = useContext(UNSAFE_RouteContext)
    const navCtx = useContext(UNSAFE_NavigationContext)
    const prepared = preparedRoutes({ store, routerInitialState: intialData })

    if (
        ssrRequest?.matchedRoutes &&
        ssrRequest?.matchIndexPath &&
        (!parentRouteCtx?.matches || parentRouteCtx.matches.length === 0)
    ) {
        const directMatches = tryBuildDirectMatches(
            prepared,
            ssrRequest.matchedRoutes,
            ssrRequest.matchIndexPath,
            navCtx?.navigator
        )
        if (directMatches) {
            return renderMatchedTree(directMatches)
        }
    }

    return useRoutes(prepared)
}

export default ServerRouter
