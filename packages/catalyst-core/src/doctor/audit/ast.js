const SKIP_KEYS = new Set([
    "loc",
    "start",
    "end",
    "extra",
    "leadingComments",
    "trailingComments",
    "innerComments",
])

/** Pre-order walk over a Babel AST. */
export function traverse(root, visit) {
    const stack = [root]
    while (stack.length) {
        const node = stack.pop()
        visit(node)
        const children = []
        for (const key in node) {
            if (SKIP_KEYS.has(key)) continue
            const value = node[key]
            if (Array.isArray(value)) {
                for (const child of value) if (child && typeof child.type === "string") children.push(child)
            } else if (value && typeof value.type === "string") children.push(value)
        }
        for (let i = children.length - 1; i >= 0; i--) stack.push(children[i])
    }
}

export const isFunction = (node) =>
    node?.type === "ArrowFunctionExpression" ||
    node?.type === "FunctionExpression" ||
    node?.type === "FunctionDeclaration"

/** `a` in `{a: 1}` or `{"a": 1}`; null when computed. */
export const propertyName = (property) =>
    property.computed
        ? null
        : property.key.type === "Identifier"
          ? property.key.name
          : property.key.type === "StringLiteral"
            ? property.key.value
            : null

/** `b` in `a.b` or `a?.b`; null otherwise. */
export const memberName = (node) =>
    (node?.type === "MemberExpression" || node?.type === "OptionalMemberExpression") &&
    !node.computed &&
    node.property.type === "Identifier"
        ? node.property.name
        : null

/** The value of a string literal or an expression-free template literal; undefined otherwise. */
export function stringValue(node) {
    if (node?.type === "StringLiteral") return node.value
    if (node?.type === "TemplateLiteral" && !node.expressions.length) return node.quasis[0].value.cooked
    return undefined
}
