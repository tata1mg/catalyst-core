import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { loaderImportArg } from "../../src/scripts/scriptUtils.js"

// What a plugin file gets when it asks for `vite` under the module loader. With
// Vite a peer dependency nothing redirects to another copy: every import, import(),
// require and require.resolve of `vite` lands in the app's folder, whichever
// module style the plugin is written in. The app below runs the way build, start
// and serve run their children: Node with the module loader registered through
// --import. The only other Vite in reach is the one this repository installed for
// catalyst-core's own sources, a different one from the app's: a plugin that
// lands on it would have been redirected. This tests the loader with a plugin
// file, not a real Vite config.

const loaderPath = path.resolve(__dirname, "../../src/vite/node-loader.mjs")

let app = ""
const write = (file: string, content: string) => {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content)
}

beforeAll(() => {
    app = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-vite-resolution-")))
    const modules = path.join(app, "node_modules")
    write(path.join(app, "package.json"), '{"name":"app","private":true,"type":"module"}')

    // The app's own Vite and React plugin: fakes that say who they are.
    for (const [name, version, marker] of [
        ["vite", "8.4.2", "the app's vite"],
        ["@vitejs/plugin-react", "6.3.1", "the app's react plugin"],
    ]) {
        write(
            path.join(modules, name, "package.json"),
            JSON.stringify({
                name,
                version,
                main: "index.js",
                exports: { ".": "./index.js", "./package.json": "./package.json" },
            })
        )
        write(
            path.join(modules, name, "index.js"),
            `module.exports = { marker: ${JSON.stringify(marker)} }\n`
        )
    }

    const plugin = (name: string, manifest: object, files: Record<string, string>) => {
        write(
            path.join(modules, name, "package.json"),
            JSON.stringify({ name, version: "1.0.0", ...manifest })
        )
        for (const [file, content] of Object.entries(files)) write(path.join(modules, name, file), content)
    }

    plugin(
        "esm-plugin",
        { type: "module", exports: "./index.js" },
        {
            "index.js": `import vite from "vite"
import react from "@vitejs/plugin-react"
export const report = {
    vite: vite.marker,
    react: react.marker,
    viteFile: import.meta.resolve("vite"),
    viteFromDynamicImport: (await import("vite")).default.marker,
}
`,
        }
    )
    plugin(
        "esm-createrequire-plugin",
        { type: "module", exports: "./index.js" },
        {
            "index.js": `import { createRequire } from "node:module"
const require = createRequire(import.meta.url)
export const report = { vite: require("vite").marker, viteFile: require.resolve("vite") }
`,
        }
    )
    plugin(
        "cjs-plugin",
        {},
        {
            "index.js": `module.exports = {
    report: {
        vite: require("vite").marker,
        react: require("@vitejs/plugin-react").marker,
        viteFile: require.resolve("vite"),
    },
}
`,
        }
    )

    write(
        path.join(app, "run.mjs"),
        `import { report as esm } from "esm-plugin"
import { report as createRequireReport } from "esm-createrequire-plugin"
import cjs from "cjs-plugin"
console.log(JSON.stringify({ esm, createRequireReport, cjs: cjs.report }))
`
    )
})

afterAll(() => {
    fs.rmSync(app, { recursive: true, force: true })
})

const runApp = (extraEnv: Record<string, string>) => {
    const { CATALYST_VITE: _inherited, ...env } = process.env
    const output = execFileSync(process.execPath, ["--import", loaderImportArg(loaderPath), "run.mjs"], {
        cwd: app,
        encoding: "utf8",
        env: { ...env, src_path: app, ...extraEnv },
    })
    return JSON.parse(output.trim().split("\n").pop()!)
}

describe("a plugin asking for vite, in every module style", () => {
    // CATALYST_VITE=8 is what the --vite8 opt-in used to leave in the environment of the commands'
    // children. It selects nothing now, so one left in a shell or an old script changes nothing.
    it.each([
        ["", {}],
        [" even with a leftover CATALYST_VITE=8 in the environment", { CATALYST_VITE: "8" }],
    ])("gets the app's own vite and React plugin%s", (_label, extraEnv) => {
        const report = runApp(extraEnv)

        for (const styleReport of [report.esm, report.createRequireReport, report.cjs]) {
            expect(styleReport.vite).toBe("the app's vite")
        }
        expect(report.esm.react).toBe("the app's react plugin")
        expect(report.esm.viteFromDynamicImport).toBe("the app's vite")
        expect(report.cjs.react).toBe("the app's react plugin")

        const appViteFolder = path.join(app, "node_modules", "vite")
        expect(report.esm.viteFile.startsWith(pathToFileURL(appViteFolder).href)).toBe(true)
        expect(report.createRequireReport.viteFile.startsWith(appViteFolder)).toBe(true)
        expect(report.cjs.viteFile.startsWith(appViteFolder)).toBe(true)
    })
})
