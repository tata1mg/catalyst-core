import fs from "fs"
import os from "os"
import path from "path"
import { createRequire } from "module"
import { afterEach, beforeEach, expect, test } from "vitest"

const require = createRequire(import.meta.url)
const { processRemovedPermissions } = require("../../src/native/buildAndroid/permissions.js")

let pwd = ""
const manifest = (buildType: string) =>
    path.join(pwd, "androidProject", "app", "src", buildType, "AndroidManifest.xml")

beforeEach(() => {
    pwd = fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-permissions-"))
})
afterEach(() => fs.rmSync(pwd, { recursive: true, force: true }))

test("removes the listed permissions from that build type only", () => {
    const androidConfig = { removePermissions: ["CAMERA", "com.acme.permission.SCAN"] }
    processRemovedPermissions({ pwd }, androidConfig, { release: true })
    const xml = fs.readFileSync(manifest("release"), "utf8")
    expect(xml).toContain('<uses-permission android:name="android.permission.CAMERA" tools:node="remove" />')
    expect(xml).toContain('android:name="com.acme.permission.SCAN" tools:node="remove"')
    expect(fs.existsSync(manifest("debug"))).toBe(false)
})

test("writes nothing without the setting, and takes away an earlier build's file", () => {
    processRemovedPermissions({ pwd }, { removePermissions: ["CAMERA"] })
    processRemovedPermissions({ pwd }, {})
    expect(fs.existsSync(manifest("debug"))).toBe(false)
})
