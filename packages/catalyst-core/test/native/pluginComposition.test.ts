import fs from "fs"
import os from "os"
import path from "path"
import { createRequire } from "module"
import { fileURLToPath } from "url"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

const require = createRequire(import.meta.url)
const { composeIosPlugins } = require("../../src/native/pluginComposerIos.js")
const { composeAndroidPlugins } = require("../../src/native/pluginComposerAndroid.js")
const {
    discoverInternalPlugins,
    parsePluginManifest,
    resolveAIPluginSource,
    resolveInternalPluginsRoot,
    resolvePackagePluginRoots,
    resolvePluginConfig,
} = require("../../src/native/internalPluginUtils.js")

const here = path.dirname(fileURLToPath(import.meta.url))
const coreNative = path.resolve(here, "../../src/native")
const corePluginsRoot = path.join(coreNative, "internal-plugins")
const contactsPackage = path.resolve(here, "../../../catalyst-contacts")
const contactsPlugins = path.join(contactsPackage, "plugins")

let dir: string
let plugins: string
let project: string
let logged: string[]
const log = (message: string) => logged.push(message)

beforeEach(() => {
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-plugins-")))
    plugins = path.join(dir, "plugins")
    project = path.join(dir, "project")
    logged = []
    fs.mkdirSync(plugins)
    write(
        "project/app/src/main/AndroidManifest.xml",
        "<manifest>\n    <application>\n    </application>\n</manifest>\n"
    )
    write("project/app/build.gradle.kts", 'dependencies {\n    implementation("a:kept:1")\n}\n')
    write("project/app/proguard-rules.pro", "-dontwarn kept\n")
})

afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
})

function write(file: string, content: string) {
    const target = path.join(dir, file)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, content)
}

const read = (file: string) => fs.readFileSync(path.join(project, file), "utf8")

/** Writes a complete plugin for both platforms. `ios`, `android` and `rest` change its manifest. */
function plugin(name: string, { ios = {}, android = {}, ...rest }: Record<string, any> = {}) {
    const manifest = {
        id: `test.${name}`,
        configKey: name,
        version: "1.0.0",
        displayName: name,
        description: name,
        category: "test",
        platforms: ["ios", "android"],
        commands: ["run"],
        ios: ios && { className: "Main", ...ios },
        android: android && { className: `pkg.${name}.Main`, ...android },
        ...rest,
    }
    write(`plugins/${name}/manifest.json`, JSON.stringify(manifest))
    write(`plugins/${name}/ios/Main.swift`, "class Main {}")
    write(`plugins/${name}/android/Main.kt`, "class Main")
    return path.join(plugins, name)
}

const composeIos = (pluginConfig: unknown) =>
    composeIosPlugins({ corePluginsRoot: plugins, iosProjectPath: project, pluginConfig, log })
const composeAndroid = (pluginConfig: unknown) =>
    composeAndroidPlugins({ corePluginsRoot: plugins, androidProjectPath: project, pluginConfig, log })

describe("plugin manifests", () => {
    const parse = (manifest: object) => () => parsePluginManifest(plugin("one", manifest))
    const dependency = (entry: unknown) => parse({ ios: { dependencies: [entry] } })
    const remote = { url: "https://example.com/kit.git", products: ["Kit"], from: "1.0.0" }

    it.each([
        ["a blank id", { id: " " }, "Invalid 'id'"],
        ["no platforms", { platforms: undefined }, "'platforms' is required and must be an array"],
        ["an empty command list", { commands: [] }, "'commands' is required and must be non-empty"],
        ["no android config", { android: null }, "'android' config is required"],
        ["no ios config", { ios: null }, "'ios' config is required"],
        ["an infoPlist list", { ios: { infoPlist: [] } }, "'ios.infoPlist' must be an object"],
        ["a urlSchemes object", { ios: { urlSchemes: {} } }, "'ios.urlSchemes' must be an array"],
        ["a text url scheme", { ios: { urlSchemes: ["x"] } }, "'ios.urlSchemes[0]' must be an object"],
        ["a dependencies object", { ios: { dependencies: {} } }, "'ios.dependencies' must be an array"],
    ])("refuses %s", (_, manifest, message) => {
        expect(parse(manifest)).toThrow(message)
    })

    it.each([
        ["a text entry", "kit", "'ios.dependencies[0]' must be an object"],
        ["a repeated product", { ...remote, products: ["Kit", "Kit"] }, "Duplicate product(s)"],
        ["two versions", { ...remote, exact: "1.0.0" }, "exactly one version requirement"],
        ["no version", { ...remote, from: undefined }, "exactly one version requirement"],
        ["a url without a name", { ...remote, url: "/" }, "Unable to derive package identity"],
        ["a path outside the plugin", { path: "../../x", products: ["Kit"] }, "must stay within"],
        ["a missing path", { path: "none", products: ["Kit"] }, "does not exist"],
        ["a path with a version", { path: "ios", from: "1", products: ["Kit"] }, "must not also set"],
        ["a path with a repeated product", { path: "ios", products: ["K", "K"] }, "Duplicate product(s)"],
    ])("refuses an iOS dependency with %s", (_, entry, message) => {
        expect(dependency(entry)).toThrow(message)
    })

    it("refuses a local package that is a link out of the plugin", () => {
        fs.mkdirSync(path.join(dir, "outside"))
        const pluginDir = plugin("one", { ios: { dependencies: [{ path: "link", products: ["Kit"] }] } })
        fs.symlinkSync(path.join(dir, "outside"), path.join(pluginDir, "link"))
        expect(() => parsePluginManifest(pluginDir)).toThrow("resolves outside the plugin directory")
    })

    it("reads remote and local iOS dependencies", () => {
        const pluginDir = plugin("one", {
            ios: {
                dependencies: [
                    remote,
                    { url: "https://example.com/b", package: "Named", products: ["B"], exact: "2.0.0" },
                    { path: "ios", products: ["Local"] },
                    { path: "ios", package: "Own", products: ["Local"] },
                ],
            },
        })
        const local = { url: path.join(pluginDir, "ios"), requirement: { type: "path", version: "local" } }
        expect(parsePluginManifest(pluginDir).ios.dependencies).toMatchObject([
            { package: "kit", requirement: { type: "from", version: "1.0.0" } },
            { package: "Named", requirement: { type: "exact", version: "2.0.0" } },
            { ...local, package: "ios" },
            { ...local, package: "Own" },
        ])
    })

    it("names the file that is not JSON, or cannot be read", () => {
        write("plugins/broken/manifest.json", "{")
        expect(() => discoverInternalPlugins(plugins)).toThrow(/Invalid JSON in plugin manifest .*broken/)
        fs.rmSync(path.join(plugins, "broken"), { recursive: true })
        fs.mkdirSync(path.join(plugins, "folder", "manifest.json"), { recursive: true })
        expect(() => discoverInternalPlugins(plugins)).toThrow(/Failed to read plugin manifest .*folder/)
    })

    it("skips files and directories without a manifest, and says when there is no directory", () => {
        plugin("one")
        write("plugins/README.md", "")
        write("plugins/empty/notes.txt", "")
        expect(discoverInternalPlugins(plugins, log).map(({ id }: { id: string }) => id)).toEqual([
            "test.one",
        ])
        expect(discoverInternalPlugins("", log)).toEqual([])
        expect(logged).toEqual(["No internal plugin directory found at <empty>"])
    })
})

describe("plugin settings", () => {
    it("takes only an object of booleans", () => {
        expect(resolvePluginConfig({})).toEqual({})
        expect(resolvePluginConfig({ plugins: { one: true } })).toEqual({ one: true })
        expect(() => resolvePluginConfig({ plugins: [] })).toThrow("must be an object with boolean values")
        expect(() => resolvePluginConfig({ plugins: { one: "yes" } })).toThrow("must be boolean")
    })

    it("adds catalyst-ai only when it is enabled and installed", () => {
        const enabled = { ai: { enabled: true } }
        const nothing = { roots: [], toggles: {} }
        expect(resolveAIPluginSource({}, dir, log)).toEqual(nothing)
        expect(logged).toEqual([])
        expect(resolveAIPluginSource(enabled, dir, log)).toEqual(nothing)
        expect(logged[0]).toContain("catalyst-ai not found")

        const root = path.join(dir, "node_modules", "catalyst-ai", "plugins")
        fs.mkdirSync(root, { recursive: true })
        expect(resolveAIPluginSource(enabled, dir, log)).toEqual({ roots: [root], toggles: { ai: true } })
    })

    it("prefers the built plugins over the sources", () => {
        expect(resolveInternalPluginsRoot(dir)).toBe(path.join(dir, "src", "native", "internal-plugins"))
        const built = path.join(dir, "dist", "native", "internal-plugins")
        fs.mkdirSync(built, { recursive: true })
        expect(resolveInternalPluginsRoot(dir)).toBe(built)
    })
})

describe.each([
    ["iOS", "ios", composeIos],
    ["Android", "android", composeAndroid],
])("composing for %s", (_, platform, compose) => {
    it("turns a plugin on by its key or its id, and leaves the rest off", () => {
        plugin("one")
        plugin("two")
        plugin("three")
        expect(compose({ one: true, "test.two": true })).toMatchObject({ pluginCount: 2, commandCount: 2 })
        expect(logged).toContain("Plugin disabled by config: test.three")
        expect(compose(null).pluginCount).toBe(0)
    })

    it("leaves out a plugin made for the other platform", () => {
        plugin("one", { platforms: [platform === "ios" ? "android" : "ios"] })
        expect(compose({ one: true }).pluginCount).toBe(0)
        expect(logged).toContain(`Plugin enabled but not supported on ${platform}: test.one`)
    })

    it.each([
        ["a list", ["one"], "must be an object with boolean values"],
        ["text", { one: "true" }, "'WEBVIEW_CONFIG.plugins.one' must be boolean"],
        ["a blank key", { " ": true }, "Invalid 'plugins.<key>'"],
        ["an unknown key", { other: true }, "Unknown plugin toggle key(s) in WEBVIEW_CONFIG.plugins: other"],
        ["both on and off", { one: true, "test.one": false }, "Conflicting toggle values"],
    ])("refuses settings with %s", (_name, config, message) => {
        plugin("one")
        expect(() => compose(config)).toThrow(message)
    })

    it.each([
        ["id", { id: "test.one" }, "Duplicate plugin id detected: test.one"],
        ["configKey", { configKey: "one" }, "Duplicate configKey detected: one"],
        ["key that is another's id", { configKey: "test.one" }, "Plugin selector collision for 'test.one'"],
        ["command twice", { commands: ["run", "run"] }, "Duplicate command(s) detected"],
    ])("refuses a second plugin with the same %s", (_name, manifest, message) => {
        plugin("one")
        plugin("two", manifest)
        expect(() => compose({})).toThrow(message)
    })

    it("refuses a plugin whose sources are missing", () => {
        const source = path.join(plugin("one"), platform)
        const [file] = fs.readdirSync(source)
        fs.renameSync(path.join(source, file), path.join(source, `Other${path.extname(file)}`))
        expect(() => compose({ one: true })).toThrow("Declared class")
        fs.rmSync(path.join(source, `Other${path.extname(file)}`))
        expect(() => compose({ one: true })).toThrow("source files found for selected plugin 'test.one'")
        fs.rmSync(source, { recursive: true })
        expect(() => compose({ one: true })).toThrow(
            "source directory missing for selected plugin 'test.one'"
        )
    })
})

describe("what an iOS plugin brings", () => {
    const kit = { url: "https://example.com/kit", products: ["Kit"], from: "1.0.0" }

    it("merges Info.plist values, entitlements, schemes and packages of several plugins", () => {
        const shared = { Text: "same", List: ["a"], Nested: { left: 1 } }
        plugin("one", {
            ios: {
                infoPlist: shared,
                entitlements: { groups: ["a"] },
                urlSchemes: [{ schemes: ["b", "a", "a"] }],
                querySchemes: ["maps"],
                dependencies: [kit],
            },
        })
        plugin("two", {
            ios: {
                infoPlist: { ...shared, List: ["a", "b"], Nested: { right: 2 } },
                entitlements: { groups: ["b"] },
                urlSchemes: [{ name: "own", schemes: ["c"] }],
                querySchemes: ["maps", "mail"],
                dependencies: [
                    { ...kit, products: ["Extra", "Kit"] },
                    { ...kit, url: "https://example.com/a" },
                ],
            },
        })

        const result = composeIos({ one: true, two: true })
        expect(result.infoPlist).toEqual({ Text: "same", List: ["a", "b"], Nested: { left: 1, right: 2 } })
        expect(result.entitlements).toEqual({ groups: ["a", "b"] })
        expect(result.urlSchemes).toEqual([
            { name: "test.one", schemes: ["a", "b"] },
            { name: "own", schemes: ["c"] },
        ])
        expect(result.querySchemes).toEqual(["mail", "maps"])
        expect(result.iosDependencies).toMatchObject([
            { url: "https://example.com/a", products: ["Kit"] },
            { url: "https://example.com/kit", products: ["Extra", "Kit"] },
        ])
    })

    it.each([
        ["Info.plist text", { infoPlist: { Text: "a" } }, { infoPlist: { Text: "b" } }, "Conflicting values"],
        [
            "versions",
            { dependencies: [kit] },
            { dependencies: [{ ...kit, from: "2.0.0" }] },
            "version conflict",
        ],
        ["names", { dependencies: [kit] }, { dependencies: [{ ...kit, package: "X" }] }, "identity conflict"],
    ])("refuses plugins with conflicting %s", (_, first, second, message) => {
        plugin("one", { ios: first })
        plugin("two", { ios: second })
        expect(() => composeIos({ one: true, two: true })).toThrow(message)
    })

    it.each([
        ["CFBundleURLTypes", "ios.urlSchemes"],
        ["LSApplicationQueriesSchemes", "ios.querySchemes"],
    ])("sends %s to its own field", (key, field) => {
        plugin("one", { ios: { infoPlist: { [key]: [] } } })
        expect(() => composeIos({})).toThrow(`must use '${field}'`)
    })

    it("bundles files and whole directories under the plugin's own name", () => {
        const pluginDir = plugin("one", { ios: { resources: ["ios/resources", "ios/a.json", "b.json"] } })
        for (const file of ["ios/resources/deep/c.json", "ios/a.json", "b.json"]) {
            write(`plugins/one/${file}`, "{}")
        }
        const at = (bundled: string, source: string) => ({
            pluginId: "test.one",
            sourcePath: path.join(pluginDir, source),
            bundleRelativePath: `PluginResources/test_one/${bundled}`,
        })
        expect(composeIos({ one: true }).resources).toEqual([
            at("a.json", "ios/a.json"),
            at("b.json", "b.json"),
            at("deep/c.json", "ios/resources/deep/c.json"),
        ])
    })

    it("refuses resources that are missing or outside the plugin", () => {
        plugin("one", { ios: { resources: ["none.json"] } })
        expect(() => composeIos({})).toThrow("iOS resource path not found")
        plugin("one", { ios: { resources: ["../secret"] } })
        expect(() => composeIos({})).toThrow("must stay within plugin directory")
        const pluginDir = plugin("one", { ios: { resources: ["link"] } })
        write("secret", "")
        fs.symlinkSync(path.join(dir, "secret"), path.join(pluginDir, "link"))
        expect(() => composeIos({})).toThrow("resolves outside plugin directory")
    })
})

describe("what an Android plugin brings", () => {
    it("adds dependencies and assets, replaces entries from before the markers, and takes all out again", () => {
        plugin("one", { android: { dependencies: ["a:lib:1"], permissions: ["P"] } })
        write("plugins/one/assets/common/deep/a.txt", "a")
        write("plugins/one/assets/android/b.txt", "b")
        const files = ["app/build.gradle.kts", "app/src/main/AndroidManifest.xml", "app/proguard-rules.pro"]
        const legacy = [
            'dependencies {\n    implementation("a:kept:1")\n    implementation("a:lib:1")\n}\n',
            '<manifest>\n    <uses-permission android:name="P" />\n    <application>\n    </application>\n</manifest>\n',
            "-dontwarn kept\n-keep class pkg.one.Main { *; }\n",
        ]
        files.forEach((file, i) => write(`project/${file}`, legacy[i]))

        composeAndroid({ one: true })
        composeAndroid({ one: true })
        const own = ['implementation("a:lib:1")', 'android:name="P"', "-keep class pkg.one.Main"]
        files.forEach((file, i) => expect(read(file).split(own[i])).toHaveLength(2))
        const assets = "app/src/main/assets/plugins/test_one"
        expect(read(`${assets}/common/deep/a.txt`)).toBe("a")
        expect(read(`${assets}/android/b.txt`)).toBe("b")

        composeAndroid({})
        files.forEach((file, i) => expect(read(file)).not.toContain(own[i]))
        expect(read(files[0])).toContain('implementation("a:kept:1")')
        expect(read(files[2])).toContain("-dontwarn kept")
        expect(fs.existsSync(path.join(project, assets))).toBe(false)
    })

    it("refuses dependencies that are incomplete or need two versions", () => {
        plugin("one", { android: { dependencies: ["a:lib"] } })
        expect(() => composeAndroid({})).toThrow("must be in 'group:artifact:version' format")
        plugin("one", { android: { dependencies: ["a:lib:1"] } })
        plugin("two", { android: { dependencies: ["a:lib:2"] } })
        expect(() => composeAndroid({})).toThrow("Dependency version conflict for 'a:lib'")
    })

    it("refuses a class that exists twice", () => {
        plugin("one")
        write("plugins/one/android/again/Main.java", "class Main {}")
        expect(() => composeAndroid({ one: true })).toThrow("resolved to multiple source files")
    })

    it("refuses a Gradle file without a complete dependencies block", () => {
        write("project/app/build.gradle.kts", "android {}\n")
        expect(() => composeAndroid({})).toThrow("Could not find dependencies block")
        write("project/app/build.gradle.kts", "dependencies {\n")
        expect(() => composeAndroid({})).toThrow("Could not find end of dependencies block")
    })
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
