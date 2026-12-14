import { readFileSync } from "node:fs"
import path from "node:path"
import { requireFromVite } from "../vite/toolchain.js"

const normalizeLine = (text) => text?.trim().replace(/;$/, "").trimEnd().replace(/\s+/g, " ")

export function matchesSourceLine(file, line, quotedLine) {
    try {
        const sourceLine = readFileSync(file, "utf8").split(/\r?\n/)[line - 1]
        return normalizeLine(sourceLine) === normalizeLine(quotedLine)
    } catch {
        return false
    }
}

export function locateQuotedLine(file, quotedLine) {
    try {
        const lines = readFileSync(file, "utf8").split(/\r?\n/)
        const quoted = normalizeLine(quotedLine)
        const index = lines.findIndex((line) => normalizeLine(line) === quoted)
        if (index !== -1 && index === lines.findLastIndex((line) => normalizeLine(line) === quoted))
            return index + 1
    } catch {
        // Virtual or unreadable file. Keep the tool's own frame in this case.
    }
}

/**
 * Recover an on-disk line, not the bundler's position in transformed JS.
 * Use the parser shipped with the selected Vite rather than pattern-matching
 * imports inside comments, strings, or JSX text. A parse failure is no location.
 * @param {string} file Absolute importer path
 * @param {{ specifier?: string, binding?: string, exporter?: string, sourceLine?: string }} cause
 * @param {"rollup"|"rolldown"} bundler
 */
export function locateImport(file, { specifier, binding, exporter, sourceLine }, bundler) {
    if (!file || (!specifier && !binding)) return
    try {
        const source = readFileSync(file, "utf8")
        const lines = source.split(/\r?\n/)
        const lineAt = (offset) => source.slice(0, offset).split("\n").length
        const ast = parseSource(file, source, bundler)
        if (!ast) return

        const candidates = []
        for (const node of importNodes(ast)) {
            if (node.importKind === "type" || node.exportKind === "type") continue
            const from = node.source?.value
            if (typeof from !== "string") continue
            if (specifier === from) {
                candidates.push({ line: lineAt(node.source.start), node, from })
            } else if (binding) {
                for (const item of node.specifiers || []) {
                    if (item.importKind === "type" || item.exportKind === "type") continue
                    const imported = item.imported || item.local
                    const name =
                        item.type === "ImportDefaultSpecifier"
                            ? "default"
                            : item.type === "ImportSpecifier" || item.type === "ExportSpecifier"
                              ? (imported.name ?? imported.value)
                              : undefined
                    if (name === binding) candidates.push({ line: lineAt(item.start), node, from })
                }
            }
        }

        // A quoted source line can identify one of several candidates even if
        // the printed line number or the module path changed during bundling.
        if (sourceLine) {
            const quoted = normalizeLine(sourceLine)
            const matching = candidates.filter(({ node }) =>
                lines
                    .slice(lineAt(node.start) - 1, lineAt(node.end))
                    .some((line) => normalizeLine(line) === quoted)
            )
            if (matching.length === 1) return matching[0].line
        }
        const matching = binding
            ? candidates.filter(({ from }) => matchesExporter(file, from, exporter))
            : candidates
        if (matching.length === 1) return matching[0].line
    } catch {
        // A missing file, unsupported source or parser must not hide the error.
    }
}

function parseSource(file, source, bundler) {
    if (bundler === "rollup") return requireFromVite("rollup/parseAst").parseAst(source, { jsx: true })
    const lang = /\.[cm]?js$/.test(file) ? "jsx" : undefined
    const result = requireFromVite("rolldown/utils").parseSync(file, source, { lang })
    return result.errors.length ? undefined : result.program
}

function* importNodes(program) {
    const todo = [program]
    while (todo.length) {
        const node = todo.pop()
        if (
            [
                "ImportDeclaration",
                "ImportExpression",
                "ExportNamedDeclaration",
                "ExportAllDeclaration",
            ].includes(node.type)
        ) {
            yield node
        }
        for (const value of Object.values(node)) {
            if (Array.isArray(value)) todo.push(...value.filter((child) => child?.type))
            else if (value?.type) todo.push(value)
        }
    }
}

function matchesExporter(file, specifier, exporter) {
    if (!exporter) return false
    if (specifier === exporter) return true
    if (!specifier.startsWith(".") && !path.isAbsolute(specifier)) return false
    const imported = path.resolve(path.dirname(file), specifier)
    const stem = exporter.replace(/\.[cm]?[jt]sx?$/, "")
    return imported === exporter || imported === stem || path.join(imported, "index") === stem
}
