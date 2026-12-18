/**
 * @docs export:catalyst-core:RouterDataProvider
 * @docs export:catalyst-core:useCurrentRouteData
 * @docs export:catalyst-core:useRouterData
 * @docs export:catalyst-core:useRouterState
 */
export {
    RouterDataProvider,
    useCurrentRouteData,
    useRouterData,
    useRouterState,
} from "./web-router/components/RouterDataProvider.jsx"
/** @docs export:catalyst-core:MetaTag */
export { MetaTag } from "./web-router/components/MetaTag.jsx"
export type { SetMetaData, SetMetaDataRoute } from "./web-router/utils/metaDataUtils.jsx"
/**
 * @docs export:catalyst-core:split
 * @docs export:catalyst-core:hydrationReady
 */
export { split, hydrationReady } from "./web-router/components/Split.jsx"
/** @docs export:catalyst-core:Head */
export { Head } from "./server/renderer/document/Head.jsx"
/** @docs export:catalyst-core:Body */
export { Body } from "./server/renderer/document/Body.jsx"
/**
 * @docs export:catalyst-core:PPRDynamic
 * @docs export:catalyst-core:PPRHydrationBoundary
 * @docs export:catalyst-core:usePPRPhase
 * @docs export:catalyst-core:useIsPPRShell
 */
export { PPRDynamic, PPRHydrationBoundary, usePPRPhase, useIsPPRShell } from "./web-router/components/PPR.jsx"
/**
 * @docs export:catalyst-core:usePPRRouteData
 * @docs export:catalyst-core:clearPPRCache
 */
export { usePPRRouteData, clearPPRCache } from "./web-router/components/DataFetcher.jsx"
