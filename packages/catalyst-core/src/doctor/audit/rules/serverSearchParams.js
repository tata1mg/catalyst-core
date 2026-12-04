import { ERROR_CODES } from "../../../errors/index.js"
import { isFunction, memberName, propertyName, traverse } from "../ast.js"

// On the server RouterDataProvider passes req.query as searchParams
// (RouterDataProvider.tsx:108): a plain object, so get/has/getAll throw.
const METHODS = new Set(["get", "has", "getAll"])

/** Names a parameter pattern binds to its searchParams property. */
function searchParamsNames(pattern, names) {
    if (pattern?.type !== "ObjectPattern") return
    for (const property of pattern.properties) {
        if (property.type !== "ObjectProperty" || propertyName(property) !== "searchParams") continue
        const value = property.value.type === "AssignmentPattern" ? property.value.left : property.value
        if (value.type === "Identifier") names.add(value.name)
    }
}

/** Calls of searchParams.get/has/getAll inside one serverFetcher. */
function methodCalls(fn) {
    const names = new Set()
    const props = new Set()
    const [first] = fn.params
    const param = first?.type === "AssignmentPattern" ? first.left : first
    if (param?.type === "Identifier") props.add(param.name)
    else searchParamsNames(param, names)
    const declared = new Set()
    const calls = []
    traverse(fn.body, (node) => {
        if (node.type === "VariableDeclarator") {
            if (node.init?.type === "Identifier" && props.has(node.init.name))
                searchParamsNames(node.id, names)
            else if (node.id.type === "Identifier") declared.add(node.id.name)
        } else if (
            (node.type === "CallExpression" || (node.type === "OptionalCallExpression" && !node.optional)) &&
            METHODS.has(memberName(node.callee))
        ) {
            const target = node.callee.object
            if (target.type === "Identifier" && names.has(target.name))
                calls.push({ node, name: target.name })
            else if (
                memberName(target) === "searchParams" &&
                target.object.type === "Identifier" &&
                props.has(target.object.name)
            )
                calls.push({ node })
        }
    })
    // A same-named variable declared inside may be a real URLSearchParams.
    return calls.filter(({ name }) => !declared.has(name)).map(({ node }) => node)
}

/** @type {import("../walk.js").Rule} */
export default {
    code: ERROR_CODES.AUDIT_SERVER_SEARCH_PARAMS_METHOD,
    wants: (file) => file.text.includes("serverFetcher") && file.text.includes("searchParams"),
    create({ report }) {
        return {
            visit(file) {
                const fetchers = []
                const functions = new Map()
                return {
                    AssignmentExpression(node) {
                        if (memberName(node.left) === "serverFetcher") fetchers.push(node.right)
                    },
                    FunctionDeclaration(node) {
                        if (node.id) functions.set(node.id.name, node)
                    },
                    VariableDeclarator(node) {
                        if (node.id.type === "Identifier" && isFunction(node.init))
                            functions.set(node.id.name, node.init)
                    },
                    exit() {
                        for (let value of fetchers) {
                            while (value.type === "AssignmentExpression") value = value.right
                            const fn = value.type === "Identifier" ? functions.get(value.name) : value
                            if (!isFunction(fn)) continue
                            for (const call of methodCalls(fn))
                                report(
                                    file,
                                    call,
                                    `serverFetcher calls searchParams.${memberName(call.callee)}(), which does not exist on the server`
                                )
                        }
                    },
                }
            },
        }
    },
}
