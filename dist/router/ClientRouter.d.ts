/**
 * @returns returns browsers routers (client routes)
 */
declare const clientRouter: ({ routerInitialState }: {
    routerInitialState?: any;
    store?: any;
}) => import("react-router").DataRouter;
/** @docs export:catalyst-core/router/ClientRouter:default */
export default clientRouter;
