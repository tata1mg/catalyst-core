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
 * @returns List of all meta tags for the matched location.
 */
export declare function getMetaData(matchedRoutes: any, routeData: any): any[];
