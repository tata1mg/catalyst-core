/**
 * @returns returns browsers routers (client routes)
 */
declare const clientRouter: ({ routerInitialState }: {
    routerInitialState?: any;
    store?: any;
}) => import("react-router").DataRouter;
export default clientRouter;
