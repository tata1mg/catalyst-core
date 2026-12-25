import fs from "fs"
import os from "os"
import path from "path"
import { createRequire } from "module"
import { afterEach, beforeEach, expect, test } from "vitest"

const require = createRequire(import.meta.url)
const { writeAdaptiveIcon } = require("../../src/native/buildAndroid/adaptiveIcon.js")

let res = ""
beforeEach(() => {
    res = fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-adaptive-icon-"))
    fs.writeFileSync(path.join(res, "source.png"), "picture")
})
afterEach(() => fs.rmSync(res, { recursive: true, force: true }))

test("puts the picture on the colour", () => {
    writeAdaptiveIcon(res, path.join(res, "source.png"), "#1D1B17")
    const xml = fs.readFileSync(path.join(res, "mipmap-anydpi-v26/icon.xml"), "utf8")
    expect(xml).toContain('<color android:color="#1D1B17" />')
    expect(xml).toContain('android:drawable="@mipmap/icon_picture"')
    expect(fs.readFileSync(path.join(res, "mipmap-xxxhdpi-v26/icon_picture.png"), "utf8")).toBe("picture")
})

test("without a colour, leaves nothing of an earlier build", () => {
    writeAdaptiveIcon(res, path.join(res, "source.png"), "#1D1B17")
    writeAdaptiveIcon(res, path.join(res, "source.png"))
    expect(fs.existsSync(path.join(res, "mipmap-anydpi-v26/icon.xml"))).toBe(false)
    expect(fs.existsSync(path.join(res, "mipmap-xxxhdpi-v26"))).toBe(false)
})
