import fs from "fs"
import { createRequire } from "module"
import os from "os"
import path from "path"
import { fileURLToPath } from "url"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, test } from "vitest"
import { BUNDLED_ORIGINS } from "../../src/native/nativeConfig.js"
import { Body } from "../../src/server/renderer/document/Body"

// A CJS build file loads with require, as in iosSigning.test.ts.
const require = createRequire(import.meta.url)
const { placeBundledApp } = require("../../src/native/buildIos/bundledFiles.js")

const native = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../src/native")
const kotlin = fs.readFileSync(
    path.join(native, "androidProject/app/src/main/java/io/yourname/androidproject/BundledApp.kt"),
    "utf8"
)
const swift = fs.readFileSync(
    path.join(native, "iosnativeWebView/CoreLogic/Sources/CatalystCoreLogic/Utils/BundledApp.swift"),
    "utf8"
)

// Both apps put the device's safe area into index.html by matching this text.
// If it drifts from what Body writes, the insets of every bundled app become 0.
test.each([
    ["BundledApp.kt", kotlin.match(/SAFE_AREA = Regex\("""(.+)"""\)/)![1]],
    ["BundledApp.swift", swift.match(/safeAreaPattern = #"(.+)"#/)![1]],
])("%s finds the safe area that Body writes", (_file, pattern) => {
    const safeArea = { top: 0, right: 0, bottom: 0, left: 0 }
    const html = renderToStaticMarkup(createElement(Body, { safeArea, nativeWebView: true } as never))
    expect(html).toMatch(new RegExp(pattern))
})

// What people save in a bundled app belongs to its address. A changed address
// would leave every update of a released app with empty storage.
test("the address of a bundled app is the released one, in the build and in both apps", () => {
    expect(BUNDLED_ORIGINS).toEqual({
        android: "https://appassets.androidplatform.net",
        ios: "catalyst-app://localhost",
    })
    expect(kotlin).toContain('HOST = "appassets.androidplatform.net"')
    expect(swift).toContain('scheme = "catalyst-app"')
})

describe("placeBundledApp: the web files in the Xcode project", () => {
    const temps: string[] = []
    const tempDir = () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-bundled-app-"))
        temps.push(dir)
        return dir
    }
    afterEach(() => {
        for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
    })

    function setup() {
        const appDir = tempDir()
        const projectFile = path.join(tempDir(), "project.pbxproj")
        fs.copyFileSync(
            path.join(native, "iosnativeWebView/iosnativeWebView.xcodeproj/project.pbxproj"),
            projectFile
        )
        const place = (dir: string | null) => placeBundledApp(dir, { appDir, projectFile })
        const bundle = (page: string) => {
            const dir = tempDir()
            fs.mkdirSync(path.join(dir, "assets"))
            fs.writeFileSync(path.join(dir, "index.html"), page)
            fs.writeFileSync(path.join(dir, "assets/app.js"), "")
            return dir
        }
        const project = () => fs.readFileSync(projectFile, "utf8")
        const files = () => {
            const dir = path.join(appDir, "bundled")
            return fs.existsSync(dir) ? (fs.readdirSync(dir, { recursive: true }) as string[]).sort() : []
        }
        return { appDir, place, bundle, project, files, untouched: project() }
    }

    it("adds the folder once to the group and to the resources, however often it builds", () => {
        const app = setup()
        app.place(app.bundle("first"))
        const once = app.project()
        const added = once.split("\n").filter((line) => !app.untouched.split("\n").includes(line))
        expect(added).toHaveLength(4)
        expect(once).toMatch(/\/\* iosnativeWebView \*\/ = \{[^}]*children = \([^)]*\/\* bundled \*\/,/)
        expect(once).toMatch(/\/\* Resources \*\/ = \{[^}]*files = \([^)]*\/\* bundled in Resources \*\/,/)

        app.place(app.bundle("second"))
        expect(app.project()).toBe(once)
        expect(app.files()).toEqual(["assets", "assets/app.js", "index.html"].map(path.normalize))
        const page = path.join(app.appDir, "bundled/index.html")
        expect(fs.readFileSync(page, "utf8")).toBe("second")
    })

    it("leaves the project as it was in a build that is not bundled", () => {
        const app = setup()
        app.place(null)
        expect(app.project()).toBe(app.untouched)

        app.place(app.bundle("first"))
        app.place(null)
        expect(app.project()).toBe(app.untouched)
        expect(app.files()).toEqual([])
    })
})
