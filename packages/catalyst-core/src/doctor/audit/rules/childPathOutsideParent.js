import { ERROR_CODES } from "../../../errors/index.js"
import { propertyName, stringValue } from "../ast.js"

// React Router's flattenRoutes (run by every matchRoutes call) throws when an
// absolute child path does not start with its parent's full path.
const joinPaths = (parent, child) => `${parent}/${child}`.replace(/\/\/+/g, "/")

/**
 * Check one array of route objects. A parent path of null is unknown: the array
 * may be mounted anywhere, so only paths below an absolute one are judged.
 */
function checkRoutes(array, parentPath, onError) {
    for (const route of array.elements) {
        if (route?.type !== "ObjectExpression") continue
        const properties = new Map()
        for (const property of route.properties) {
            if (property.type === "ObjectProperty") properties.set(propertyName(property), property)
        }
        const pathProperty = properties.get("path")
        if (!pathProperty && route.properties.some((property) => property.type === "SpreadElement")) continue
        const relative = pathProperty ? stringValue(pathProperty.value) : ""
        // An unknown path, or an optional segment (React Router skips the check below one), ends the walk.
        if (relative === undefined || relative.includes("?")) continue
        let fullPath
        if (relative.startsWith("/")) {
            if (parentPath !== null && !relative.startsWith(parentPath)) {
                onError(pathProperty, relative, parentPath)
                continue
            }
            fullPath =
                parentPath === null ? relative : joinPaths(parentPath, relative.slice(parentPath.length))
        } else fullPath = parentPath === null ? null : joinPaths(parentPath, relative)
        const children = properties.get("children")?.value
        if (children?.type === "ArrayExpression") checkRoutes(children, fullPath, onError)
    }
}

/** @type {import("../walk.js").Rule} */
export default {
    code: ERROR_CODES.AUDIT_CHILD_PATH_OUTSIDE_PARENT,
    wants: (file) => file.route,
    create({ report }) {
        return {
            visit(file) {
                let walkedUntil = -1
                return {
                    ArrayExpression(node) {
                        if (node.start < walkedUntil) return
                        walkedUntil = node.end
                        checkRoutes(node, null, (property, path, parentPath) =>
                            report(
                                file,
                                property,
                                `child path "${path}" is absolute but does not start with its parent's path "${parentPath}"`
                            )
                        )
                    },
                }
            },
        }
    },
}
