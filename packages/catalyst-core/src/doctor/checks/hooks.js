import { readFileSync, statSync } from "fs"
import path from "path"
import { createRequire } from "module"
import { createError, ERROR_CODES } from "../../errors/index.js"
import {
    validateConfigureStore,
    validateCustomDocument,
    validateGetRoutes,
    validateMiddleware,
    validatePreInitServer,
} from "../../server/utils/validator.js"
import { failed, inconclusive, passed } from "../finding.js"

const isClass = (value) =>
    typeof value === "function" && /^class\b/.test(Function.prototype.toString.call(value))

// handler.tsx calls the document as CustomDocument(props), which throws for a class.
const validateDocument = (doc) =>
    validateCustomDocument(doc) ??
    (isClass(doc) ? createError(ERROR_CODES.PREFLIGHT_CUSTOM_DOCUMENT_NOT_FUNCTION) : null)

/**
 * The app exports Catalyst reads at boot, one row per file.
 * - loadedBy: preServerInit (scripts/preServerInit.js, node-loader, before config env is loaded),
 *   expressServer (server/expressServer.ts, node-loader) or vite (renderer/handler.tsx via @catalyst/template).
 * - required: a missing file fails the import, so it is judged as a missing export.
 * - when: the guard at the call site; the validator runs only if it holds.
 */
export const HOOKS = [
    {
        id: "hook-preServerInit",
        file: "server/index.js",
        loadedBy: "preServerInit",
        exportName: "preServerInit",
        required: false,
        when: (value) => value !== undefined,
        validate: validatePreInitServer,
    },
    {
        id: "hook-addMiddlewares",
        file: "server/server.js",
        loadedBy: "expressServer",
        exportName: "addMiddlewares",
        required: true,
        validate: validateMiddleware,
    },
    {
        id: "hook-getRoutes",
        file: "src/js/routes/utils",
        loadedBy: "vite",
        exportName: "getRoutes",
        required: true,
        validate: validateGetRoutes,
    },
    {
        id: "hook-document",
        file: "server/document",
        loadedBy: "vite",
        exportName: "default",
        required: true,
        when: Boolean,
        validate: validateDocument,
    },
    {
        // vite.config.js optionalTemplateStorePlugin serves a stub store when the file is missing.
        id: "hook-store",
        file: "src/js/store/index.js",
        loadedBy: "vite",
        exportName: "default",
        required: false,
        validate: validateConfigureStore,
    },
]

// Vite's default resolve.extensions; vite.config.js keeps them.
const VITE_EXTENSIONS = [".mjs", ".js", ".mts", ".ts", ".jsx", ".tsx", ".json"]
const SOURCE_EXTENSIONS = [".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts"]

const isFile = (file) => statSync(file, { throwIfNoEntry: false })?.isFile() ?? false

/** @returns {string | null} absolute path of the file the loader reads for this row */
export function resolveHookFile(root, hook) {
    const base = path.join(root, hook.file)
    if (path.extname(hook.file)) return isFile(base) ? base : null
    const candidates = [
        ...VITE_EXTENSIONS.map((ext) => base + ext),
        ...VITE_EXTENSIONS.map((ext) => path.join(base, `index${ext}`)),
    ]
    return candidates.find(isFile) ?? null
}

/**
 * What an export holds, in the classes the validators and call-site guards tell apart.
 * @typedef {"undefined" | "falsy" | "truthy" | "function" | "class"} ValueKind
 * @typedef {{kind: ValueKind, line?: number} | {unknown: string, line?: number}} ExportShape
 */

/** A value of each kind, for running the real validators on. */
const STAND_IN = {
    undefined: undefined,
    falsy: null,
    truthy: {},
    function: () => {},
    class: class {},
}

const SAYS = {
    undefined: "is missing",
    falsy: "is a falsy value",
    truthy: "is not a function",
    function: "is a function",
    class: "is a class, which cannot be called as a function",
}

const label = (hook) => (hook.exportName === "default" ? "the default export" : hook.exportName)

/**
 * Turn what a loader found (or would find) into a finding, through the same
 * guard and validator the server applies.
 * @param {import("../finding.js").Check} check
 * @param {object} hook - a HOOKS row
 * @param {string} root
 * @param {string | null} file - resolved path, null when the file is missing
 * @param {ExportShape} shape
 * @param {string} hint - appended to an inconclusive message
 */
export function judge(check, hook, root, file, shape, hint) {
    if (!file && !hook.required) return passed(check, `${hook.file} not found, which Catalyst allows`)
    const rel = file ? path.relative(root, file) : hook.file
    const location = { file: rel, ...(shape?.line && { line: shape.line }) }
    if (shape && "unknown" in shape)
        return inconclusive(
            check,
            `${rel}: cannot tell what ${label(hook)} is (${shape.unknown}). ${hint}`,
            location
        )
    const kind = file ? shape.kind : "undefined"
    const value = STAND_IN[kind]
    if (file && hook.when && !hook.when(value))
        return passed(check, `${rel}: ${label(hook)} ${SAYS[kind]}, which Catalyst allows`)
    const error = hook.validate(value)
    if (!error) return passed(check, `${rel}: ${label(hook)} is a function`)
    const where = location.line ? `${rel}:${location.line}` : rel
    const details = file
        ? `${where}: ${label(hook)} ${SAYS[kind]}`
        : `No ${hook.file}${path.extname(hook.file) ? "" : ".*"} file found`
    return failed(check, createError(error.code, { details }), location)
}

let parser
function parse(file) {
    parser ??= createRequire(import.meta.url)("@babel/parser")
    const ext = path.extname(file)
    const plugins =
        ext === ".ts" || ext === ".mts" ? ["typescript"] : ext === ".tsx" ? ["typescript", "jsx"] : ["jsx"]
    return parser.parse(readFileSync(file, "utf8"), { sourceType: "module", plugins })
}

/** Names bound by a declaration pattern: `{a, b: [c]}` -> a, c. */
function patternNames(node) {
    if (!node) return []
    switch (node.type) {
        case "Identifier":
            return [node.name]
        case "ObjectPattern":
            return node.properties.flatMap((p) =>
                patternNames(p.type === "RestElement" ? p.argument : p.value)
            )
        case "ArrayPattern":
            return node.elements.flatMap(patternNames)
        case "AssignmentPattern":
            return patternNames(node.left)
        case "RestElement":
            return patternNames(node.argument)
        default:
            return []
    }
}

/** Every name assigned anywhere in the file, and whether it uses module.exports / exports. */
function scan(ast) {
    const assigned = new Set()
    let commonJs = false
    const visit = (node) => {
        if (Array.isArray(node)) return node.forEach(visit)
        if (!node || typeof node.type !== "string") return
        if (node.type === "AssignmentExpression") patternNames(node.left).forEach((n) => assigned.add(n))
        if (node.type === "UpdateExpression") patternNames(node.argument).forEach((n) => assigned.add(n))
        if (
            (node.type === "ForInStatement" || node.type === "ForOfStatement") &&
            node.left.type !== "VariableDeclaration"
        )
            patternNames(node.left).forEach((n) => assigned.add(n))
        if (
            node.type === "MemberExpression" &&
            node.object.type === "Identifier" &&
            (node.object.name === "exports" ||
                (node.object.name === "module" && node.property.name === "exports"))
        )
            commonJs = true
        for (const key in node) {
            if (key !== "loc" && key !== "leadingComments" && key !== "trailingComments") visit(node[key])
        }
    }
    visit(ast.program)
    return { assigned, commonJs }
}

/** Top-level bindings: name -> what it was declared as. */
function bindings(body) {
    const scope = new Map()
    for (const statement of body) {
        const decl =
            statement.type.startsWith("Export") && statement.declaration ? statement.declaration : statement
        if (decl.type === "ImportDeclaration" && decl.importKind !== "type") {
            for (const s of decl.specifiers) {
                const imported =
                    s.type === "ImportDefaultSpecifier"
                        ? "default"
                        : s.type === "ImportNamespaceSpecifier"
                          ? null
                          : (s.imported.name ?? s.imported.value)
                if (s.importKind !== "type") scope.set(s.local.name, { import: decl.source.value, imported })
            }
        } else if (decl.type === "VariableDeclaration") {
            for (const d of decl.declarations) {
                if (d.id.type === "Identifier") scope.set(d.id.name, { init: d.init })
                else for (const name of patternNames(d.id)) scope.set(name, { pattern: true })
            }
        } else if ((decl.type === "FunctionDeclaration" || decl.type === "ClassDeclaration") && decl.id) {
            scope.set(decl.id.name, { init: decl })
        }
    }
    return scope
}

const WRAPPERS = new Set([
    "TSAsExpression",
    "TSSatisfiesExpression",
    "TSNonNullExpression",
    "TSTypeAssertion",
    "ParenthesizedExpression",
])

const OBJECTS = new Set(["ObjectExpression", "ArrayExpression", "RegExpLiteral", "JSXElement", "JSXFragment"])

/**
 * What an expression evaluates to, or why that can't be read without running it.
 * @returns {ExportShape}
 */
function classify(node, ctx, depth = 0) {
    while (node && WRAPPERS.has(node.type)) node = node.expression
    if (!node) return { kind: "undefined" }
    if (depth > 20) return { unknown: "too many indirections" }
    switch (node.type) {
        case "ArrowFunctionExpression":
        case "FunctionExpression":
        case "FunctionDeclaration":
            return { kind: "function" }
        case "ClassExpression":
        case "ClassDeclaration":
            return { kind: "class" }
        case "StringLiteral":
        case "NumericLiteral":
        case "BooleanLiteral":
            return { kind: node.value ? "truthy" : "falsy" }
        case "BigIntLiteral":
            return { kind: BigInt(node.value) ? "truthy" : "falsy" }
        case "NullLiteral":
            return { kind: "falsy" }
        case "TemplateLiteral":
            if (node.quasis.some((q) => q.value.cooked)) return { kind: "truthy" }
            return node.expressions.length ? { unknown: "a template string" } : { kind: "falsy" }
        case "Identifier": {
            const binding = ctx.scope.get(node.name)
            if (!binding)
                return node.name === "undefined"
                    ? { kind: "undefined" }
                    : { unknown: `the global ${node.name}` }
            if (ctx.assigned.has(node.name)) return { unknown: `${node.name} is reassigned` }
            if (binding.pattern) return { unknown: `${node.name} comes from destructuring` }
            if ("import" in binding) {
                if (binding.imported === null) return { kind: "truthy" }
                return fromModule(binding.import, binding.imported, ctx)
            }
            return classify(binding.init, ctx, depth + 1)
        }
        default:
            if (OBJECTS.has(node.type)) return { kind: "truthy" }
            return { unknown: `a ${node.type.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()}` }
    }
}

/** The one file a relative import can mean, or null if none or several match. */
function resolveImport(from, spec) {
    const base = path.resolve(path.dirname(from), spec)
    if (isFile(base)) return base
    const stem = base.slice(0, base.length - path.extname(base).length)
    const candidates = new Set([
        ...SOURCE_EXTENSIONS.map((ext) => base + ext),
        ...SOURCE_EXTENSIONS.map((ext) => stem + ext),
        ...SOURCE_EXTENSIONS.map((ext) => path.join(base, `index${ext}`)),
    ])
    const found = [...candidates].filter(isFile)
    return found.length === 1 ? found[0] : null
}

function fromModule(spec, name, ctx) {
    if (!spec.startsWith(".")) return { unknown: `it comes from "${spec}"` }
    const target = resolveImport(ctx.file, spec)
    if (!target) return { unknown: `cannot tell which file "${spec}" is` }
    const { kind, unknown } = readExport(target, name, ctx.loadedBy, ctx.seen)
    return kind ? { kind } : { unknown }
}

/**
 * Read one export of a file from its source alone. Any shape it can't settle
 * is unknown, never a guess.
 * @param {string} file
 * @param {string} name - export name, "default" for the default export
 * @param {string} loadedBy - HOOKS loadedBy
 * @returns {ExportShape}
 */
export function readExport(file, name, loadedBy, seen = new Set()) {
    if (seen.has(file)) return { unknown: "an import cycle" }
    let ast
    try {
        ast = parse(file)
    } catch (error) {
        return { unknown: `${path.basename(file)} does not parse: ${error.message}` }
    }
    const body = ast.program.body
    const { assigned, commonJs } = scan(ast)
    const esm = body.some((s) => s.type === "ImportDeclaration" || s.type.startsWith("Export"))
    if (commonJs && !esm) {
        // node-loader exposes module.exports only as the default export; Vite cannot load it at all.
        if (loadedBy !== "vite" && name !== "default") return { kind: "undefined" }
        return { unknown: "it is a CommonJS module" }
    }
    const ctx = { file, loadedBy, seen: new Set([...seen, file]), scope: bindings(body), assigned }
    const at = (statement, shape) => ({ ...shape, line: statement.loc.start.line })
    const stars = []
    for (const statement of body) {
        if (statement.type === "TSExportAssignment") return { unknown: "it uses export =" }
        if (statement.type === "ExportDefaultDeclaration" && name === "default") {
            const d = statement.declaration
            if (d.id && assigned.has(d.id.name))
                return at(statement, { unknown: `${d.id.name} is reassigned` })
            return at(statement, classify(d, ctx))
        }
        if (statement.type === "ExportAllDeclaration" && statement.exportKind !== "type")
            stars.push(statement)
        if (statement.type !== "ExportNamedDeclaration" || statement.exportKind === "type") continue
        const d = statement.declaration
        if (d?.type === "VariableDeclaration") {
            for (const v of d.declarations) {
                if (!patternNames(v.id).includes(name)) continue
                if (v.id.type !== "Identifier")
                    return at(statement, { unknown: `${name} comes from destructuring` })
                if (assigned.has(name)) return at(statement, { unknown: `${name} is reassigned` })
                return at(statement, classify(v.init, ctx))
            }
        } else if (d?.id?.name === name) {
            if (assigned.has(name)) return at(statement, { unknown: `${name} is reassigned` })
            if (d.type === "FunctionDeclaration" || d.type === "ClassDeclaration")
                return at(statement, classify(d, ctx))
            return at(statement, { unknown: `a ${d.type}` })
        }
        for (const s of statement.specifiers ?? []) {
            if (s.exportKind === "type" || (s.exported.name ?? s.exported.value) !== name) continue
            if (s.type === "ExportNamespaceSpecifier") return at(statement, { kind: "truthy" })
            if (statement.source)
                return at(statement, fromModule(statement.source.value, s.local.name ?? s.local.value, ctx))
            return at(statement, classify(s.local, ctx))
        }
    }
    if (name === "default") return { kind: "undefined" }
    const found = stars
        .map((s) => fromModule(s.source.value, name, ctx))
        .filter((shape) => shape.kind !== "undefined")
    if (found.length > 1) return { unknown: `more than one export * provides ${name}` }
    return found[0] ?? { kind: "undefined" }
}

const STATIC_HINT = "Run catalyst doctor --deep to load it."

/** @type {import("../finding.js").Check[]} */
export const HOOK_CHECKS = HOOKS.map((hook) => ({
    id: hook.id,
    tier: "doctor",
    severity: "error",
    run(project) {
        const file = resolveHookFile(project.root, hook)
        const shape = file && readExport(file, hook.exportName, hook.loadedBy)
        return [judge(this, hook, project.root, file, shape, STATIC_HINT)]
    },
}))
