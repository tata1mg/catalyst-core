import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, test } from "vitest"
import { Body } from "../../src/server/renderer/document/Body"

const kotlin = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../src/native/androidProject/app/src/main/java/io/yourname/androidproject/BundledApp.kt"
)

// BundledApp.kt puts the device's safe area into index.html by matching this
// text. If the two drift apart, the insets of every bundled app become 0.
test("BundledApp.kt finds the safe area that Body writes", () => {
    const pattern = fs.readFileSync(kotlin, "utf8").match(/SAFE_AREA = Regex\("""(.+)"""\)/)![1]
    const safeArea = { top: 0, right: 0, bottom: 0, left: 0 }
    const html = renderToStaticMarkup(createElement(Body, { safeArea, nativeWebView: true } as never))
    expect(html).toMatch(new RegExp(pattern))
})
