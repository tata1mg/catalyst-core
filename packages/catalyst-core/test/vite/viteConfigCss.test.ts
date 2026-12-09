import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { createRequire } from "node:module"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

// The CSS options in vite.config.js / vite.config.client.js, checked against a
// real Vite 8 build: Lightning CSS must keep min-/max- media queries (browsers
// without range syntax skip the rule) and the vendor prefixes Safari < 18 needs.

let dir: string
let clientConfig: any

beforeAll(async () => {
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-vite-css-")))
    fs.mkdirSync(path.join(dir, "config"))
    fs.writeFileSync(path.join(dir, "config/config.json"), "{}")
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "css-fixture", type: "module" }))
    vi.stubEnv("src_path", dir)
    vi.stubEnv("filterKeys", "[]")
    vi.resetModules()
    const { default: createClientConfig } = await import("../../src/vite/vite.config.client.js")
    clientConfig = await (createClientConfig as unknown as () => Promise<object>)()
})

afterAll(() => {
    vi.unstubAllEnvs()
    fs.rmSync(dir, { recursive: true, force: true })
})

describe("Vite 8 CSS options", () => {
    it("resolves tsconfig paths and passes Vite's own Lightning CSS MediaQueries flag", () => {
        const viteRequire = createRequire(createRequire(import.meta.url).resolve("vite/package.json"))
        expect(clientConfig.resolve.tsconfigPaths).toBe(true)
        expect(clientConfig.css.lightningcss).toEqual({
            include: viteRequire("lightningcss").Features.MediaQueries,
        })
        expect(clientConfig.build.cssTarget).toEqual([
            "chrome111",
            "edge111",
            "firefox114",
            "safari16.4",
            "ios16.4",
        ])
    })

    it("keeps min-/max- media queries and -webkit- prefixes in the minified build", async () => {
        const { build } = await import("vite")
        const root = path.join(dir, "app")
        fs.mkdirSync(root, { recursive: true })
        fs.writeFileSync(
            path.join(root, "style.css"),
            "@media (min-width: 360px) and (max-width: 767px) { a { color: red } }\n" +
                ".blur { backdrop-filter: blur(4px) }\n"
        )
        fs.writeFileSync(path.join(root, "index.html"), '<link rel="stylesheet" href="./style.css">')

        const output = (await build({
            configFile: false,
            root,
            logLevel: "silent",
            css: { lightningcss: clientConfig.css.lightningcss },
            build: { cssTarget: clientConfig.build.cssTarget, write: false },
        })) as { output: { fileName: string; source?: string | Uint8Array }[] }

        const css = output.output
            .filter((file) => file.fileName.endsWith(".css"))
            .map((file) => String(file.source))
            .join("")
        expect(css).toContain("@media (min-width:360px) and (max-width:767px)")
        expect(css).not.toContain("width>=")
        expect(css).toContain("-webkit-backdrop-filter:blur(4px)")
    })
})
