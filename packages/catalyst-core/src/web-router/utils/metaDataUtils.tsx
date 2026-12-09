import React from "react"
import type { Params } from "react-router"
import { generateRouteKey } from "../components/RouterDataProvider.jsx"
import type { RoutesData } from "../components/RouterDataProvider.jsx"

/**
 * Second argument of a page's `setMetaData(routeData, route)`: the route that defines the
 * function, with its own entry from the route-data map.
 */
export interface SetMetaDataRoute {
    /** This route's fetched data; undefined until it has an entry. */
    data: any
    /** This route's fetcher error; undefined until it has an entry. */
    error: any
    isFetching: boolean
    isFetched: boolean
    /** The matched URL params. */
    params: Params
    location: { pathname: string; search: string }
}

/**
 * A page's `setMetaData` static. `routeData` is the whole route-data map, keyed by path plus query.
 */
export type SetMetaData = (routeData: RoutesData, route: SetMetaDataRoute) => any

/**
 * Builds the second argument of `setMetaData` for one matched route.
 *
 * @param match - The route match the setMetaData belongs to.
 * @param routeData - The route-data map.
 * @param location - The current pathname and query string.
 */
export function getSetMetaDataRoute(
    match: any,
    routeData: any,
    location: { pathname?: string; search?: string } = {}
): SetMetaDataRoute {
    const { pathname = "", search = "" } = location
    const entry = routeData?.[generateRouteKey(match, search)]
    return {
        data: entry?.data,
        error: entry?.error,
        isFetching: entry?.isFetching ?? false,
        isFetched: entry?.isFetched ?? false,
        params: match?.params ?? {},
        location: { pathname, search },
    }
}
/**
 * Merges multiple lists of head elements, ensuring that later lists override earlier ones in case of duplicates.
 * Handles all types of head elements, including title, meta, link, etc.
 *
 * @param lists - Multiple lists of JSX head elements, where the first argument is the parent and the rest are children in order.
 * @returns The combined list with later lists overriding duplicates from earlier ones.
 */
export function mergeHeadElements(...lists: any[]): any[] {
    const elementMap = new Map()

    /**
     * Function to get a unique key for a head element based on its type and attributes.
     * @param element - The head element from which to derive a key.
     * @returns A unique key representing the element.
     */
    const getKey = (element: any) => {
        const { type, props } = element

        if (type === "title") {
            return "title" // Only one title should exist in a document
        }

        // For meta tags, use 'name' or 'property' as unique identifiers
        if (type === "meta") {
            if (props.charset) {
                return "charset" // Charset should be unique in a document
            }
            return props.name || props.property || props["http-equiv"] || props.httpEquiv || ""
        }

        // For link tags, use 'rel' as a unique identifier
        // if (type === "link") {
        //   return props.rel || "";
        // }

        // Create a unique representation for other types of elements
        return `${type}:${Object.entries(props)
            .map(([key, value]) => `${key}=${value}`)
            .join(",")}`
    }

    // Loop through all the lists, ensuring later lists override earlier ones
    lists?.forEach((list) => {
        list?.forEach((element: any) => {
            const key = getKey(element)
            if (key) {
                elementMap.set(key, element) // Overwrite earlier elements with later ones
            }
        })
    })

    // Return the combined list of head elements
    return Array.from(elementMap.values())
}

/**
 * Deletes all elements in the head with a specific data attribute.
 *
 * @param attributeName - The name of the data attribute to search for.
 * @param attributeValue - The specific value of the data attribute to match (optional).
 */
export function deleteHeadTagsByDataAttribute(attributeName: string, attributeValue?: string) {
    const head = document.head
    const tagsToDelete: any[] = []

    // Iterate over all children in the head section
    Array.from(head.children).forEach((element) => {
        const hasAttribute = element.hasAttribute(`data-${attributeName}`)

        // If a specific attribute value is provided, check for it
        if (attributeValue && hasAttribute) {
            const matchesValue = element.getAttribute(`data-${attributeName}`) === attributeValue
            if (matchesValue) {
                tagsToDelete.push(element)
            }
        } else if (hasAttribute) {
            // If no specific value, just check if the attribute is present
            tagsToDelete.push(element)
        }
    })

    // Delete all the tags that matched the attribute condition
    tagsToDelete.forEach((tag) => {
        head.removeChild(tag)
    })
}

/**
 * Returns resolved array of meta data elements.
 *
 *
 * @param matchedRoutes  - Array of all matches.
 * @param routeData  - Data returned from Router.
 * @param location  - The current pathname and query string, used to find each route's own entry.
 * @returns List of all meta tags for the matched location.
 */

export function getMetaData(
    matchedRoutes: any,
    routeData: any,
    location?: { pathname?: string; search?: string }
): any[] {
    let allTags: any[] = []
    try {
        matchedRoutes?.forEach?.((match: any) => {
            const setMetaData = match?.route?.component?.setMetaData
            if (setMetaData) {
                let tags = setMetaData(routeData, getSetMetaDataRoute(match, routeData, location))
                allTags = [...allTags, tags]
            }
        })
        if (Array.isArray(allTags) && allTags.length > 0) {
            let mergedTags = mergeHeadElements(...allTags)
            allTags = mergedTags.map((el, index) =>
                React.cloneElement(el, { "data-catalyst": true, key: index })
            )
        }
    } catch (er) {
        console.log("meta tags error is ===>", er)
    }

    return allTags
}
