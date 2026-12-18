import path from "node:path"
import { createRequire } from "node:module"
import { pathToFileURL } from "node:url"

export async function printToolchain(appDir) {
    const requireFromApp = createRequire(path.join(appDir, "package.json"))
    const coreDir = path.dirname(requireFromApp.resolve("catalyst-core/package.json"))
    const { resolveInstalledVite, assertReactPluginMatches } = await import(
        pathToFileURL(path.join(coreDir, "dist/vite/toolchain.js")).href
    )
    const vite = resolveInstalledVite()
    const plugin = assertReactPluginMatches(vite)
    const declared = requireFromApp("./package.json").devDependencies?.vite
    if (!declared) {
        throw new Error(
            "The error catalog declares no vite in devDependencies. Run npm run toolchain:vite6 or npm run toolchain:vite8, then npm install, then sync-core."
        )
    }
    if (vite.major !== Number.parseInt(declared.slice(1), 10)) {
        throw new Error(
            `Installed Vite ${vite.version} does not match the catalog's declaration (${declared}). Run npm install, then sync-core.`
        )
    }
    console.log(
        `Toolchain: Vite ${vite.version} (${vite.major === 8 ? "Rolldown" : "Rollup"}), @vitejs/plugin-react ${plugin.version}`
    )
    return { major: vite.major, version: vite.version }
}

export function scenarioForVite(scen, viteMajor) {
    const { expect } = scen
    return viteMajor === 6 && expect?.vite6 ? { ...scen, expect: { ...expect, ...expect.vite6 } } : scen
}
