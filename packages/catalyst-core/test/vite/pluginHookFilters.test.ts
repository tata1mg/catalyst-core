import { readFileSync, readdirSync } from "node:fs"
import { parseSync, traverse } from "@babel/core"
import type { ObjectExpression } from "@babel/types"
import { expect, it } from "vitest"

const hooks = new Set(["transform", "load", "resolveId"])
// A filtered hook is written filteredHook({ filter, handler }): Vite 8 gets the
// filter, Vite 6 the bare handler (see toolchain.js).
// Explicit exceptions use "file:plugin.hook" as the key and an explanation as the value.
// All current Catalyst-owned hooks are filtered, so there are no exceptions yet.
const unfiltered = new Map<string, string>()

function propertyName(property: ObjectExpression["properties"][number]) {
    if (property.type === "SpreadElement") return
    if (property.key.type === "StringLiteral") return property.key.value
    if (!property.computed && property.key.type === "Identifier") return property.key.name
}

it("filters Catalyst's per-module plugin hooks for Vite 8", () => {
    const dir = new URL("../../src/vite/", import.meta.url)
    // Files named *-plugin.js or *Plugin.js (the dev-only routeFetcherHmrPlugin.js is one) and the Vite configs.
    const sources = readdirSync(dir).filter((file) =>
        /(?:-plugin|Plugin|^vite\.config(?:\.[^.]+)?)\.js$/.test(file)
    )
    const missing: string[] = []
    const usedExceptions = new Set<string>()
    let found = 0
    // Inspect Catalyst's definitions, not Vite/React's built-in plugins, without running a config.
    for (const file of sources) {
        const ast = parseSync(readFileSync(new URL(file, dir), "utf8"), { configFile: false, babelrc: false })
        traverse(ast, {
            ObjectExpression({ node }) {
                const name = node.properties.find((property) => propertyName(property) === "name")
                const plugin =
                    name?.type === "ObjectProperty" && name.value.type === "StringLiteral"
                        ? name.value.value
                        : "<unnamed>"
                for (const property of node.properties) {
                    const hook = propertyName(property)
                    if (!hooks.has(hook)) continue
                    found++
                    const id = `${file}:${plugin}.${hook}`
                    const value = property.type === "ObjectProperty" ? property.value : undefined
                    const wrapped =
                        value?.type === "CallExpression" &&
                        value.callee.type === "Identifier" &&
                        value.callee.name === "filteredHook"
                            ? value.arguments[0]
                            : undefined
                    if (wrapped?.type === "ObjectExpression") {
                        const filter = wrapped.properties.find((part) => propertyName(part) === "filter")
                        const handler = wrapped.properties.some((part) => propertyName(part) === "handler")
                        if (
                            handler &&
                            filter?.type === "ObjectProperty" &&
                            filter.value.type === "ObjectExpression" &&
                            filter.value.properties.length
                        )
                            continue
                    }
                    if (unfiltered.get(id)?.trim()) usedExceptions.add(id)
                    else
                        missing.push(
                            `${id} (line ${property.loc.start.line}) needs filteredHook({ filter, handler })`
                        )
                }
            },
        })
    }
    expect(found).toBeGreaterThanOrEqual(7)
    expect(missing).toEqual([])
    expect(usedExceptions).toEqual(new Set(unfiltered.keys()))
})
