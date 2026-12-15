import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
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
    const { outputFiles } = await build({
        entryPoints: [fileURLToPath(new URL('../src/js/containers/Releases/ReleasesIndex.js', import.meta.url))],
        bundle: true,
        write: false,
        platform: 'node',
        format: 'cjs',
        packages: 'external',
        loader: { '.js': 'jsx', '.scss': 'empty' },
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
            const previous = releases[index + 2]?.version
            assert.equal(link.getAttribute('href'), `/releases/${version}`)
            assert.equal(link.querySelector('img'), null, version)
            const card = link.querySelector('[aria-hidden="true"]')
            assert.ok(card?.textContent.includes(version), version)
            assert.equal(card.textContent.includes('←'), !!previous, version)
            if (previous) assert.ok(card.textContent.includes(`← ${previous}`), version)
        }
        assert.equal(document.querySelector('video')?.getAttribute('poster'), releases[0].poster)
    } finally {
        dom.window.close()
    }
})
