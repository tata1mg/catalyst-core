import { spawnSync } from "child_process"
import fs from "fs"
import os from "os"
import path from "path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

import createIosConfigPhase from "../../src/native/buildIos/config.js"
import { resolveMacConfig } from "../../src/native/buildMac/config.js"
import { writeMacProject } from "../../src/native/buildMac/project.js"
import { resolveMacPush } from "../../src/native/buildMac/push.js"
import { composeMacPlugins } from "../../src/native/pluginComposerIos.js"

// The Mac shell's own Swift tests, MacShellTests next to this file. The shell
// only compiles in the project a build puts together, so they run in one.
// It takes a Mac and about a minute: npm run test:mac-shell.

const nativeRoot = path.resolve(import.meta.dirname, "../../src/native")
let root: string

const progress = { start() {}, complete() {}, fail() {}, log() {} }

const TEST_TARGET = `        .testTarget(
            name: "MacShellTests",
            dependencies: ["MacShell", .product(name: "CatalystCoreLogic", package: "CoreLogic")]
        ),
`

describe.runIf(process.env.TEST_MAC_SHELL)("the Mac shell", () => {
    beforeAll(() => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-mac-shell-"))
    })
    afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

    it("passes its Swift tests", { timeout: 600_000 }, async () => {
        const { project } = await writeMacProject({
            appRoot: root,
            nativeRoot,
            mac: resolveMacConfig({}),
            push: resolveMacPush({
                appRoot: root,
                appId: "com.acme.shop",
                mac: resolveMacConfig({}),
                notifications: false,
            }),
            appName: "Shell Tests",
            generateConstants: (projectDir: string) =>
                createIosConfigPhase({
                    WEBVIEW_CONFIG: {
                        ios: {},
                        googleSignIn: {
                            enabled: true,
                            clientId: "web.apps.googleusercontent.com",
                            iosClientId: "ios.apps.googleusercontent.com",
                        },
                    },
                    iosConfig: {},
                    PROJECT_DIR: projectDir,
                    PUBLIC_PATH: path.join(root, "public"),
                    url: "http://localhost:3005",
                    progress,
                } as any).generateConfigConstants(),
            composePlugins: (projectPath: string) =>
                composeMacPlugins({
                    corePluginsRoot: path.join(nativeRoot, "internal-plugins"),
                    projectPath,
                    pluginConfig: {},
                    log: () => {},
                }),
        })
        fs.cpSync(
            path.join(import.meta.dirname, "MacShellTests"),
            path.join(project, "Tests/MacShellTests"),
            {
                recursive: true,
            }
        )
        const manifest = path.join(project, "Package.swift")
        fs.writeFileSync(
            manifest,
            fs.readFileSync(manifest, "utf8").replace("    targets: [\n", (line) => line + TEST_TARGET)
        )

        const run = spawnSync("xcrun", ["swift", "test", "--package-path", project], { encoding: "utf8" })
        const output = run.stdout + run.stderr
        // Without the compiler's own command lines, which are long.
        const problems = output.split("\n").filter((line) => line.length < 1000 && /error:/.test(line))
        expect(run.status, problems.join("\n") || output.slice(-3000)).toBe(0)
        // A run that found no tests ends well too.
        expect(output).toMatch(/Executed [1-9]\d* tests?, with 0 failures/)
    })
})
