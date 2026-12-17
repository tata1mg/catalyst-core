import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const manifestRel = 'img/pwa/manifest.webmanifest'
const manifest = JSON.parse(
    fs.readFileSync(path.join(root, 'static', manifestRel), 'utf8')
)

/** PNG width/height live in the IHDR chunk, bytes 16-23. */
const pngSize = (file) => {
    const buf = fs.readFileSync(file)
    assert.equal(buf.toString('ascii', 1, 4), 'PNG', `${file} is not a PNG`)
    return `${buf.readUInt32BE(16)}x${buf.readUInt32BE(20)}`
}

test('manifest has the fields Chrome needs to offer an install', () => {
    for (const key of ['name', 'short_name', 'start_url', 'display', 'theme_color', 'background_color']) {
        assert.ok(manifest[key], `manifest is missing ${key}`)
    }
    assert.match(manifest.theme_color, /^#[0-9a-f]{6}$/i)
    assert.ok(['standalone', 'minimal-ui', 'fullscreen'].includes(manifest.display))
})

test('every manifest icon exists and is the size it declares', () => {
    assert.ok(manifest.icons.length >= 3)
    for (const icon of manifest.icons) {
        const file = path.join(root, 'static', icon.src.replace(/^\//, ''))
        assert.ok(fs.existsSync(file), `${icon.src} does not exist`)
        assert.equal(pngSize(file), icon.sizes, `${icon.src} is not ${icon.sizes}`)
    }
})

test('icons cover 192, 512 and a maskable 512', () => {
    const has = (sizes, purpose) =>
        manifest.icons.some(
            (i) => i.sizes === sizes && (i.purpose || 'any').split(' ').includes(purpose)
        )
    assert.ok(has('192x192', 'any'), 'no 192 icon')
    assert.ok(has('512x512', 'any'), 'no 512 icon')
    assert.ok(has('512x512', 'maskable'), 'no maskable 512 icon')
})

test('the asset generator copies the manifest, so the server can serve it', () => {
    const copied = path.join(root, 'public', manifestRel)
    assert.ok(fs.existsSync(copied), 'run docs:generate; manifest was not copied to public/')
})

test('the document links the manifest, theme colours and touch icon', () => {
    const doc = fs.readFileSync(path.join(root, 'server/document.js'), 'utf8')
    assert.ok(doc.includes(`href="/${manifestRel}"`), 'no <link rel="manifest">')
    assert.ok(doc.includes('name="theme-color"'), 'no theme-color meta')
    assert.ok(doc.includes('rel="apple-touch-icon"'), 'no apple-touch-icon')
    for (const href of doc.match(/href="\/img\/pwa\/[^"]+"/g) ?? []) {
        const rel = href.slice(7, -1)
        assert.ok(fs.existsSync(path.join(root, 'static', rel)), `${rel} is linked but missing`)
    }
})
