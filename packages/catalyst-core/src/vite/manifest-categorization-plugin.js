/**
 * Vite Plugin for Categorizing Assets by SSR Split Configuration
 *
 * This plugin categorizes build assets into four groups:
 * - essential: Entry chunks + their transitive STATIC import closure (not dynamic)
 * - ssrTrue: Assets loaded via split with ssr: true
 * - ssrFalse: Assets loaded via split with ssr: false
 * - orphan: Non-entry chunks with zero static importers (not split targets)
 **/
import path from "path"
import fs from "fs"
import { filteredHook, isVite8 } from "./toolchain.js"

/**
 * Walk an AST node and invoke the visitor for every node.
 */
function walk(node, visitor) {
    if (!node || typeof node !== "object") return

    visitor(node)

    for (const key of Object.keys(node)) {
        const child = node[key]
        if (Array.isArray(child)) {
            for (const item of child) {
                if (item && typeof item.type === "string") {
                    walk(item, visitor)
                }
            }
        } else if (child && typeof child.type === "string") {
            walk(child, visitor)
        }
    }
}

export function manifestCategorizationPlugin(options = {}) {
    const { outputFile = "asset-categories.json" } = options

    // Collected during transform, resolved asynchronously in buildEnd
    const pendingSplitPaths = [] // { importPath, importer, ssrValue }
    const splitModules = new Map() // resolvedId -> { ssr: boolean, originalPath: string }

    const moduleToChunk = new Map() // moduleId -> chunkFileName
    const chunkDependencies = new Map() // chunkFileName -> Set<chunkFileName> (static imports only)

    let processedManifest = null

    function processBundle(bundle) {
        // Pass 1: Build module → chunk mapping
        for (const [fileName, chunk] of Object.entries(bundle)) {
            if (chunk.type !== "chunk") continue
            if (chunk.facadeModuleId) {
                moduleToChunk.set(chunk.facadeModuleId, fileName)
            }
            if (chunk.modules) {
                for (const moduleId of Object.keys(chunk.modules)) {
                    moduleToChunk.set(moduleId, fileName)
                }
            }
        }

        // Pass 2: Build static-only dependency graph (excludes dynamicImports intentionally)
        for (const [fileName, chunk] of Object.entries(bundle)) {
            if (chunk.type !== "chunk") continue
            chunkDependencies.set(fileName, new Set(chunk.imports || []))
        }

        // Vite 8: Rollup writes an entry's transitive static imports into the entry itself, Rolldown does
        // not (rolldown#10820). Without them the walk below stops at the `app` chunk when that chunk also
        // holds a split target, and a vendor only `app` imports loses its preload.
        if (isVite8()) {
            for (const [fileName, chunk] of Object.entries(bundle)) {
                if (chunk.type !== "chunk" || !chunk.isEntry) continue
                const deps = chunkDependencies.get(fileName)
                // A Set's iterator also visits the values added while it runs.
                for (const dep of deps) {
                    for (const next of chunkDependencies.get(dep) || []) deps.add(next)
                }
            }
        }

        // Identify which chunks are split targets
        const splitChunkNames = new Set()
        for (const moduleId of splitModules.keys()) {
            const chunkName = moduleToChunk.get(moduleId)
            if (chunkName && bundle[chunkName]) splitChunkNames.add(chunkName)
        }

        // Build reverse adjacency map once — O(n) instead of O(n²) per lookup
        const importedBy = new Map() // chunkFileName -> Set<chunkFileNames that statically import it>
        for (const [chunk, deps] of chunkDependencies.entries()) {
            for (const dep of deps) {
                if (!importedBy.has(dep)) importedBy.set(dep, new Set())
                importedBy.get(dep).add(chunk)
            }
        }

        const isChunkOnlyUsedBySplits = (chunkName) => {
            const importers = importedBy.get(chunkName)
            if (!importers || importers.size === 0) return false
            return [...importers].every((imp) => splitChunkNames.has(imp))
        }

        // Orphan chunks: no static importers, not an entry chunk, and not a split target.
        // Split targets have zero static importers (they're dynamically imported) but
        // are already categorized as ssrTrue/ssrFalse — they're not true orphans.
        const orphanChunkNames = new Set()
        for (const [fileName, chunk] of Object.entries(bundle)) {
            if (chunk.type !== "chunk") continue
            if (chunk.isEntry) continue
            if (splitChunkNames.has(fileName)) continue
            const importers = importedBy.get(fileName)
            if (!importers || importers.size === 0) {
                orphanChunkNames.add(fileName)
            }
        }

        // BFS over STATIC imports from entry chunks only.
        // Dynamic imports (dynamicImports) are intentionally excluded — they are lazy by design.
        const entryChunks = Object.entries(bundle)
            .filter(([, chunk]) => chunk.type === "chunk" && chunk.isEntry)
            .map(([fileName]) => fileName)

        const essentialChunkNames = new Set(entryChunks)
        const queue = [...entryChunks]

        while (queue.length > 0) {
            const current = queue.shift()
            for (const dep of chunkDependencies.get(current) || []) {
                if (
                    !essentialChunkNames.has(dep) &&
                    !splitChunkNames.has(dep) &&
                    !isChunkOnlyUsedBySplits(dep) &&
                    !orphanChunkNames.has(dep)
                ) {
                    essentialChunkNames.add(dep)
                    queue.push(dep)
                }
            }
        }

        const toEntry = (fileName, chunk) => ({
            file: fileName,
            src: chunk.facadeModuleId || "",
            isEntry: chunk.isEntry || false,
            css: chunk.css || [],
            imports: chunk.imports || [],
            dynamicImports: chunk.dynamicImports || [],
        })

        const categorizedChunks = { essential: {}, ssrTrue: {}, ssrFalse: {}, orphan: {} }

        for (const fileName of essentialChunkNames) {
            if (bundle[fileName]?.type === "chunk") {
                categorizedChunks.essential[fileName] = toEntry(fileName, bundle[fileName])
            }
        }

        const seen = new Set()
        for (const [moduleId, splitInfo] of splitModules.entries()) {
            const chunkName = moduleToChunk.get(moduleId)
            if (chunkName && bundle[chunkName] && !seen.has(chunkName)) {
                const category = splitInfo.ssr ? "ssrTrue" : "ssrFalse"
                categorizedChunks[category][chunkName] = toEntry(chunkName, bundle[chunkName])
                seen.add(chunkName)
            }
        }

        for (const fileName of orphanChunkNames) {
            if (bundle[fileName]?.type === "chunk") {
                categorizedChunks.orphan[fileName] = toEntry(fileName, bundle[fileName])
            }
        }

        processedManifest = {
            ...categorizedChunks,
            metadata: {
                generatedAt: new Date().toISOString(),
                totalAssets: Object.keys(bundle).filter((k) => bundle[k].type === "chunk").length,
                dependencyStats: {
                    ssrTrueModules: Object.keys(categorizedChunks.ssrTrue).length,
                    ssrFalseModules: Object.keys(categorizedChunks.ssrFalse).length,
                    essentialModules: Object.keys(categorizedChunks.essential).length,
                    orphanModules: Object.keys(categorizedChunks.orphan).length,
                },
            },
        }

        return processedManifest
    }

    // Apply Vite manifest structure to categorized chunks
    function applyViteManifestStructure(categorizedManifest, viteManifest) {
        const newCategorizedChunks = {
            essential: {},
            ssrTrue: {},
            ssrFalse: {},
            orphan: {},
        }

        for (const category of ["essential", "ssrTrue", "ssrFalse", "orphan"]) {
            for (const [chunkName, chunkData] of Object.entries(categorizedManifest[category])) {
                let matchedViteKey = null
                let matchedViteEntry = null

                for (const [viteKey, viteEntry] of Object.entries(viteManifest)) {
                    if (viteEntry.file === chunkName) {
                        matchedViteKey = viteKey
                        matchedViteEntry = viteEntry
                        break
                    }
                }

                if (matchedViteEntry && matchedViteKey) {
                    newCategorizedChunks[category][matchedViteKey] = { ...matchedViteEntry }
                } else {
                    console.debug(`No manifest match for ${chunkName}; keeping original structure`)
                    newCategorizedChunks[category][chunkName] = chunkData
                }
            }
        }

        // Ensure entry points are always in essential
        for (const [viteKey, viteEntry] of Object.entries(viteManifest)) {
            if (
                viteEntry.isEntry &&
                !newCategorizedChunks.essential[viteKey] &&
                !newCategorizedChunks.ssrTrue[viteKey] &&
                !newCategorizedChunks.ssrFalse[viteKey] &&
                !newCategorizedChunks.orphan[viteKey]
            ) {
                newCategorizedChunks.essential[viteKey] = { ...viteEntry }
            }
        }

        Object.keys(categorizedManifest).forEach((category) => {
            if (category !== "metadata") {
                categorizedManifest[category] = newCategorizedChunks[category]
            }
        })
    }

    // Recursively collect all CSS files reachable from a manifest key, dependencies first — the order
    // Vite's preload helper loads them in, so a chunk's own CSS can override the components it imports.
    function collectTransitiveCss(viteKey, viteManifest, visited = new Set()) {
        if (visited.has(viteKey)) return []
        visited.add(viteKey)

        const entry = viteManifest[viteKey]
        if (!entry) return []

        const css = []
        for (const imp of entry.imports || []) {
            css.push(...collectTransitiveCss(imp, viteManifest, visited))
        }
        css.push(...(entry.css || []))
        return css
    }

    // Attach allCss (transitive) to every chunk in all categories
    function enrichWithTransitiveCss(categorizedManifest, viteManifest) {
        for (const category of ["essential", "ssrTrue", "ssrFalse", "orphan"]) {
            for (const [key, chunk] of Object.entries(categorizedManifest[category])) {
                const transitiveCss = collectTransitiveCss(key, viteManifest)
                // The app entry's own CSS is the global base stylesheet (resets, utilities): keep it first
                // so component CSS still overrides it.
                const baseCss = viteManifest[key]?.isEntry ? viteManifest[key].css || [] : []
                chunk.allCss = [...new Set([...baseCss, ...transitiveCss])]
            }
        }
    }

    // When Vite leaves facadeModuleId unset, the chunk lands in the manifest under
    // `_<name>-<hash>.js` with no `src` field. The cacheKey baked into bundles by
    // injectCacheKeyPlugin is the source-relative path (e.g. "../../src/js/pages/
    // HealthRecords/HealthRecords.js"), so the runtime ChunkExtractor lookup misses
    // and the route's CSS never reaches the inline <style>. Alias every split's
    // entry under its source-path key so the existing direct lookup hits.
    //
    // Aliases share the same object as the canonical entry — safe because this runs
    // after enrichWithTransitiveCss, so allCss is already populated.
    function addSourcePathAliases(categorizedManifest) {
        // Match injectCacheKeyPlugin's manifestDir convention exactly so the alias key
        // equals the cacheKey string baked into chunks.
        const manifestDir = path.join(process.env.src_path, "build", ".vite")

        for (const [moduleId, splitInfo] of splitModules.entries()) {
            const chunkFile = moduleToChunk.get(moduleId)
            if (!chunkFile) continue

            let sourcePathKey = path.relative(manifestDir, moduleId).replace(/\\/g, "/")
            if (!sourcePathKey.endsWith(".js")) sourcePathKey += ".js"

            const bucket = splitInfo.ssr ? "ssrTrue" : "ssrFalse"
            // Already keyed by source path (non-anonymous chunk) — nothing to do.
            if (categorizedManifest[bucket][sourcePathKey]) continue

            let aliasTarget = null
            for (const entry of Object.values(categorizedManifest[bucket])) {
                if (entry?.file === chunkFile) {
                    aliasTarget = entry
                    break
                }
            }
            if (aliasTarget) {
                categorizedManifest[bucket][sourcePathKey] = aliasTarget
            }
        }
    }

    // Guard against silent CSS loss: every CSS file emitted to disk should be referenced
    // by at least one bucket's css or allCss. If enrichWithTransitiveCss ever misses a
    // branch of the import graph, the affected CSS would vanish from server responses
    // with no runtime error — this check surfaces that as a build-time warning.
    function validateCssCoverage(categorizedManifest, buildDir) {
        // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - buildDir is the build tool's own output directory and the remaining segments are hardcoded literals, not request input.
        const cssDir = path.join(buildDir, "client", "assets", "css")
        if (!fs.existsSync(cssDir)) return

        const emitted = new Set(
            fs
                .readdirSync(cssDir)
                .filter((f) => f.endsWith(".css"))
                .map((f) => `client/assets/css/${f}`)
        )

        const covered = new Set()
        for (const category of ["essential", "ssrTrue", "ssrFalse", "orphan"]) {
            for (const chunk of Object.values(categorizedManifest[category])) {
                for (const c of chunk.css || []) covered.add(c)
                for (const c of chunk.allCss || []) covered.add(c)
            }
        }

        const missing = [...emitted].filter((c) => !covered.has(c))
        if (missing.length > 0) {
            console.warn(
                `\n⚠️  [manifest-categorization] ${missing.length} emitted CSS file(s) are not ` +
                    `referenced by any bucket's css/allCss.\n` +
                    `At request time the ChunkExtractor may silently drop them, causing unstyled ` +
                    `content on affected routes. Likely cause: a regression in enrichWithTransitiveCss, ` +
                    `a new chunk shape Vite emits that the walker doesn't follow, or a categorization ` +
                    `gap that leaves some chunk unreachable from every bucket.\n\n` +
                    `Unreferenced files:\n${missing.map((m) => "  " + m).join("\n")}\n\n` +
                    `Please raise an issue at https://github.com/tata1mg/catalyst-core/issues so the ` +
                    `maintainers can investigate.\n`
            )
        }
    }

    return {
        name: "manifest-categorization",

        // Scan source files to identify split calls, collect for async resolution in buildEnd.
        // On Vite 8 the hook filter lets Rolldown skip the call for other modules.
        transform: filteredHook({
            filter: { id: { exclude: /node_modules/ }, code: "split" },
            handler(code, id) {
                if (id.includes("node_modules")) return null
                if (!code.includes("split")) return null

                let ast
                try {
                    ast = this.parse(code)
                } catch {
                    return null
                }

                walk(ast, (node) => {
                    if (node.type !== "CallExpression") return
                    if (node.callee.type !== "Identifier" || node.callee.name !== "split") return

                    const args = node.arguments
                    if (args.length === 0) return

                    // First arg must be a function that returns import("...")
                    const loader = args[0]
                    let importExpr

                    if (loader.type === "ArrowFunctionExpression") {
                        importExpr = loader.body
                    } else if (loader.type === "FunctionExpression") {
                        const stmts = loader.body.body
                        if (stmts.length !== 1 || stmts[0].type !== "ReturnStatement") return
                        importExpr = stmts[0].argument
                    } else {
                        return
                    }

                    if (!importExpr || importExpr.type !== "ImportExpression") return
                    if (importExpr.source.type !== "Literal" || typeof importExpr.source.value !== "string")
                        return

                    const importPath = importExpr.source.value

                    // Extract ssr value from options object (second arg) if present
                    let ssrValue = true // default
                    if (args.length >= 2 && args[1].type === "ObjectExpression") {
                        const ssrProp = args[1].properties.find(
                            (p) =>
                                p.type === "Property" &&
                                p.key.type === "Identifier" &&
                                p.key.name === "ssr" &&
                                p.value.type === "Literal"
                        )
                        if (ssrProp) {
                            ssrValue = ssrProp.value.value === true
                        }
                    }

                    pendingSplitPaths.push({ importPath, importer: id, ssrValue })
                })

                return null
            },
        }),

        // Resolve all split paths here — buildEnd is async-safe, unlike transform
        async buildEnd() {
            await Promise.all(
                pendingSplitPaths.map(async ({ importPath, importer, ssrValue }) => {
                    try {
                        const resolved = await this.resolve(importPath, importer)
                        if (resolved) {
                            splitModules.set(resolved.id, {
                                ssr: ssrValue,
                                originalPath: importPath,
                            })
                        }
                    } catch (err) {
                        // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring - importPath comes from the app's own module import graph resolved by Vite at build time, not attacker-controlled; console.log here does no printf-style substitution.
                        console.debug(`Could not resolve ${importPath}: ${err.message}`)
                    }
                })
            )
        },

        generateBundle(options, bundle) {
            processedManifest = processBundle(bundle)
        },

        // Write the file after all files are written (manifest.json is available)
        closeBundle() {
            let viteManifest = null

            try {
                const manifestPath = path.join(
                    process.env.src_path,
                    process.env.BUILD_OUTPUT_PATH || "build",
                    ".vite",
                    "manifest.json"
                )
                if (fs.existsSync(manifestPath)) {
                    const manifestContent = fs.readFileSync(manifestPath, "utf8")
                    viteManifest = JSON.parse(manifestContent)
                } else {
                    // Silent: this fires as a *consequence* of the bundle
                    // failing, so shouting about a missing manifest adds a
                    // second, misleading error on top of the real one.
                    return
                }
            } catch (e) {
                // Same reasoning as above: a consequence, not the cause.
                return
            }

            if (!processedManifest) {
                console.debug("No processed manifest available")
                return
            }

            applyViteManifestStructure(processedManifest, viteManifest)
            enrichWithTransitiveCss(processedManifest, viteManifest)
            addSourcePathAliases(processedManifest)

            const buildDir = path.join(process.env.src_path, process.env.BUILD_OUTPUT_PATH || "build")
            validateCssCoverage(processedManifest, buildDir)

            const outputPath = path.join(buildDir, ".vite", outputFile)
            fs.writeFileSync(outputPath, JSON.stringify(processedManifest, null, 2))
        },
    }
}
