import fs from "fs"
import os from "os"
import path from "path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { createMacBuild } from "../../src/native/buildMac/index.js"

// A whole Mac build on any system. The commands it runs (xcrun, plutil, sips,
// iconutil, codesign, ps, open) are small scripts first in PATH: each writes
// down what it was asked and leaves the file the real one would.

const nativeRoot = path.resolve(import.meta.dirname, "../../src/native")
const ARG = "\t"

const COMMANDS: Record<string, string> = {
    // The "executable" is the --triple it was built for; lipo joins the two.
    xcrun: `
if [ "$1" = lipo ]; then cat "$3" "$4" > "$6"; exit; fi
all="$*"
while [ $# -gt 0 ]; do
    case "$1" in --scratch-path) out="$2/bin" ;; --triple) triple="$2" ;; esac
    shift
done
case "$all" in
    *--show-bin-path) echo "$out" ;;
    *) echo "[1/2] Compiling MacShell"; mkdir -p "$out"; echo "shell \${triple:-this Mac}" > "$out/MacShell" ;;
esac`,
    plutil: `cat > "$4"`,
    sips: `echo "$2" > "$6"`,
    iconutil: `ls "$3" > "$5"`,
    codesign: "",
    // Prints the process list once: the app is gone the next time.
    ps: `if [ -f "$STUB_DIR/ps.txt" ]; then cat "$STUB_DIR/ps.txt"; rm "$STUB_DIR/ps.txt"; fi`,
    open: "",
}

let root: string
let appRoot: string

/** What was run, in order: the command, then its arguments. */
const calls = () =>
    fs
        .readFileSync(path.join(root, "calls.txt"), "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => line.split(ARG))
const callsOf = (name: string) => calls().filter(([command]) => command === name)

/** Make one command fail as a real one does: a message on stderr and exit status 1. */
const breakCommand = (name: string) => vi.stubEnv("STUB_FAIL", name)

/** The header of a PNG, which is all the build reads itself. */
function png(width: number, height: number) {
    const data = Buffer.alloc(33)
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(data)
    data.writeUInt32BE(13, 8)
    data.write("IHDR", 12, "ascii")
    data.writeUInt32BE(width, 16)
    data.writeUInt32BE(height, 20)
    data[24] = 8
    data[25] = 2
    return data
}

const write = (relative: string, content: string | Buffer) => {
    const file = path.join(appRoot, relative)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content)
}
const read = (...parts: string[]) => fs.readFileSync(path.join(...parts), "utf8")

/** A TerminalProgress that keeps what it is told. */
function recorder() {
    const steps: string[] = []
    const lines: string[] = []
    return {
        steps,
        lines,
        start: (id: string) => steps.push(`start ${id}`),
        complete: (id: string) => steps.push(`complete ${id}`),
        fail: (id: string) => steps.push(`fail ${id}`),
        log: (message: string) => lines.push(message),
        status: (message: string) => lines.push(message),
        printTreeContent: (_title: string, rows: { text: string }[]) =>
            lines.push(...rows.map(({ text }) => text)),
        summary: (result: string, next: string) => lines.push(result, next),
    }
}

function createBuild(webview: object = {}, options: object = {}) {
    const progress = recorder()
    const config = {
        NODE_SERVER_PORT: 4000,
        WEBVIEW_CONFIG: {
            appId: "com.acme.shop",
            appName: "Acme Shop",
            url: "https://shop.acme.com",
            ...webview,
        },
    }
    return { progress, ...createMacBuild(config, { appRoot, nativeRoot, progress, ...options } as any) }
}

beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-mac-build-"))
    appRoot = path.join(root, "app")
    const bin = path.join(root, "bin")
    fs.mkdirSync(bin)
    fs.writeFileSync(path.join(root, "calls.txt"), "")
    for (const [name, script] of Object.entries(COMMANDS)) {
        const record = `line=${name}; for arg; do line="$line${ARG}$arg"; done; echo "$line" >> "$STUB_DIR/calls.txt"`
        const fail = `if [ "$STUB_FAIL" = ${name} ]; then echo "${name} broke" >&2; exit 1; fi`
        fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${record}\n${fail}\n${script}\n`, { mode: 0o755 })
    }
    vi.stubEnv("PATH", `${bin}${path.delimiter}${process.env.PATH}`)
    vi.stubEnv("STUB_DIR", root)
    vi.stubEnv("STUB_FAIL", "")
    vi.stubEnv("CATALYST_BUILD_NUMBER", "42")
    write("package.json", JSON.stringify({ name: "shop", version: "2.5.0-beta.1" }))
    write("public/icon.png", png(1024, 1024))
    write("public/offline.html", "<p>offline")
})

afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    fs.rmSync(root, { recursive: true, force: true })
})

describe("a debug build", () => {
    it("compiles for this Mac, signs ad hoc and opens the app on the dev server", async () => {
        const { build, summarize, appPath, usesDevServer, progress } = createBuild()
        expect(usesDevServer).toBe(true)
        expect(await build()).toBe(appPath)
        expect(path.relative(appRoot, appPath)).toBe(
            path.join("build-output", "mac", "debug", "Acme Shop.app")
        )

        const work = path.join(appRoot, ".catalyst", "mac")
        const compile = [
            ...["xcrun", "swift", "build", "--package-path", path.join(work, "MacShell")],
            ...["--scratch-path", path.join(work, "build", "debug"), "--configuration", "debug"],
        ]
        expect(callsOf("xcrun")).toEqual([compile, [...compile, "--show-bin-path"]])
        const entitlements = path.join(work, "MacShell.entitlements")
        expect(callsOf("codesign")).toEqual([
            ["codesign", "--force", "--sign", "-", "--entitlements", entitlements, appPath],
        ])
        expect(calls().at(-1)).toEqual(["open", appPath])

        expect(progress.steps).toEqual(
            ["config", "build", "sign", "launch"].flatMap((id) => [`start ${id}`, `complete ${id}`])
        )
        expect(progress.lines).toContain("[1/2] Compiling MacShell")
        summarize()
        expect(progress.lines).toContain("signing    ad hoc, runs on this Mac")
        expect(progress.lines).toContain("loads      http://localhost:4000/")
        expect(progress.lines).toContain("Opened the Mac app")
    })

    it("puts the executable, the icon, the offline page and the plist in the app", async () => {
        const { build, appPath } = createBuild()
        await build()
        const contents = path.join(appPath, "Contents")
        expect(read(contents, "MacOS", "Acme Shop")).toBe("shell this Mac\n")
        expect(read(contents, "Resources", "offline.html")).toBe("<p>offline")
        expect(JSON.parse(read(contents, "Info.plist"))).toMatchObject({
            CFBundleIdentifier: "com.acme.shop",
            CFBundleExecutable: "Acme Shop",
            CFBundleShortVersionString: "2.5.0",
            CFBundleVersion: "42",
            CFBundleIconFile: "AppIcon",
        })
        expect(JSON.parse(read(appRoot, ".catalyst", "mac", "MacShell.entitlements"))).toEqual({
            "com.apple.security.device.audio-input": true,
            "com.apple.security.device.camera": true,
        })
        // Every size once, and once for Retina screens.
        const sizes = [16, 32, 128, 256, 512]
        const names = sizes.flatMap((size) => [`icon_${size}x${size}.png`, `icon_${size}x${size}@2x.png`])
        expect(read(contents, "Resources", "AppIcon.icns").trim().split("\n").sort()).toEqual(names.sort())
        expect(callsOf("sips").map((call) => Number(call[2]))).toEqual(
            sizes.flatMap((size) => [size, size * 2])
        )
    })

    it("gives the shell the address it loads", async () => {
        await createBuild().build()
        const file = "MacShell/CoreLogic/Sources/CatalystCoreLogic/Constants/ConfigConstants.swift"
        expect(read(appRoot, ".catalyst", "mac", file)).toContain('url = "http://localhost:4000"')
    })

    it("adds the app's link schemes, location and the files of the iPhone app it shares", async () => {
        write("public/ios/splashscreen.png", "picture")
        write("public/ios/notification-sound-urgent.caf", "ping")
        const { build, appPath } = createBuild({
            mac: { urlSchemes: ["acme-shop"] },
            location: { enabled: true, usageDescription: "To find a shop" },
        })
        await build()
        const contents = path.join(appPath, "Contents")
        expect(JSON.parse(read(contents, "Info.plist"))).toMatchObject({
            CFBundleURLTypes: [{ CFBundleURLName: "com.acme.shop", CFBundleURLSchemes: ["acme-shop"] }],
            NSLocationWhenInUseUsageDescription: "To find a shop",
        })
        expect(JSON.parse(read(appRoot, ".catalyst", "mac", "MacShell.entitlements"))).toHaveProperty(
            ["com.apple.security.personal-information.location"],
            true
        )
        expect(read(contents, "Resources", "launchscreen.png")).toBe("picture")
        expect(read(contents, "Resources", "notification_sound_urgent.caf")).toBe("ping")
    })

    it("adds the plugins the app turned on, and rejects one it does not know", async () => {
        const { build, appPath, progress } = createBuild({ plugins: { deviceInfo: true } })
        await build()
        const index = "MacShell/Sources/MacShell/Plugins/GeneratedPluginIndex.swift"
        expect(read(appRoot, ".catalyst", "mac", index)).toContain("DeviceInfoPlugin()")
        expect(progress.lines.join()).not.toContain("No Mac version")
        expect(fs.existsSync(appPath)).toBe(true)
        await expect(createBuild({ plugins: { typo: true } }).build()).rejects.toThrow(
            "Unknown plugin toggle key(s) in WEBVIEW_CONFIG.plugins: typo"
        )
    })

    it("does without an icon and an offline page", async () => {
        fs.rmSync(path.join(appRoot, "public"), { recursive: true })
        const { build, appPath } = createBuild()
        await build()
        expect(callsOf("sips")).toEqual([])
        expect(fs.readdirSync(path.join(appPath, "Contents", "Resources"))).toEqual([])
        expect(JSON.parse(read(appPath, "Contents", "Info.plist"))).not.toHaveProperty("CFBundleIconFile")
    })

    it("quits the copy that runs before it replaces it", async () => {
        const { build, appPath } = createBuild()
        write("build-output/mac/debug/Acme Shop.app/Contents/old", "")
        fs.writeFileSync(
            path.join(root, "ps.txt"),
            `  77 ${appPath}/Contents/MacOS/Acme Shop\n   1 /sbin/launchd\n`
        )
        const kill = vi.spyOn(process, "kill").mockImplementation(() => {
            expect(fs.existsSync(path.join(appPath, "Contents", "old"))).toBe(true)
            return true
        })
        await build()
        expect(kill.mock.calls).toEqual([[77, "SIGTERM"]])
        expect(callsOf("ps")).toHaveLength(2)
        expect(fs.existsSync(path.join(appPath, "Contents", "old"))).toBe(false)
    })

    it("goes on when that copy quits by itself first, and stops when it may not quit it", async () => {
        const { build, appPath } = createBuild()
        const running = () =>
            fs.writeFileSync(path.join(root, "ps.txt"), `77 ${appPath}/Contents/MacOS/Acme Shop\n`)
        const refuse = (code: string) => () => {
            throw Object.assign(new Error(`kill ${code}`), { code })
        }
        const kill = vi.spyOn(process, "kill").mockImplementation(refuse("ESRCH"))
        running()
        await build()
        expect(callsOf("open")).toHaveLength(1)
        kill.mockImplementation(refuse("EPERM"))
        running()
        await expect(build()).rejects.toThrow("kill EPERM")
        expect(callsOf("open")).toHaveLength(1)
    })
})

describe("a release build", () => {
    const release = { release: true }

    it("joins both architectures, turns the hardened runtime on and opens nothing", async () => {
        const identity = "Developer ID Application: Acme"
        const { build, summarize, appPath, progress } = createBuild(
            { mac: { signingIdentity: identity } },
            release
        )
        await build()
        expect(path.relative(appRoot, appPath)).toBe(
            path.join("build-output", "mac", "2.5.0-beta.1-42", "Acme Shop.app")
        )
        expect(read(appPath, "Contents", "MacOS", "Acme Shop")).toBe(
            "shell arm64-apple-macosx14.0\nshell x86_64-apple-macosx14.0\n"
        )
        // SwiftPM may write both to one path, so each has its own folder.
        const scratch = callsOf("xcrun").flatMap((call) => call[call.indexOf("--scratch-path") + 1] ?? [])
        expect(scratch.filter((dir) => dir.endsWith("arm64"))).toHaveLength(2)
        expect(scratch.filter((dir) => dir.endsWith("x86_64"))).toHaveLength(2)
        const [codesign] = callsOf("codesign")
        expect(codesign.slice(2, 7)).toEqual(["--sign", identity, "--options", "runtime", "--timestamp"])
        expect(callsOf("open")).toEqual([])
        expect(callsOf("ps")).toEqual([])
        expect(JSON.parse(read(appPath, "Contents", "Info.plist"))).not.toHaveProperty(
            "NSAppTransportSecurity"
        )

        summarize()
        expect(progress.lines).toContain(`signing    ${identity}`)
        expect(progress.lines).toContain("loads      https://shop.acme.com:443/")
        expect(progress.lines).toContain("Built the Mac app")
    })

    it("does not write over an earlier release", async () => {
        await createBuild({}, release).build()
        expect(() => createBuild({}, release)).toThrow(expect.objectContaining({ code: "NATIVE-011" }))
    })

    it("checks the settings before it runs anything", () => {
        expect(() => createBuild({ mac: { titleBar: "none" } })).toThrow(
            expect.objectContaining({ code: "MAC-001" })
        )
        expect(() => createBuild({ url: "http://localhost:4000" }, release)).toThrow(
            expect.objectContaining({ code: "NATIVE-001" })
        )
        expect(calls()).toEqual([])
    })
})

describe("when a command fails", () => {
    it.each([
        ["xcrun", "start build"],
        ["plutil", "start sign"],
        ["sips", "start sign"],
        ["iconutil", "start sign"],
        ["codesign", "start sign"],
    ])("%s stops the build at its step and the app is not opened", async (command, step) => {
        breakCommand(command)
        const { build, progress } = createBuild()
        const error: any = await build().then(
            () => null,
            (failure) => failure
        )
        // What the command said reaches the report, on the error or in its message.
        expect(`${error.message}${error.output ?? ""}`).toContain(`${command} broke`)
        expect(progress.steps.at(-1)).toBe(step)
        expect(callsOf("open")).toEqual([])
    })

    it("codesign names the certificate it could not use", async () => {
        breakCommand("codesign")
        const { build } = createBuild({ mac: { signingIdentity: "Acme" } })
        await expect(build()).rejects.toMatchObject({
            message: 'codesign could not sign the app as "Acme"',
            output: "codesign broke\n",
        })
    })

    it("leaves no temporary icon folder behind", async () => {
        const temp = path.join(root, "tmp")
        fs.mkdirSync(temp)
        vi.stubEnv("TMPDIR", temp)
        breakCommand("iconutil")
        await expect(createBuild().build()).rejects.toThrow()
        expect(fs.readdirSync(temp).filter((name) => name.includes("icon"))).toEqual([])
    })

    it.each([
        ["not square", png(1024, 512)],
        ["not a PNG", Buffer.from("GIF89a")],
    ])("an icon that is %s is MAC-001 with its own hint", async (_name, icon) => {
        write("public/icon.png", icon)
        await expect(createBuild().build()).rejects.toMatchObject({
            code: "MAC-001",
            hint: expect.stringContaining("public/icon.png"),
        })
        expect(callsOf("codesign")).toEqual([])
    })
})
