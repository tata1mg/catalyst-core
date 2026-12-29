import { fork, spawnSync } from "node:child_process"
import { once } from "node:events"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { createServer, resolveConfig, type InlineConfig, type ViteDevServer } from "vite"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { generateOfflineManifest } from "../../src/scripts/generateOfflineManifest.js"
import { loaderImportArg } from "../../src/scripts/scriptUtils.js"
import { isVite8 } from "../../src/vite/toolchain.js"

// Inspect the inline options and run the actual Vite config merge, without
// opening any listeners in the assertion process.
vi.mock("vite", async (importOriginal) => ({
    ...(await importOriginal<typeof import("vite")>()),
    createServer: vi.fn(),
}))
vi.mock("../../src/vite/toolchain.js", () => ({ isVite8: vi.fn() }))

const entry = fileURLToPath(new URL("../../src/scripts/generateOfflineManifest.js", import.meta.url))
const route = { path: "/about", offline: true }
const routes = [{ pattern: "/about", regex: "^/about(?:/.*)?$" }]
let appRoot: string

beforeEach(() => {
    appRoot = mkdtempSync(path.join(tmpdir(), "catalyst-generate-manifest-"))
    mkdirSync(path.join(appRoot, "config"))
    mkdirSync(path.join(appRoot, "src/js/routes"), { recursive: true })
    writeFileSync(path.join(appRoot, "package.json"), '{"type":"module"}')
    writeFileSync(path.join(appRoot, "config/config.json"), '{"BUILD_OUTPUT_PATH":"from-config"}')
    // These entry-point tests don't need a listener even if inline ws regresses.
    writeFileSync(path.join(appRoot, "buildConfig.js"), "export default { devServer: { ws: false } }")
    writeFileSync(
        path.join(appRoot, "src/js/routes/utils.js"),
        'export const getRoutes = () => [{ path: "/about", offline: true }]'
    )
    vi.stubEnv("src_path", appRoot)
    vi.stubEnv("BUILD_OUTPUT_PATH", undefined)
})

afterEach(() => {
    vi.resetAllMocks()
    vi.unstubAllEnvs()
    rmSync(appRoot, { recursive: true, force: true })
})

it.each([6, 8])("only disables the WebSocket listener on Vite 8 (Vite %i)", async (major) => {
    vi.mocked(isVite8).mockReturnValue(major === 8)
    // The user config's ws:true must survive on Vite 6, but not on Vite 8.
    writeFileSync(
        path.join(appRoot, "buildConfig.js"),
        "export default { devServer: { ws: true, strictPort: true, hmr: true } }"
    )
    const close = vi.fn()
    vi.mocked(createServer).mockImplementation(async (inline) => {
        const resolved = await resolveConfig(inline as InlineConfig, "serve")
        expect(resolved.server).toMatchObject({
            middlewareMode: true,
            hmr: false,
            ws: major === 6,
            strictPort: true,
        })
        return { ssrLoadModule: () => ({ getRoutes: () => [route] }), close } as unknown as ViteDevServer
    })

    await generateOfflineManifest()

    expect(vi.mocked(createServer).mock.calls[0][0]?.server).toEqual({
        middlewareMode: true,
        hmr: false,
        ...(major === 8 ? { ws: false } : {}),
    })
    expect(close).toHaveBeenCalledTimes(1)
    expect(existsSync(path.join(appRoot, "from-config/catalyst-offline-manifest.json"))).toBe(true)
})

function childOptions() {
    return {
        cwd: appRoot,
        env: { ...process.env, NODE_ENV: "production", NODE_OPTIONS: "" },
        timeout: 5000,
        killSignal: "SIGKILL" as const,
    }
}

function mockChildViteMajor(major: 6 | 8) {
    // Vitest mocks don't cross a fork. Stub only the entry's version check;
    // Vite, the child process, and its IPC channel remain real.
    const loader = path.join(appRoot, "mock-vite-major.mjs")
    const stub = "data:text/javascript," + encodeURIComponent("export const isVite8 = () => " + (major === 8))
    writeFileSync(
        loader,
        `export function resolve(specifier, context, nextResolve) {
            if (specifier === "../vite/toolchain.js" && context.parentURL === ${JSON.stringify(pathToFileURL(entry).href)}) {
                return { url: ${JSON.stringify(stub)}, shortCircuit: true }
            }
            return nextResolve(specifier, context)
        }`
    )
    return ["--import", loaderImportArg(loader)]
}

async function runIpcChild(major: 6 | 8, disconnectOnReady = false) {
    const child = fork(entry, [], { ...childOptions(), execArgv: mockChildViteMajor(major), silent: true })
    const messages: unknown[] = []
    let stderr = ""
    child.stdout?.resume()
    child.stderr?.on("data", (chunk: Buffer) => (stderr += chunk.toString()))
    child.on("message", (message) => {
        messages.push(message)
        if (disconnectOnReady && child.connected) child.disconnect()
    })
    // When the test disconnects from its side, there's no remote EOF for
    // Node's child process close event to count. Observe process exit there.
    const [code, signal] = await once(child, disconnectOnReady ? "exit" : "close")
    return { code, signal, messages, stderr }
}

it.each([
    { env: "from-env", config: "from-config", expected: "from-env" },
    { env: "", config: "from-config", expected: "from-config" },
    { env: undefined, config: undefined, expected: "build" },
])(
    "writes directly to $expected with the original Vite 6 output-folder rule",
    ({ env, config, expected }) => {
        vi.stubEnv("BUILD_OUTPUT_PATH", env)
        writeFileSync(path.join(appRoot, "config/config.json"), JSON.stringify({ BUILD_OUTPUT_PATH: config }))
        const run = spawnSync(process.execPath, [...mockChildViteMajor(6), entry], {
            ...childOptions(),
            encoding: "utf8",
        })
        expect(run.status, run.stderr).toBe(0)
        const manifest = JSON.parse(
            readFileSync(path.join(appRoot, expected, "catalyst-offline-manifest.json"), "utf8")
        )
        expect(manifest.routes).toEqual(routes)
        expect(existsSync(path.join(appRoot, expected, "catalyst-sw.js"))).toBe(true)
    },
    10000
)

it("still writes the files on Vite 6 even if the entry point has an IPC channel", async () => {
    const run = await runIpcChild(6)
    expect(run.code, run.stderr).toBe(0)
    expect(run.messages).toEqual([])
    expect(existsSync(path.join(appRoot, "from-config/catalyst-offline-manifest.json"))).toBe(true)
}, 10000)

it("sends the routes and env-selected buildDir over IPC without writing files on Vite 8", async () => {
    vi.stubEnv("BUILD_OUTPUT_PATH", "from-env")
    const run = await runIpcChild(8)

    expect(run.code, run.stderr).toBe(0)
    expect(run.messages).toEqual([
        { type: "offline-manifest", routes, buildDir: path.join(appRoot, "from-env") },
    ])
    expect(existsSync(path.join(appRoot, "from-env"))).toBe(false)
    expect(existsSync(path.join(appRoot, "from-config"))).toBe(false)
}, 10000)

it("exits non-zero on Vite 8 when IPC closes during route loading", async () => {
    writeFileSync(
        path.join(appRoot, "src/js/routes/utils.js"),
        'process.send({ type: "loading-routes" }); await new Promise((resolve) => setTimeout(resolve, 30000))'
    )
    const run = await runIpcChild(8, true)

    expect(run.messages).toEqual([{ type: "loading-routes" }])
    expect(run.signal).toBeNull()
    expect(run.code, run.stderr).toBe(1)
    expect(existsSync(path.join(appRoot, "from-config"))).toBe(false)
}, 10000)
