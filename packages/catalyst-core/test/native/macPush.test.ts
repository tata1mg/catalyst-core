import fs from "fs"
import os from "os"
import path from "path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { writeApp } from "../../src/native/buildMac/app.js"
import { resolveMacConfig } from "../../src/native/buildMac/config.js"
import { writeMacProject } from "../../src/native/buildMac/project.js"
import { resolveMacPush } from "../../src/native/buildMac/push.js"

// The profile is JSON here. `security` hands it on as it is and `plutil` reads
// keys from it, both as small scripts first in PATH, so this runs on any system.

const nativeRoot = path.resolve(import.meta.dirname, "../../src/native")
const APS = "com.apple.developer.aps-environment"
const APP_ID = "com.acme.shop"
const PROFILE = {
    ExpirationDate: "2099-01-01T00:00:00Z",
    Platform: ["OSX"],
    Entitlements: {
        "com.apple.application-identifier": `TEAM123456.${APP_ID}`,
        "com.apple.developer.team-identifier": "TEAM123456",
        [APS]: "production",
    } as Record<string, string>,
}
const IDENTITY = {
    "com.apple.application-identifier": `TEAM123456.${APP_ID}`,
    "com.apple.developer.team-identifier": "TEAM123456",
}

const PLUTIL = `#!${process.execPath}
const fs = require("fs")
const [mode, key, ...rest] = process.argv.slice(2)
const file = rest.at(-1)
if (mode !== "-extract") {
    fs.writeFileSync(rest[1], fs.readFileSync(0))
} else {
    let value = JSON.parse(fs.readFileSync(file, "utf8"))
    for (const part of key.split(/(?<!\\\\)\\./)) value = value && value[part.replaceAll("\\\\.", ".")]
    if (value === undefined) process.exit(1)
    console.log(value)
}
`
const SECURITY = `#!/bin/sh
grep -q Entitlements "$4" || exit 1
cp "$4" "$6"
`

let appRoot: string

beforeEach(() => {
    appRoot = fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-mac-push-"))
    const bin = path.join(appRoot, "bin")
    fs.mkdirSync(bin)
    for (const [name, script] of Object.entries({
        plutil: PLUTIL,
        security: SECURITY,
        codesign: "#!/bin/sh\n",
    })) {
        fs.writeFileSync(path.join(bin, name), script, { mode: 0o755 })
    }
    vi.stubEnv("PATH", `${bin}${path.delimiter}${process.env.PATH}`)
})

afterEach(() => {
    vi.unstubAllEnvs()
    fs.rmSync(appRoot, { recursive: true, force: true })
})

const write = (name: string, value: unknown) =>
    fs.writeFileSync(path.join(appRoot, name), typeof value === "string" ? value : JSON.stringify(value))

function resolve(raw: object = {}, notifications = true) {
    const mac = resolveMacConfig({
        signingIdentity: "Developer ID Application: Acme (TEAM123456)",
        provisioningProfile: "shop.provisionprofile",
        ...raw,
    })
    return resolveMacPush({ appRoot, appId: APP_ID, mac, notifications })
}

function thrown(run: () => unknown): any {
    try {
        run()
    } catch (error) {
        return error
    }
    throw new Error("expected a throw")
}

describe("the config", () => {
    it("sends through Firebase, as the phones do, unless it says apns", () => {
        expect(resolveMacConfig({})).toMatchObject({ push: "firebase", provisioningProfile: "" })
        expect(resolveMacConfig({ push: "apns" }).push).toBe("apns")
        expect(thrown(() => resolveMacConfig({ push: "webpush" })).message).toContain("not firebase or apns")
        expect(thrown(() => resolveMacConfig({ provisioningProfile: {} })).code).toBe("MAC-001")
    })
})

describe("push with the profile's rights", () => {
    it("through Apple needs only the profile", () => {
        write("shop.provisionprofile", PROFILE)
        expect(resolve({ push: "apns" })).toMatchObject({
            provider: "apns",
            environment: "production",
            off: "",
            entitlements: { ...IDENTITY, [APS]: "production" },
            dependencies: [],
            infoPlist: {},
        })
    })

    it("through Firebase adds its package and its file, and keeps it from acting by itself", () => {
        write("shop.provisionprofile", PROFILE)
        write("GoogleService-Info.plist", { BUNDLE_ID: APP_ID })
        const push = resolve()
        expect(push.provider).toBe("firebase")
        expect(push.googleServices).toBe(path.join(appRoot, "GoogleService-Info.plist"))
        expect(push.dependencies.map((d: any) => d.package)).toEqual(["firebase-ios-sdk"])
        expect(push.infoPlist).toEqual({
            FirebaseAppDelegateProxyEnabled: false,
            FirebaseMessagingAutoInitEnabled: false,
        })
    })

    it("gives an app with a wildcard profile its own id", () => {
        const Entitlements = { ...IDENTITY, "com.apple.application-identifier": "TEAM123456.*" }
        write("shop.provisionprofile", { ...PROFILE, Entitlements })
        expect(resolve().entitlements).toEqual(IDENTITY)
    })
})

describe("no push, and why", () => {
    it.each([
        ["without a profile", { provisioningProfile: "" }, true, PROFILE, "provisioningProfile is not set"],
        ["with notifications off", {}, false, PROFILE, "notifications.enabled is not true"],
        [
            "with a profile without push",
            {},
            true,
            { ...PROFILE, Entitlements: IDENTITY },
            "does not have push notifications",
        ],
    ])("%s the app is built and says so", (_name, raw, notifications, profile, reason) => {
        write("shop.provisionprofile", profile)
        const push = resolve(raw, notifications)
        expect(push).toMatchObject({ provider: "", dependencies: [] })
        expect(push.off).toContain(reason)
        expect(push.entitlements).not.toHaveProperty([APS])
    })

    it.each([
        ["a missing file", {}, null, "shop.provisionprofile does not exist"],
        ["another file", {}, "hello", "is not a provisioning profile"],
        ["an ad hoc signature", { signingIdentity: "-" }, PROFILE, "an ad hoc signature cannot"],
        ["an iPhone profile", {}, { ...PROFILE, Platform: ["iOS"] }, "is not for a Mac app"],
        ["an old profile", {}, { ...PROFILE, ExpirationDate: "2020-01-01T00:00:00Z" }, "expired on 2020"],
        [
            "another app's profile",
            {},
            { ...PROFILE, Entitlements: { "com.apple.application-identifier": "TEAM123456.com.other" } },
            "is for com.other, not com.acme.shop",
        ],
        ["Firebase without its file", {}, PROFILE, "firebase needs GoogleService-Info.plist"],
    ])("%s stops the build", (_name, raw, profile, text) => {
        if (profile) write("shop.provisionprofile", profile)
        const error = thrown(() => resolve(raw))
        expect(error.code).toBe("MAC-001")
        expect(error.message).toContain(text)
    })

    it("another app's Firebase file stops the build", () => {
        write("shop.provisionprofile", PROFILE)
        write("GoogleService-Info.plist", { BUNDLE_ID: "com.other" })
        expect(thrown(() => resolve()).message).toContain("is for com.other, not com.acme.shop")
    })
})

describe("what the build makes of it", () => {
    const FIREBASE = {
        url: "https://github.com/firebase/firebase-ios-sdk",
        package: "firebase-ios-sdk",
        requirement: { type: "from", version: "12.3.0" },
        products: ["FirebaseAnalytics"],
    }
    async function project(push: ReturnType<typeof resolve>, dependencies: object[] = []) {
        const { project } = await writeMacProject({
            appRoot,
            nativeRoot,
            mac: resolveMacConfig({}),
            appName: "Shop",
            push,
            generateConstants: async (dir: string) => {
                fs.mkdirSync(path.join(dir, "CoreLogic"), { recursive: true })
            },
            composePlugins: (dir: string) => {
                fs.mkdirSync(path.join(dir, "Sources/Core/Plugins"), { recursive: true })
                return { dependencies } as any
            },
        })
        const read = (file: string) => fs.readFileSync(path.join(project, file), "utf8")
        return { manifest: read("Package.swift"), config: read("Sources/MacShell/MacConfig.swift") }
    }

    it("tells the shell who sends, and compiles Firebase only when it does", async () => {
        write("shop.provisionprofile", PROFILE)
        const apns = await project(resolve({ push: "apns" }))
        expect(apns.manifest).not.toContain("firebase")
        expect(apns.config).toContain('push = "apns"')
        expect(apns.config).toContain('pushEnvironment = "production"')

        write("GoogleService-Info.plist", { BUNDLE_ID: APP_ID })
        const firebase = await project(resolve(), [FIREBASE])
        expect(firebase.manifest.match(/firebase-ios-sdk", from/g)).toHaveLength(1)
        for (const product of ["FirebaseAnalytics", "FirebaseMessaging"]) {
            expect(firebase.manifest).toContain(`.product(name: "${product}", package: "firebase-ios-sdk")`)
        }
        const other = { ...FIREBASE, requirement: { type: "exact", version: "11.0.0" } }
        await expect(project(resolve(), [other])).rejects.toThrow("Mac package dependency conflict")
    })

    it("puts the profile and the entitlements where macOS looks for them", () => {
        write("shop.provisionprofile", PROFILE)
        write("GoogleService-Info.plist", { BUNDLE_ID: APP_ID })
        write("shell", "binary")
        const app = path.join(appRoot, "Shop.app")
        writeApp(app, {
            executable: path.join(appRoot, "shell"),
            publicPath: path.join(appRoot, "public"),
            workDir: appRoot,
            identity: "Acme",
            plugins: { resources: [] },
            push: resolve(),
            app: {
                appId: APP_ID,
                appName: "Shop",
                version: { marketing: "1.0.0", build: 1 },
                localHttp: false,
                release: true,
                icon: false,
            },
        })
        const read = (file: string) => JSON.parse(fs.readFileSync(path.join(appRoot, file), "utf8"))
        expect(read("Shop.app/Contents/embedded.provisionprofile")).toEqual(PROFILE)
        expect(read("Shop.app/Contents/Resources/GoogleService-Info.plist")).toEqual({ BUNDLE_ID: APP_ID })
        expect(read("Shop.app/Contents/Info.plist").FirebaseAppDelegateProxyEnabled).toBe(false)
        expect(read("MacShell.entitlements")).toMatchObject({ ...IDENTITY, [APS]: "production" })
    })
})
