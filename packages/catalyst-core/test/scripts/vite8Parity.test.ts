import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { compareBuilds, compareManifests } from "../../../../scripts/check-vite8-parity.mjs"
import { compareMemory, median, nativeFilesInMaps } from "../../../../scripts/measure-serve-memory.mjs"

const ROUTE = "../../src/pages/Home.js"
const RUNTIME_HASH = "Dd404Og2"
const RUNTIME = `_rolldown-runtime-${RUNTIME_HASH}.js`

type Entry = {
    file: string
    name: string
    src?: string
    isEntry?: boolean
    isDynamicEntry?: boolean
    imports?: string[]
    css?: string[]
    allCss: string[]
}

function manifest(hash = "Abcdef_0") {
    const vendor = `_vendor-${hash}.js`
    const css = `client/assets/css/Home-${hash}.css`
    return {
        essential: {
            [vendor]: { file: `client/assets/vendor-${hash}.js`, name: "vendor", allCss: [] },
        } as Record<string, Entry>,
        ssrTrue: {
            [ROUTE]: {
                file: `client/assets/Home-${hash}.js`,
                name: "Home",
                src: ROUTE,
                isDynamicEntry: true,
                imports: [vendor],
                css: [css],
                allCss: [css],
            },
        } as Record<string, Entry>,
        ssrFalse: {} as Record<string, Entry>,
        orphan: {} as Record<string, Entry>,
    }
}

describe("Vite 8 engine parity", () => {
    it("accepts identical Vite 6 reference data and hash-only changes", () => {
        expect(compareManifests(manifest(), manifest()).differences).toEqual([])
        expect(compareManifests(manifest(), manifest("9_QAb-02")).differences).toEqual([])
    })

    it("reports SSR label flips without gating them and prefers ssrTrue on duplicate keys", () => {
        const vite6 = manifest()
        vite6.ssrFalse[ROUTE] = { ...vite6.ssrTrue[ROUTE], css: [] }
        const vite8 = manifest()
        vite8.ssrFalse[ROUTE] = vite8.ssrTrue[ROUTE]
        delete vite8.ssrTrue[ROUTE]
        const { differences, counts } = compareManifests(vite6, vite8)
        expect(differences).toEqual([])
        expect(counts).toMatchObject({ shared: 2, only6: 0, only8: 0, labelFlips: 1 })
    })

    it("ignores the Vite 8 Rolldown runtime key and its import edges only on the Vite 8 side", () => {
        const vite8 = manifest()
        vite8.essential[RUNTIME] = {
            file: `client/assets/rolldown-runtime-${RUNTIME_HASH}.js`,
            name: "rolldown-runtime",
            allCss: [],
        }
        vite8.essential["_vendor-Abcdef_0.js"].imports = [RUNTIME]
        vite8.ssrTrue[ROUTE].imports.unshift(RUNTIME)
        const { differences, counts } = compareManifests(manifest(), vite8)
        expect(differences).toEqual([])
        expect(counts.ignoredRuntimeKeys).toBe(1)
        expect(compareManifests(vite8, manifest()).differences).not.toEqual([])
    })

    it("compares the chunks an entry loads, not how each engine lists them", () => {
        const withApp = (m: ReturnType<typeof manifest>, routeImports: string[]) => {
            m.essential["_app-Abcdef_0.js"] = {
                file: "client/assets/app-Abcdef_0.js",
                name: "app",
                imports: ["_vendor-Abcdef_0.js"],
                allCss: [],
            }
            m.ssrTrue[ROUTE].imports = routeImports
            return m
        }
        // Rollup hoists the vendor import into the route; Rolldown reaches it through app.
        const vite6 = withApp(manifest(), ["_app-Abcdef_0.js", "_vendor-Abcdef_0.js"])
        const vite8 = withApp(manifest(), ["_app-Abcdef_0.js"])
        expect(compareManifests(vite6, vite8).differences).toEqual([])

        // A chunk the route no longer loads at all is still a difference.
        vite8.essential["_app-Abcdef_0.js"].imports = []
        expect(compareManifests(vite6, vite8).differences.join("\n")).toContain(`${ROUTE}.imports:`)
    })

    it("rebases an absolute alias without hiding its removal", () => {
        const vite6 = manifest()
        const vite8 = manifest()
        const alias6 = "../../../../private/tmp/vite6/src/pages/Home.js"
        const alias8 = "../../../../private/tmp/vite8/src/pages/Home.js"
        vite6.ssrTrue[alias6] = vite6.ssrTrue[ROUTE]
        vite8.ssrTrue[alias8] = vite8.ssrTrue[ROUTE]
        expect(
            compareManifests(vite6, vite8, "/private/tmp/vite6", "/private/tmp/vite8").differences
        ).toEqual([])
        delete vite8.ssrTrue[alias8]
        expect(
            compareManifests(vite6, vite8, "/private/tmp/vite6", "/private/tmp/vite8").differences
        ).toEqual(["ssr:<app>/src/pages/Home.js: missing in Vite 8"])
    })

    it("does not collapse anonymous keys with the same name", () => {
        const vite8 = manifest()
        vite8.essential["_vendor-9_QAb-02.js"] = vite8.essential["_vendor-Abcdef_0.js"]
        expect(compareManifests(manifest(), vite8).differences).toEqual([
            "essential:_vendor.js: only in Vite 8",
        ])
    })

    type Manifest = ReturnType<typeof manifest>
    it.each([
        {
            change: "missing route key",
            edit: (m: Manifest) => delete m.ssrTrue[ROUTE],
            message: "missing in Vite 8",
        },
        {
            change: "changed import",
            edit: (m: Manifest) => (m.ssrTrue[ROUTE].imports = ["_other.js"]),
            message: ".imports:",
        },
        { change: "missing CSS entry", edit: (m: Manifest) => m.ssrTrue[ROUTE].css.pop(), message: ".css:" },
        {
            change: "missing transitive CSS entry",
            edit: (m: Manifest) => m.ssrTrue[ROUTE].allCss.pop(),
            message: ".allCss:",
        },
        {
            change: "changed entry flag",
            edit: (m: Manifest) => (m.ssrTrue[ROUTE].isDynamicEntry = false),
            message: ".isDynamicEntry:",
        },
        {
            change: "extra non-runtime chunk",
            edit: (m: Manifest) => (m.orphan["_rolldown-runtime-extra-Abcdef_0.js"] = m.ssrTrue[ROUTE]),
            message: "only in Vite 8",
        },
    ])("rejects a $change", ({ edit, message }) => {
        const vite8 = manifest()
        edit(vite8)
        expect(compareManifests(manifest(), vite8).differences.join("\n")).toContain(message)
    })
})

describe("Vite 8 A/A determinism", () => {
    let dir: string
    const categories = ".vite/asset-categories.json"
    const offline = "catalyst-offline-manifest.json"
    const chunk = "client/assets/Home-Abcdef_0.js"
    const build = (name: string) => path.join(dir, name)
    const write = (name: string, file: string, value: string) => {
        const target = path.join(build(name), file)
        fs.mkdirSync(path.dirname(target), { recursive: true })
        fs.writeFileSync(target, value)
    }
    const compare = () => compareBuilds(build("a"), build("b")).differences

    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-vite8-aa-"))
        for (const [name, stamp] of [
            ["a", "old"],
            ["b", "new-id"],
        ]) {
            write(
                name,
                categories,
                JSON.stringify({ generatedAt: "route-data", metadata: { generatedAt: stamp } })
            )
            write(name, offline, JSON.stringify({ buildId: stamp, route: { buildId: "route-data" } }))
            write(name, chunk, "export default 1\n")
        }
    })

    afterEach(() => fs.rmSync(dir, { force: true, recursive: true }))

    it("allows only the two build-generated JSON values to change", () => {
        expect(compare()).toEqual([])
    })

    it.each([
        [chunk, "export default 2\n"],
        [categories, '{"generatedAt":"changed","metadata":{"generatedAt":"new-id"}}'],
        [offline, '{"buildId":"new-id","route":{"buildId":"changed"}}'],
        [offline, '{"buildId": "new-id","route":{"buildId":"route-data"}}'],
    ])("rejects any other changes to %s", (file, contents) => {
        write("b", file, contents)
        expect(compare()).toEqual([`${file}: content differs`])
    })

    it("detects an extra file", () => {
        write("b", "extra.js", "")
        expect(compare()).toEqual(["extra.js: only in build B"])
    })
})

describe("serve memory comparison", () => {
    const report = (mib: number, platform = "linux", mappedNativeFiles: string[] = []) => ({
        platform,
        samples: [mib + 2, mib, mib - 3].map((n) => ({ rssKiB: n * 1024, mappedNativeFiles })),
    })

    it("takes the median of the samples, not the first sample or mean", () => {
        expect(median([500, 90, 110])).toBe(110)
    })

    it("accepts a 12 MiB delta in both comparisons and rejects 13 MiB", () => {
        const ok = (a: number, b: number, c: number) =>
            compareMemory(report(a), report(b), report(c)).map(({ ok }) => ok)
        expect(ok(237, 225, 213)).toEqual([true, true, true])
        expect(ok(238, 225, 213)).toEqual([true, false, true])
        expect(ok(237, 225, 212)).toEqual([true, true, false])
        expect(compareMemory(report(220), report(200), report(200), 19)[1].ok).toBe(false)
    })

    it("records mapped addons but gates only Vite-related mappings on Linux", () => {
        const addon = "/tmp/vite-app/node_modules/unrelated/addon.node"
        const binding = "/tmp/app space/node_modules/@rolldown/binding-linux-x64-gnu/rolldown-binding.node"
        const address = "7fad35002000-7fad354f8000 r-xp 00000000 08:01 4222"
        const native = nativeFilesInMaps(
            [`${address}  ${binding} (deleted)`, `${address}  ${addon}`, `${address}  [stack]`].join("\n")
        )
        expect(native).toEqual([binding, addon])
        expect(compareMemory(report(200, "linux", [addon]), report(200), report(200))[0].ok).toBe(true)
        const [check] = compareMemory(report(200, "linux", native), report(200), report(200))
        expect(check.ok).toBe(false)
        expect(check.message).toContain(binding)
    })

    it("ignores the standalone esbuild executable but still gates the Rolldown addon", () => {
        const esbuild = "/tmp/app/node_modules/@esbuild/linux-x64/bin/esbuild"
        const binding =
            "/tmp/app/node_modules/@rolldown/binding-linux-x64-gnu/rolldown-binding.linux-x64-gnu.node"
        const native = nativeFilesInMaps(
            [
                `00400000-00a8b000 r-xp 00000000 08:01 4217 ${esbuild}`,
                `7fad35002000-7fad354f8000 r-xp 00044000 08:01 4222 ${binding}`,
            ].join("\n")
        )
        expect(native).toEqual([binding])
        // The compare command can also read reports captured before esbuild was excluded.
        const check = (files: string[]) =>
            compareMemory(report(200, "linux", files), report(200), report(200))[0]
        expect(check([esbuild])).toEqual({ ok: true, message: "Vite 8 installed native mappings: none" })
        expect(check([esbuild, binding])).toEqual({
            ok: false,
            message: `Vite 8 installed native mappings: ${binding}`,
        })
    })

    it("skips Linux native checks on macOS, but still applies the RSS limits", () => {
        const checks = compareMemory(
            report(226, "darwin", ["/app/node_modules/lightningcss/binding.node"]),
            report(200, "darwin"),
            report(200, "darwin")
        )
        expect(checks.map(({ ok }) => ok)).toEqual([null, false, true])
        expect(checks[0].message).toContain("need Linux /proc")
    })
})

describe("Linux /proc process table", () => {
    let dir: string
    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-proc-"))
    })
    afterEach(() => fs.rmSync(dir, { force: true, recursive: true }))

    const writeStatus = (pid: string, status: string) => {
        fs.mkdirSync(path.join(dir, pid))
        fs.writeFileSync(path.join(dir, pid, "status"), status)
    }

    const readRows = async () => {
        // Test the private reader without adding an export to the real module.
        const script = new URL("../../../../scripts/measure-serve-memory.mjs", import.meta.url)
        const source = `${fs.readFileSync(script, "utf8")}\nexport { readProcRows }\n`
        const url = `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`
        const { readProcRows } = await import(/* @vite-ignore */ url)
        return readProcRows(dir)
    }

    it("reads parent PIDs and KiB RSS, retaining zero-RSS tasks and skipping vanished PIDs", async () => {
        writeStatus("400", "Name:\tnode\nPid:\t400\nPPid:\t1\nVmRSS:\t   46344 kB\n")
        writeStatus("401", "Name:\tesbuild\nPid:\t401\nPPid:\t400\nVmRSS:\t    8232 kB\n")
        writeStatus("402", "Name:\texited\nState:\tZ (zombie)\nPid:\t402\nPPid:\t400\n")
        fs.mkdirSync(path.join(dir, "403")) // It exited before status could be read.
        fs.mkdirSync(path.join(dir, "sys"))
        fs.writeFileSync(path.join(dir, "404"), "not a process directory")

        const rows = await readRows()
        expect(rows).toHaveLength(3)
        expect(rows).toEqual(
            expect.arrayContaining([
                [400, 1, 46344],
                [401, 400, 8232],
                [402, 400, 0],
            ])
        )
    })

    it("does not silently drop a process whose status has no parent PID", async () => {
        writeStatus("400", "Name:\tnode\nPid:\t400\nVmRSS:\t46344 kB\n")
        await expect(readRows()).rejects.toThrow("Missing PPid")
    })
})
