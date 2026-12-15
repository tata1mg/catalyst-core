import fs from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { pathToFileURL } from "node:url"

// This package's own tests run on the Vite 6 in packages/catalyst-core/node_modules, and so does
// `import "vite"` from src/. The workspace root installs a Vite 8 as well (vitest depends on it).
// Tests for Vite 8 behaviour load that copy by path and hand it to the code under test.
const workspaceRoot = path.resolve(import.meta.dirname, "../../../..")

/**
 * The Vite 8 installed at the workspace root.
 * @returns {Promise<{ vite: any, version: string, packageDir: string }>}
 */
export async function loadWorkspaceVite8() {
    const resolver = createRequire(path.join(workspaceRoot, "package.json"))
    const packageJson = resolver.resolve("vite/package.json")
    const packageDir = path.dirname(packageJson)
    const { version } = JSON.parse(fs.readFileSync(packageJson, "utf8"))
    if (Number.parseInt(version, 10) !== 8) {
        throw new Error(
            `These tests need a Vite 8 at the workspace root, but ${packageDir} is Vite ${version}. ` +
                "Run npm install at the workspace root."
        )
    }
    const vite = await import(pathToFileURL(path.join(packageDir, "dist/node/index.js")).href)
    return { vite, version, packageDir }
}
