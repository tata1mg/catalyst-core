import { readdir, readFile } from "fs/promises"
import path from "path"
import { createRequire } from "module"
import { traverse } from "./ast.js"

/**
 * @typedef {object} SourceFile
 * @property {string} abs
 * @property {string} rel - relative to the project root
 * @property {string} text
 * @property {boolean} route - under src/js/routes/, where Catalyst apps keep their route arrays
 *
 * @typedef {object} Violation
 * @property {string} code - registry code
 * @property {string} file - relative to the project root
 * @property {number} line
 * @property {string} details
 *
 * @typedef {Record<string, (node: any) => void> & {exit?: () => void}} Visitors - handlers by
 *   Babel node type; exit runs once the file has been walked
 *
 * @typedef {object} Audit - what a rule gets to report with
 * @property {(file: SourceFile, node: any, details: string) => void} report
 * @property {(from: SourceFile, specifier: string) => SourceFile | null} resolve - the src file
 *   an import specifier names, through relative paths and package.json _moduleAliases
 *
 * @typedef {object} Rule
 * @property {string} code
 * @property {(file: SourceFile) => boolean} wants - cheap text test; a file no rule wants is never parsed
 * @property {(audit: Audit) => {visit: (file: SourceFile) => Visitors, finish?: () => void}} create
 */

// Vite's resolve.extensions, without .json.
const EXTENSIONS = [".mjs", ".js", ".mts", ".ts", ".jsx", ".tsx"]
const ROUTES_DIR = path.join("src", "js", "routes") + path.sep

// Parallel reads take half the time of sync ones on a 4,800-file app; the cap keeps open files bounded.
const READ_CONCURRENCY = 32

async function discover(dir) {
    const entries = await readdir(dir, { withFileTypes: true })
    const nested = await Promise.all(
        entries.map((entry) => {
            const abs = path.join(dir, entry.name)
            if (entry.isDirectory()) return entry.name === "node_modules" ? [] : discover(abs)
            return entry.isFile() && EXTENSIONS.includes(path.extname(entry.name)) ? [abs] : []
        })
    )
    return nested.flat()
}

async function readAll(paths) {
    const texts = new Array(paths.length)
    let next = 0
    const reader = async () => {
        while (next < paths.length) {
            const i = next++
            texts[i] = await readFile(paths[i], "utf8")
        }
    }
    await Promise.all(Array.from({ length: READ_CONCURRENCY }, reader))
    return texts
}

let babel
// The parser options @vitejs/plugin-react gives Babel for app files.
function parse(file) {
    babel ??= createRequire(import.meta.url)("@babel/parser")
    const ext = path.extname(file.abs)
    const plugins =
        ext === ".ts" || ext === ".mts" ? ["typescript"] : ext === ".tsx" ? ["jsx", "typescript"] : ["jsx"]
    return babel.parse(file.text, { sourceType: "module", allowAwaitOutsideFunction: true, plugins }).program
}

function aliasesOf(project) {
    const aliases = project.readJson("package.json").value?._moduleAliases
    return Object.entries(aliases && typeof aliases === "object" ? aliases : {}).filter(
        ([, target]) => typeof target === "string"
    )
}

/**
 * Parse every src/ file a rule wants, once, and run all rules' visitors over it in one walk.
 * @param {import("../finding.js").Project} project
 * @param {Rule[]} rules
 * @returns {Promise<{files: number, parsed: number, violations: Violation[], unparsable: {file: string, line?: number, message: string}[]}>}
 */
export async function runAudit(project, rules) {
    const paths = await discover(path.join(project.root, "src"))
    const texts = await readAll(paths)
    const files = paths.map((abs, i) => {
        const rel = path.relative(project.root, abs)
        return { abs, rel, text: texts[i], route: rel.startsWith(ROUTES_DIR) }
    })
    const byPath = new Map(files.map((file) => [file.abs, file]))
    const aliases = aliasesOf(project)
    const find = (base) => {
        for (const candidate of [
            base,
            ...EXTENSIONS.map((ext) => base + ext),
            ...EXTENSIONS.map((ext) => path.join(base, `index${ext}`)),
        ])
            if (byPath.has(candidate)) return byPath.get(candidate)
        return null
    }
    const resolve = (from, specifier) => {
        if (specifier.startsWith(".")) return find(path.resolve(path.dirname(from.abs), specifier))
        for (const [name, target] of aliases) {
            if (specifier === name || specifier.startsWith(`${name}/`))
                return find(path.join(project.root, target, specifier.slice(name.length)))
        }
        return null
    }
    const violations = []
    const instances = rules.map((rule) => ({
        rule,
        ...rule.create({
            resolve,
            report: (file, node, details) =>
                violations.push({ code: rule.code, file: file.rel, line: node.loc.start.line, details }),
        }),
    }))

    const unparsable = []
    let parsed = 0
    for (const file of files) {
        const wanted = instances.filter(({ rule }) => rule.wants(file))
        if (!wanted.length) continue
        let program
        try {
            program = parse(file)
            parsed++
        } catch (error) {
            unparsable.push({ file: file.rel, line: error.loc?.line, message: error.message })
            continue
        }
        const merged = {}
        const exits = []
        for (const { visit } of wanted) {
            const { exit, ...visitors } = visit(file)
            for (const type in visitors) (merged[type] ??= []).push(visitors[type])
            if (exit) exits.push(exit)
        }
        traverse(program, (node) => {
            const handlers = merged[node.type]
            if (handlers) for (const handle of handlers) handle(node)
        })
        for (const exit of exits) exit()
    }
    for (const { finish } of instances) finish?.()
    return { files: files.length, parsed, violations, unparsable }
}
