import fs from "fs"
import os from "os"
import path from "path"
import { afterEach, describe, expect, it } from "vitest"

import {
    checkSizedIconsCoverDevices,
    hasSizedAppIcons,
    resolveDeviceFamily,
} from "../../src/native/buildIos/deviceFamily.js"

const temps: string[] = []
afterEach(() => {
    for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

/** An app root whose public/ios/appIcons holds the given files (paths relative to that folder). */
function appWithIcons(files: string[] | null) {
    const appRoot = fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-ios-device-family-"))
    temps.push(appRoot)
    if (files) {
        const iconsDir = path.join(appRoot, "public", "ios", "appIcons")
        fs.mkdirSync(iconsDir, { recursive: true })
        for (const file of files) {
            fs.mkdirSync(path.dirname(path.join(iconsDir, file)), { recursive: true })
            fs.writeFileSync(path.join(iconsDir, file), "png")
        }
    }
    return appRoot
}

function thrown(run: () => unknown): any {
    try {
        run()
    } catch (error) {
        return error
    }
    return undefined
}

describe("resolveDeviceFamily", () => {
    it("is universal without the key, as every build was before it existed", () => {
        for (const ios of [undefined, {}, { deviceFamily: null }, { deviceFamily: "  " }]) {
            expect(resolveDeviceFamily(ios)).toEqual({
                name: "universal",
                targeted: "1,2",
                iphone: true,
                ipad: true,
            })
        }
    })

    it("maps each family to Xcode's TARGETED_DEVICE_FAMILY, ignoring case and spaces", () => {
        expect(resolveDeviceFamily({ deviceFamily: " iPhone " })).toEqual({
            name: "iphone",
            targeted: "1",
            iphone: true,
            ipad: false,
        })
        expect(resolveDeviceFamily({ deviceFamily: "ipad" })).toMatchObject({ targeted: "2", iphone: false })
        expect(resolveDeviceFamily({ deviceFamily: "UNIVERSAL" })).toMatchObject({ targeted: "1,2" })
    })

    it("fails an unknown family with IOS-016, naming the value", () => {
        for (const deviceFamily of ["tablet", "1", "toString"]) {
            const error = thrown(() => resolveDeviceFamily({ deviceFamily }))
            expect(error?.code).toBe("IOS-016")
            expect(error.message).toBe(`Unknown iOS device family: "${deviceFamily}"`)
        }
    })

    it("fails a value that is not a string, even one that reads like a family", () => {
        for (const [deviceFamily, shown] of [
            [1, "1"],
            [["iphone"], '["iphone"]'],
            [true, "true"],
        ] as const) {
            const error = thrown(() => resolveDeviceFamily({ deviceFamily }))
            expect(error?.code).toBe("IOS-016")
            expect(error.message).toBe(`Unknown iOS device family: ${shown}`)
        }
    })
})

describe("hasSizedAppIcons", () => {
    const iconsDir = (appRoot: string) => path.join(appRoot, "public", "ios", "appIcons")

    it("finds the names copyAppIcon uses, in subfolders too", () => {
        expect(hasSizedAppIcons(iconsDir(appWithIcons(["icon-60x60-3x.png"])))).toBe(true)
        expect(hasSizedAppIcons(iconsDir(appWithIcons(["set/icon-1024x1024-1x.JPG"])))).toBe(true)
    })

    it("ignores a missing or empty folder and files copyAppIcon would skip", () => {
        expect(hasSizedAppIcons(iconsDir(appWithIcons(null)))).toBe(false)
        expect(hasSizedAppIcons(iconsDir(appWithIcons([])))).toBe(false)
        const skipped = ["icon-76x76-2x.png", "icon-60x60-1x.png", "icon-60x60-3x.svg", "icon.png"]
        expect(hasSizedAppIcons(iconsDir(appWithIcons(skipped)))).toBe(false)
    })
})

describe("checkSizedIconsCoverDevices", () => {
    type Log = { message: string; type?: string }
    const recorder = () => {
        const logs: Log[] = []
        return { logs, log: (message: string, type?: string) => logs.push({ message, type }) }
    }
    const sized = () => appWithIcons(["icon-60x60-3x.png"])
    const appStore = { release: true, exportMethod: "app-store-connect" }

    it("fails an App Store release that targets iPad with sized icons, with IOS-017", () => {
        for (const ios of [{}, { deviceFamily: "universal" }, { deviceFamily: "ipad" }]) {
            const error = thrown(() =>
                checkSizedIconsCoverDevices(resolveDeviceFamily(ios), { appRoot: sized(), ...appStore })
            )
            expect(error?.code).toBe("IOS-017")
            expect(error.message).toBe("App icons do not cover iPad")
            expect(error.hint).toContain("WEBVIEW_CONFIG.ios.deviceFamily to iphone")
        }
    })

    it("only warns for a release that does not go through App Store Connect", () => {
        for (const exportMethod of ["release-testing", "enterprise", "debugging"]) {
            const { logs, log } = recorder()
            checkSizedIconsCoverDevices(resolveDeviceFamily({}), {
                appRoot: sized(),
                release: true,
                exportMethod,
                log,
            })
            expect(logs).toEqual([
                {
                    message: expect.stringMatching(
                        /^App icons do not cover iPad; App Store Connect would reject this build\. For an iPhone-only app/
                    ),
                    type: "warning",
                },
            ])
        }
    })

    it("says nothing in a debug build", () => {
        const { logs, log } = recorder()
        checkSizedIconsCoverDevices(resolveDeviceFamily({}), { appRoot: sized(), log })
        expect(logs).toEqual([])
    })

    it("accepts sized icons for an iPhone-only app", () => {
        const { logs, log } = recorder()
        const iphone = resolveDeviceFamily({ deviceFamily: "iphone" })
        checkSizedIconsCoverDevices(iphone, { appRoot: sized(), ...appStore, log })
        expect(logs).toEqual([])
    })

    it("accepts an iPad target without sized icons: the single icon covers every device", () => {
        const { logs, log } = recorder()
        const universal = resolveDeviceFamily({})
        checkSizedIconsCoverDevices(universal, { appRoot: appWithIcons(null), ...appStore, log })
        checkSizedIconsCoverDevices(universal, { appRoot: appWithIcons(["notes.txt"]), ...appStore, log })
        expect(logs).toEqual([])
    })
})
