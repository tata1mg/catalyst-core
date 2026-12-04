import { ERROR_CODES } from "../../../errors/index.js"
import { memberName, propertyName, stringValue, traverse } from "../ast.js"

// RouterDataProvider.tsx:144-159 calls fetchers only after load() on
// route.component || route.Component || route.element, and only split() adds
// load(); an element is a React element, never loadable. metaDataUtils.tsx:102
// reads setMetaData from route.component alone.
const STATICS = ["serverFetcher", "clientFetcher", "setMetaData"]
const MENTIONS = new RegExp(STATICS.join("|"))
const ROUTE_KEYS = ["component", "Component", "element"]

/**
 * @typedef {object} FileFacts
 * @property {Map<string, Set<string>>} statics - component name -> statics assigned to it
 * @property {Map<string, Set<string>>} exports - export name -> local names it may hold
 */

function addTo(map, key, value) {
    if (!map.has(key)) map.set(key, new Set())
    map.get(key).add(value)
}

const identifierNames = (node) => {
    const names = []
    traverse(node, (child) => child.type === "Identifier" && names.push(child.name))
    return names
}

/** The specifier of `split(() => import("x"))`, or undefined. */
function splitSource(call) {
    if (call?.type !== "CallExpression" || call.callee.type !== "Identifier" || call.callee.name !== "split")
        return undefined
    const loader = call.arguments[0]
    let body = loader?.body
    if (body?.type === "BlockStatement" && body.body.length === 1 && body.body[0].type === "ReturnStatement")
        body = body.body[0].argument
    return body?.type === "CallExpression" && body.callee.type === "Import"
        ? stringValue(body.arguments[0])
        : undefined
}

/** @type {import("../walk.js").Rule} */
export default {
    code: ERROR_CODES.AUDIT_ROUTE_FETCHERS_UNREACHABLE,
    wants: (file) => file.route || MENTIONS.test(file.text),
    create({ report, resolve }) {
        /** @type {Map<import("../walk.js").SourceFile, FileFacts>} */
        const facts = new Map()
        const routeFiles = []
        const staticsOf = (file, exportName) => {
            const fileFacts = facts.get(file)
            const found = new Set()
            for (const local of fileFacts?.exports.get(exportName) ?? [])
                for (const name of fileFacts.statics.get(local) ?? []) found.add(name)
            return found
        }
        return {
            visit(file) {
                const fileFacts = { statics: new Map(), exports: new Map() }
                facts.set(file, fileFacts)
                const imports = new Map()
                const splits = new Map()
                const refs = []
                if (file.route) routeFiles.push({ file, imports, splits, refs, statics: fileFacts.statics })
                return {
                    AssignmentExpression(node) {
                        const name = memberName(node.left)
                        if (STATICS.includes(name) && node.left.object.type === "Identifier")
                            addTo(fileFacts.statics, node.left.object.name, name)
                    },
                    ExportDefaultDeclaration({ declaration }) {
                        const names = declaration.id ? [declaration.id.name] : identifierNames(declaration)
                        for (const name of names) addTo(fileFacts.exports, "default", name)
                    },
                    ExportNamedDeclaration({ declaration, specifiers, source }) {
                        if (source) return
                        if (declaration?.type === "VariableDeclaration") {
                            for (const { id } of declaration.declarations)
                                if (id.type === "Identifier") addTo(fileFacts.exports, id.name, id.name)
                        } else if (declaration?.id)
                            addTo(fileFacts.exports, declaration.id.name, declaration.id.name)
                        for (const { local, exported } of specifiers)
                            addTo(fileFacts.exports, exported.name ?? exported.value, local.name)
                    },
                    ImportDeclaration(node) {
                        if (!file.route) return
                        for (const specifier of node.specifiers) {
                            if (specifier.type === "ImportNamespaceSpecifier") continue
                            const imported =
                                specifier.type === "ImportDefaultSpecifier"
                                    ? "default"
                                    : (specifier.imported.name ?? specifier.imported.value)
                            imports.set(specifier.local.name, { source: node.source.value, imported })
                        }
                    },
                    VariableDeclarator(node) {
                        const source = file.route && node.id.type === "Identifier" && splitSource(node.init)
                        if (source) splits.set(node.id.name, source)
                    },
                    ObjectExpression(node) {
                        // A spread may hold a key that takes precedence.
                        if (!file.route || node.properties.some((p) => p.type === "SpreadElement")) return
                        const byKey = new Map(
                            node.properties
                                .filter((p) => p.type === "ObjectProperty")
                                .map((p) => [propertyName(p), p])
                        )
                        const key = ROUTE_KEYS.find((k) => byKey.has(k))
                        if (!key) return
                        const property = byKey.get(key)
                        const value = property.value
                        const name =
                            key === "element"
                                ? value.type === "JSXElement" &&
                                  value.openingElement.name.type === "JSXIdentifier" &&
                                  value.openingElement.name.name
                                : value.type === "Identifier" && value.name
                        if (name) refs.push({ property, key, name })
                    },
                }
            },
            finish() {
                for (const { file, imports, splits, refs, statics } of routeFiles) {
                    for (const { property, key, name } of refs) {
                        const split = splits.has(name)
                        const from = split ? splits.get(name) : imports.get(name)?.source
                        let found
                        if (from) {
                            const target = resolve(file, from)
                            found = target
                                ? staticsOf(target, split ? "default" : imports.get(name).imported)
                                : null
                        } else found = statics.get(name)
                        const broken = STATICS.filter(
                            (s) =>
                                found?.has(s) &&
                                (s === "setMetaData" ? key !== "component" : key === "element" || !split)
                        )
                        if (!broken.length) continue
                        const reasons = []
                        if (broken.some((s) => s !== "setMetaData"))
                            reasons.push(
                                key === "element"
                                    ? "Catalyst calls fetchers only for a split() page passed as component"
                                    : "it is not created with split()"
                            )
                        if (broken.includes("setMetaData"))
                            reasons.push("Catalyst reads setMetaData only from component")
                        const shown = key === "element" ? `<${name} />` : name
                        report(
                            file,
                            property,
                            `route ${key} ${shown}${from ? ` (from "${from}")` : ""} defines ${broken.join(", ")}, which never run${broken.length > 1 ? "" : "s"}: ${reasons.join(", and ")}`
                        )
                    }
                }
            },
        }
    },
}
