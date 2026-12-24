import fs from "fs"
import os from "os"
import path from "path"
import { createRequire } from "module"
import { fileURLToPath } from "url"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

const require = createRequire(import.meta.url)
const { composeIosPlugins } = require("../../src/native/pluginComposerIos.js")
const { composeAndroidPlugins } = require("../../src/native/pluginComposerAndroid.js")
const { resolvePackagePluginRoots } = require("../../src/native/internalPluginUtils.js")

const here = path.dirname(fileURLToPath(import.meta.url))
const coreNative = path.resolve(here, "../../src/native")
const corePluginsRoot = path.join(coreNative, "internal-plugins")
const contactsPackage = path.resolve(here, "../../../catalyst-contacts")
const contactsPlugins = path.join(contactsPackage, "plugins")
const log = () => {}

let dir: string

beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-contacts-compose-"))
})

afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
})

function writeJson(file: string, value: object) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify(value))
}

describe("resolvePackagePluginRoots", () => {
    it("finds the plugins of the app's dependencies, hoisted or not, and of nothing else", () => {
        const app = path.join(dir, "apps", "one")
        writeJson(path.join(app, "package.json"), {
            dependencies: { near: "1", hoisted: "1", plain: "1", missing: "1" },
        })
        const plugins = { catalyst: { plugins: "plugins" } }
        writeJson(path.join(app, "node_modules", "near", "package.json"), plugins)
        writeJson(path.join(dir, "node_modules", "hoisted", "package.json"), plugins)
        writeJson(path.join(app, "node_modules", "plain", "package.json"), {})
        writeJson(path.join(app, "node_modules", "undeclared", "package.json"), plugins)

        expect(resolvePackagePluginRoots(app)).toEqual([
            path.join(dir, "node_modules", "hoisted", "plugins"),
            path.join(app, "node_modules", "near", "plugins"),
        ])
    })

    it("finds catalyst-contacts, and not catalyst-ai, which ai.enabled adds", () => {
        writeJson(path.join(dir, "package.json"), {
            dependencies: { "catalyst-contacts": "1", "catalyst-ai": "1" },
        })
        fs.mkdirSync(path.join(dir, "node_modules"))
        for (const name of ["catalyst-contacts", "catalyst-ai"]) {
            fs.symlinkSync(path.resolve(contactsPackage, "..", name), path.join(dir, "node_modules", name))
        }
        expect(resolvePackagePluginRoots(dir)).toEqual([
            path.join(dir, "node_modules", "catalyst-contacts", "plugins"),
        ])
    })

    it("returns nothing for a directory without a package.json", () => {
        expect(resolvePackagePluginRoots(dir)).toEqual([])
    })
})

describe("composing the contacts plugin on iOS", () => {
    const compose = (pluginConfig: object) =>
        composeIosPlugins({
            corePluginsRoot,
            externalPluginRoots: [contactsPlugins],
            iosProjectPath: dir,
            pluginConfig,
            log,
        })
    const pluginsDir = () => path.join(dir, "Sources", "Core", "Plugins")

    it("adds the sources, the registry entry and the permission text", () => {
        const composition = compose({ contacts: true })
        expect(composition.pluginCount).toBe(1)
        expect(Object.keys(composition.infoPlist)).toEqual(["NSContactsUsageDescription"])
        expect(composition.entitlements).toEqual({})

        const index = fs.readFileSync(path.join(pluginsDir(), "GeneratedPluginIndex.swift"), "utf8")
        expect(index).toContain('"io.catalyst.contacts": { ContactsPlugin() }')
        expect(index).toContain('"io.catalyst.contacts": Set(["pick", "readAll"])')

        const copied = path.join(pluginsDir(), "Internal", "io_catalyst_contacts")
        expect(fs.readdirSync(copied, { recursive: true }).sort()).toEqual([
            "ContactsPlugin.swift",
            "Support",
            path.join("Support", "ContactMapper.swift"),
            path.join("Support", "ContactPages.swift"),
        ])
    })

    it("adds nothing until the app turns it on", () => {
        expect(compose({})).toMatchObject({ pluginCount: 0, infoPlist: {} })
        expect(fs.readdirSync(path.join(pluginsDir(), "Internal"))).toEqual([])
    })
})

describe("composing the contacts plugin on Android", () => {
    const template = path.join(coreNative, "androidProject", "app")
    const app = () => path.join(dir, "app")
    const read = (file: string) => fs.readFileSync(path.join(app(), file), "utf8")
    const compose = (pluginConfig: object) =>
        composeAndroidPlugins({
            corePluginsRoot,
            externalPluginRoots: [contactsPlugins],
            androidProjectPath: dir,
            pluginConfig,
            log,
        })

    beforeEach(() => {
        for (const file of ["src/main/AndroidManifest.xml", "build.gradle.kts", "proguard-rules.pro"]) {
            fs.mkdirSync(path.dirname(path.join(app(), file)), { recursive: true })
            fs.copyFileSync(path.join(template, file), path.join(app(), file))
        }
    })

    it("adds the sources, the registry entry, the keep rule and the permission, and takes them out again", () => {
        const plugins = "src/main/java/io/yourname/androidproject/plugins"
        const className = "io.yourname.androidproject.plugins.internal.contacts.ContactsPlugin"
        const permission = '<uses-permission android:name="android.permission.READ_CONTACTS" />'

        expect(compose({ contacts: true })).toEqual({ pluginCount: 1, commandCount: 2 })
        expect(read("src/main/AndroidManifest.xml")).toContain(permission)
        expect(read("proguard-rules.pro")).toContain(`-keep class ${className} { *; }`)
        expect(read(`${plugins}/GeneratedPluginIndex.kt`)).toContain(
            `"io.catalyst.contacts" to "${className}"`
        )
        expect(read(`${plugins}/GeneratedPluginIndex.kt`)).toContain(
            '"io.catalyst.contacts" to setOf("pick", "readAll")'
        )
        expect(fs.readdirSync(path.join(app(), plugins, "internal", "io_catalyst_contacts")).sort()).toEqual([
            "ContactMapper.kt",
            "ContactsPlugin.kt",
        ])

        expect(compose({ contacts: false }).pluginCount).toBe(0)
        expect(read("src/main/AndroidManifest.xml")).not.toContain("READ_CONTACTS")
        expect(read("proguard-rules.pro")).not.toContain("ContactsPlugin")
    })

    it("never declares the write permission", () => {
        compose({ contacts: true })
        expect(read("src/main/AndroidManifest.xml")).not.toContain("WRITE_CONTACTS")
    })
})
