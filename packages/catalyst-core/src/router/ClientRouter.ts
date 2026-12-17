import { createBrowserRouter } from "react-router"
import { preparedRoutes } from "@catalyst/template/src/js/routes/utils"
import { registerCatalystServiceWorker } from "../offline/registerServiceWorker.js"
import { warnIfPPRHydrationBoundaryMissing } from "../web-router/components/PPR.jsx"

registerCatalystServiceWorker()

/**
 * Options for {@link clientRouter}. Every property is passed on to the app's `preparedRoutes`.
 */
export interface ClientRouterOptions {
    /** Route data the server rendered with (window.__ROUTER_INITIAL_DATA__). */
    routerInitialState?: any
    /** The app's redux store, for the templates that put it in RouterDataProvider's fetcherArgs. */
    store?: any
    [key: string]: any
}

/**
 * @returns returns browsers routers (client routes)
 */
const clientRouter = (options: ClientRouterOptions) => {
    const browserRouter = createBrowserRouter(preparedRoutes(options))
    warnIfPPRHydrationBoundaryMissing()
    return browserRouter
}

/** @docs export:catalyst-core/router/ClientRouter:default */
export default clientRouter
