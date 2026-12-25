"use strict"

const fs = require("fs")
const path = require("path")

/**
 * WEBVIEW_CONFIG.android.iconBackground: the launcher cuts the icon to its own
 * shape, with this colour behind the picture. A plain icon, which is what an app
 * without the setting has, is shrunk onto a white circle by most launchers.
 *
 * @param {string} res - the Android project's res folder
 * @param {string} picture - the icon file
 * @param {string} [background] - without one, only what an earlier build wrote is removed
 */
function writeAdaptiveIcon(res, picture, background) {
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - res is in catalyst-core's own dist/native folder.
    const xml = path.join(res, "mipmap-anydpi-v26", "icon.xml")
    // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - res is in catalyst-core's own dist/native folder.
    const pictures = path.join(res, "mipmap-xxxhdpi-v26")
    fs.rmSync(xml, { force: true })
    fs.rmSync(pictures, { recursive: true, force: true })
    if (!background) return

    fs.mkdirSync(pictures, { recursive: true })
    fs.copyFileSync(picture, `${pictures}/icon_picture${path.extname(picture)}`)
    fs.mkdirSync(path.dirname(xml), { recursive: true })
    // A launcher shows the middle two thirds of an adaptive icon. 16% on each side
    // makes the whole picture just cover that part.
    fs.writeFileSync(
        xml,
        `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background>
        <color android:color="${background}" />
    </background>
    <foreground>
        <inset android:drawable="@mipmap/icon_picture" android:inset="16%" />
    </foreground>
</adaptive-icon>
`
    )
}

module.exports = { writeAdaptiveIcon }
