import { readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import vm from "node:vm"

const clientDir = process.argv[2]
if (!clientDir || !vm.SourceTextModule) {
    console.error(
        "Usage: node --experimental-vm-modules scripts/check-client-chunk-imports.mjs <client-build-dir>"
    )
    process.exit(1)
}

const chunks = readdirSync(clientDir, { recursive: true, withFileTypes: true }).filter(
    (entry) => entry.isFile() && entry.name.endsWith(".js")
)
let relativeImports = 0
let missing = 0
let bareImports = 0

for (const chunk of chunks) {
    const file = join(chunk.parentPath, chunk.name)
    // Parse static imports and re-exports without linking or running browser code.
    const module = new vm.SourceTextModule(readFileSync(file, "utf8"), { identifier: file })
    const specifiers = module.moduleRequests?.map(({ specifier }) => specifier) ?? module.dependencySpecifiers
    for (const specifier of specifiers) {
        if (specifier === "react-router") bareImports++
        if (!specifier.startsWith("./") && !specifier.startsWith("../")) continue

        relativeImports++
        const target = new URL(specifier, pathToFileURL(file))
        if (!statSync(target, { throwIfNoEntry: false })?.isFile()) {
            console.error(`${file}: missing file for import ${JSON.stringify(specifier)}`)
            missing++
        }
    }
}

console.log(
    `Client chunks: ${chunks.length}; relative imports: ${relativeImports}; missing: ${missing}; bare react-router imports: ${bareImports}`
)
if (!bareImports) console.error("No bare react-router import found; the externalization was not applied")
if (missing || !bareImports) process.exitCode = 1
