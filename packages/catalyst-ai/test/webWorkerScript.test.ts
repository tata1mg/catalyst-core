// The worker is a Blob script: resumableFetch.js is embedded into it with Function.toString(). These guard that
// embedding (a transpiler injecting a helper such as __name would break it only at runtime, inside a worker).
import vm from "node:vm"
import path from "node:path"
import { buildSync } from "esbuild"
import { WORKER_SCRIPT } from "../src/webWorkerScript.js"

describe("WORKER_SCRIPT", () => {
    it("parses as a script and carries the resumable fetch, self-contained", () => {
        expect(() => new vm.Script(WORKER_SCRIPT, { filename: "worker.js" })).not.toThrow()
        expect(WORKER_SCRIPT).toContain("function createResumableFetch")
        expect(WORKER_SCRIPT).toContain("function createOpfsStorage")
        expect(WORKER_SCRIPT).not.toContain("__name") // esbuild keepNames helper: undefined inside a Blob worker
        expect(WORKER_SCRIPT).not.toMatch(/\b_?(objectSpread|defineProperty|asyncToGenerator)\w*\(/) // other injected helpers
    })

    const entry = path.resolve(__dirname, "../src/webWorkerScript.js")

    const productionBundles = {
        esbuild: () => buildSync({
            entryPoints: [entry],
            bundle: true,
            minify: true,
            format: "cjs",
            write: false,
        }).outputFiles[0].text,
        Vite: async () => {
            const { build: viteBuild } = await import("vite")
            const result = await viteBuild({
                configFile: false,
                logLevel: "silent",
                build: { lib: { entry, formats: ["cjs"] }, minify: true, write: false },
            })
            const output = Array.isArray(result) ? result[0] : result
            if (!output || !("output" in output)) throw new Error("Missing Vite build output")
            const workerModule = output.output.find((output) => output.type === "chunk" && output.isEntry)
            if (!workerModule || workerModule.type !== "chunk") throw new Error("Missing the Vite worker module")
            return workerModule.code
        },
    }

    it.each(Object.entries(productionBundles))("installs resumable fetch from the minified %s bundle inside a fresh worker", async (_bundler, bundle) => {
        const module = { exports: {} as { WORKER_SCRIPT: string } }
        vm.runInNewContext(await bundle(), { module, exports: module.exports })

        const posted: Array<{ msg?: string }> = []
        const directory = {
            async getFileHandle() { return { createSyncAccessHandle() {} } },
            async *entries() {},
        }
        const env: { fetch?: typeof fetch } = {}
        const worker = {
            self: { postMessage: (value: { msg?: string }) => posted.push(value), addEventListener() {} },
            navigator: { storage: { getDirectory: async () => ({ getDirectoryHandle: async () => directory }) } },
            env, TextEncoder, TextDecoder, fetch, setTimeout, clearTimeout, performance,
        }
        await vm.runInNewContext(module.exports.WORKER_SCRIPT + "\ninstallResumableFetch(env)", worker)
        expect(typeof env.fetch).toBe("function")
        expect(posted).toContainEqual({ type: "log", msg: "[worker] resumable downloads on" })
        expect(posted.some(({ msg }) => msg?.includes("resumable downloads disabled"))).toBe(false)
    })

    it("installs the resumable fetch right after each Transformers.js import", () => {
        expect(WORKER_SCRIPT.match(/await installResumableFetch\(mod\.env\)/g)).toHaveLength(2)
        expect(WORKER_SCRIPT).toContain("env.fetch = resumable.fetch")
    })

    it("runs: configure and network messages are handled before any generate, without throwing", async () => {
        const posted: any[] = []
        const sandbox: any = {
            self: { postMessage: (m: any) => posted.push(m), addEventListener() {}, isSecureContext: true },
            navigator: { onLine: true },
            console,
            setTimeout, clearTimeout,
            performance,
        }
        sandbox.self.self = sandbox.self
        vm.createContext(sandbox)
        vm.runInContext(WORKER_SCRIPT.replace(/\bself\.onmessage\s*=/, "globalThis.__onmessage ="), sandbox)
        const onmessage = sandbox.__onmessage
        expect(typeof onmessage).toBe("function")
        await onmessage({ data: { type: "configure", policy: { windowSec: 5 }, online: false } })
        await onmessage({ data: { type: "network", online: true } })
        await onmessage({ data: { type: "something-else" } })
        expect(posted).toEqual([]) // quiet: nothing to report until a model loads
    })
})
