import type { Params } from "react-router";
import type { RoutesData } from "../components/RouterDataProvider.jsx";
/**
 * Second argument of a page's `setMetaData(routeData, route)`: the route that defines the
 * function, with its own entry from the route-data map.
 */
export interface SetMetaDataRoute {
    /** This route's fetched data; undefined until it has an entry. */
    data: any;
    /** This route's fetcher error; undefined until it has an entry. */
    error: any;
    isFetching: boolean;
    isFetched: boolean;
    /** The matched URL params. */
    params: Params;
    location: {
        pathname: string;
        search: string;
    };
}
/**
 * A page's `setMetaData` static. `routeData` is the whole route-data map, keyed by path plus query.
 */
export type SetMetaData = (routeData: RoutesData, route: SetMetaDataRoute) => any;
/**
 * Builds the second argument of `setMetaData` for one matched route.
 *
 * @param match - The route match the setMetaData belongs to.
 * @param routeData - The route-data map.
 * @param location - The current pathname and query string.
 */
export declare function getSetMetaDataRoute(match: any, routeData: any, location?: {
    pathname?: string;
    search?: string;
}): SetMetaDataRoute;
/**
 * Merges multiple lists of head elements, ensuring that later lists override earlier ones in case of duplicates.
 * Handles all types of head elements, including title, meta, link, etc.
 *
 * @param lists - Multiple lists of JSX head elements, where the first argument is the parent and the rest are children in order.
 * @returns The combined list with later lists overriding duplicates from earlier ones.
 */
export declare function mergeHeadElements(...lists: any[]): any[];
/**
 * Deletes all elements in the head with a specific data attribute.
 *
 * @param attributeName - The name of the data attribute to search for.
 * @param attributeValue - The specific value of the data attribute to match (optional).
 */
export declare function deleteHeadTagsByDataAttribute(attributeName: string, attributeValue?: string): void;
/**
 * Returns resolved array of meta data elements.
 *
 *
 * @param matchedRoutes  - Array of all matches.
 * @param routeData  - Data returned from Router.
 * @param location  - The current pathname and query string, used to find each route's own entry.
 * @returns List of all meta tags for the matched location.
 */
export declare function getMetaData(matchedRoutes: any, routeData: any, location?: {
    pathname?: string;
    search?: string;
}): any[];
