import path from "path"
import { createHash } from "crypto"

/**
 * Rollup hoisted each entry's transitive static imports into the entry itself,
 * so the browser requested the whole static import tree at once. Rolldown does
 * not (`output.hoistTransitiveImports` is "not implemented yet", see
 * rolldown#10820). Catalyst sets `build.modulePreload: false` and writes its own
 * HTML, so without hoisting every level of the import tree costs one more
 * network round trip before the page can hydrate.
 *
 * For every entry and dynamic-entry chunk, this appends `import"./x.js";` for
 * each chunk in its static import closure that it does not import directly.
 * Those chunks load anyway; the browser now just asks for them up front. A
 * chunk whose closure contains itself (a chunk cycle) is left alone, so module
 * evaluation order cannot change.
 *
 * The hoisted chunks are also added to `chunk.imports`, as Rollup did, so the
 * Vite manifest and asset-categories.json see them. Without that, a vendor
 * reached only through `app` (e.g. vendor-network) drops out of the head.
 *
 * It runs in generateBundle, after file names are hashed, so a change to this
 * plugin would change file contents without changing their names and cached
 * copies would fail the page's `integrity` checks. augmentChunkHash folds this
 * plugin's own source into every entry and dynamic-entry hash, so changing the
 * plugin renames the chunks it rewrites. Changes to the imported chunks already
 * reach the entry's hash through its import chain.
 *
 * Remove once Rolldown implements hoistTransitiveImports.
 */
export function hoistImportsPlugin() {
    const pluginHash = createHash("sha256").update(hoistImportsPlugin.toString()).digest("hex").slice(0, 8)

    return {
        name: "catalyst:hoist-transitive-imports",
        enforce: "post",
        apply: "build",
        augmentChunkHash(chunk) {
            if (chunk.isEntry || chunk.isDynamicEntry) return pluginHash
        },
        generateBundle(_options, bundle) {
            const chunks = Object.values(bundle).filter((output) => output.type === "chunk")
            const byFileName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]))

            for (const chunk of chunks) {
                if (!chunk.isEntry && !chunk.isDynamicEntry) continue

                const closure = new Set()
                const stack = [...chunk.imports]
                while (stack.length) {
                    const fileName = stack.pop()
                    if (closure.has(fileName)) continue
                    closure.add(fileName)
                    stack.push(...(byFileName.get(fileName)?.imports || []))
                }
                if (closure.has(chunk.fileName)) continue

                // External ids (e.g. a bare `react`) are not chunks of this
                // bundle; a relative import to them would point at nothing.
                const direct = new Set(chunk.imports)
                const missing = [...closure].filter(
                    (fileName) => byFileName.has(fileName) && !direct.has(fileName)
                )
                if (!missing.length) continue

                chunk.imports.push(...missing)

                const dir = path.posix.dirname(chunk.fileName)
                const statements = missing
                    .map((fileName) => {
                        const relative = path.posix.relative(dir, fileName)
                        return `import"${relative.startsWith(".") ? relative : `./${relative}`}";`
                    })
                    .join("")

                // A leading newline keeps the imports out of a trailing line comment.
                const mapComment = chunk.code.lastIndexOf("\n//# sourceMappingURL=")
                const end = mapComment === -1 ? chunk.code.length : mapComment
                chunk.code = `${chunk.code.slice(0, end)}\n${statements}${chunk.code.slice(end)}`
            }
        },
    }
}
