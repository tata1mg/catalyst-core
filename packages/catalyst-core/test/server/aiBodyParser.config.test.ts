import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
    isCatalystAIInstalled,
    mountAIBodyParser,
    parseAIConfig,
    resolveAIBodyConfig,
} from "../../src/server/utils/aiBodyParser"

describe("parseAIConfig", () => {
    it("reads a JSON object and treats anything else as no config", () => {
        expect(parseAIConfig('{"enabled":true,"maxRequestMB":30}')).toEqual({ enabled: true, maxRequestMB: 30 })
        for (const raw of [undefined, "", "not json", "[]", "5", "null", '"text"']) expect(parseAIConfig(raw as any), String(raw)).toEqual({})
    })
})

describe("mountAIBodyParser", () => {
    it("mounts a JSON parser on the AI base path only when AI_CONFIG is set", () => {
        const app = { use: vi.fn() }
        mountAIBodyParser(app, { basePath: "/assistant", maxRequestMB: 30 })
        expect(app.use).toHaveBeenCalledTimes(1)
        const [path, middleware] = app.use.mock.calls[0]
        expect(path).toBe("/assistant")
        expect(typeof middleware).toBe("function")
    })

    it("mounts on /ai when catalyst-ai is installed even with empty AI_CONFIG", () => {
        const app = { use: vi.fn() }
        mountAIBodyParser(app, {}, { installed: true })
        expect(app.use).toHaveBeenCalledTimes(1)
        expect(app.use.mock.calls[0][0]).toBe("/ai")
    })

    it("mounts nothing when neither catalyst-ai is installed nor AI_CONFIG is set", () => {
        const app = { use: vi.fn() }
        mountAIBodyParser(app, {})
        expect(app.use).not.toHaveBeenCalled()
    })

    it("mounts nothing when AI is disabled", () => {
        const app = { use: vi.fn() }
        mountAIBodyParser(app, { enabled: false }, { installed: true })
        expect(app.use).not.toHaveBeenCalled()
    })
})

describe("isCatalystAIInstalled", () => {
    const tempDirs: string[] = []
    const originalSrcPath = process.env.src_path

    function makeTempDir(prefix: string) {
        const dir = mkdtempSync(path.join(tmpdir(), prefix))
        tempDirs.push(dir)
        return dir
    }

    function installCatalystAI(appDir: string) {
        const pkgDir = path.join(appDir, "node_modules", "catalyst-ai")
        mkdirSync(pkgDir, { recursive: true })
        writeFileSync(
            path.join(pkgDir, "package.json"),
            JSON.stringify({ name: "catalyst-ai", exports: { "./route": "./route.js" } })
        )
        writeFileSync(path.join(pkgDir, "route.js"), "module.exports = {}\n")
    }

    afterEach(() => {
        if (originalSrcPath === undefined) delete process.env.src_path
        else process.env.src_path = originalSrcPath
        while (tempDirs.length > 0) {
            rmSync(tempDirs.pop()!, { recursive: true, force: true })
        }
    })

    it("returns false when catalyst-ai/route cannot resolve and leaves resolveAIBodyConfig gated on AI_CONFIG", () => {
        const emptyDir = makeTempDir("catalyst-ai-missing-")

        const installed = isCatalystAIInstalled([emptyDir])
        expect(installed).toBe(false)
        expect(resolveAIBodyConfig({}, { installed })).toBeNull()
        expect(resolveAIBodyConfig({ basePath: "/custom", maxRequestMB: 10 }, { installed })).toEqual({
            basePath: "/custom",
            limit: "10mb",
        })
    })

    it("returns true when catalyst-ai/route resolves from searchPaths and enables the default /ai parser", () => {
        const installedDir = makeTempDir("catalyst-ai-installed-")
        installCatalystAI(installedDir)

        const installed = isCatalystAIInstalled([installedDir])
        expect(installed).toBe(true)
        expect(resolveAIBodyConfig({}, { installed })).toEqual({ basePath: "/ai", limit: "20mb" })
    })

    it("defaults searchPaths to process.env.src_path", () => {
        const installedDir = makeTempDir("catalyst-ai-env-yes-")
        const emptyDir = makeTempDir("catalyst-ai-env-no-")
        installCatalystAI(installedDir)

        process.env.src_path = installedDir
        expect(isCatalystAIInstalled()).toBe(true)

        process.env.src_path = emptyDir
        expect(isCatalystAIInstalled()).toBe(false)
    })
})
