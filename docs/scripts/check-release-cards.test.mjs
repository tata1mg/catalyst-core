import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { compile } from 'sass'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { JSDOM } from 'jsdom'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'

const releases = JSON.parse(fs.readFileSync(new URL('../release-pages.json', import.meta.url), 'utf8'))
const require = createRequire(import.meta.url)

test('the releases index links every release and renders archive artwork as HTML', async () => {
    const manifest = JSON.parse(fs.readFileSync(new URL('../src/js/generated/docsManifest.json', import.meta.url), 'utf8'))
    const customised = manifest.find((page) => page.url === `/releases/${releases[1].version}`)
    customised.release.card = { tone: 'mint' }
    const { outputFiles } = await build({
        entryPoints: [fileURLToPath(new URL('../src/js/containers/Releases/ReleasesIndex.js', import.meta.url))],
        bundle: true,
        write: false,
        platform: 'node',
        format: 'cjs',
        packages: 'external',
        loader: { '.js': 'jsx', '.scss': 'empty' },
        plugins: [{
            name: 'release-card-fixture',
            setup(build) {
                build.onLoad({ filter: /docsManifest\.json$/ }, () => ({
                    contents: JSON.stringify(manifest),
                    loader: 'json',
                }))
            },
        }],
    })
    const module = { exports: {} }
    new Function('require', 'module', 'exports', outputFiles[0].text)(require, module, module.exports)
    const html = renderToStaticMarkup(React.createElement(
        MemoryRouter, { initialEntries: ['/releases'] }, React.createElement(module.exports.default)
    ))
    const dom = new JSDOM(html)
    try {
        const { document } = dom.window
        for (const { version } of releases) {
            assert.ok(document.querySelector(`a[href="/releases/${version}"]`), version)
        }
        const earlier = [...document.querySelectorAll('li > a[href^="/releases/"]')]
        assert.equal(earlier.length, releases.length - 1)
        for (const [index, link] of earlier.entries()) {
            const { version } = releases[index + 1]
            assert.equal(link.getAttribute('href'), `/releases/${version}`)
            assert.equal(link.querySelector('img'), null, version)
            const card = link.querySelector('[aria-hidden="true"]')
            assert.equal(card?.textContent, `Catalyst${version}`)
            assert.equal(card.getAttribute('data-tone'), index === 0 ? 'mint' : null)
            assert.ok(link.textContent.includes(releases[index + 1].headline), version)
            assert.ok(link.querySelector('time'), version)
        }
        assert.equal(document.querySelector('video')?.getAttribute('poster'), releases[0].poster)
    } finally {
        dom.window.close()
    }
})

test('release card artwork and reveal styles compile without an external logo request', () => {
    const { css } = compile(fileURLToPath(new URL('../src/js/containers/Releases/Releases.scss', import.meta.url)))
    assert.match(css, /mask: url\("data:image\/svg\+xml,/)
    assert.match(css, /\.card:hover \.cardBody,\s*\.card:focus-within \.cardBody/)
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)[^]*?\.cardBody[^]*?transition: none/)
})
