// Every docs page must carry hand-written search metadata. Without a
// `description` in frontmatter the generator falls back to the first 160
// characters of the body, which Google showed as a truncated, markdown-laced
// snippet. Run after `npm run docs:generate`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import matter from 'gray-matter'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(
    fs.readFileSync(path.join(root, 'src/js/generated/docsManifest.json'), 'utf8')
)
// Authored pages only: the changelog and release pages are generated.
const contentDir = path.join(root, 'content')
const pages = manifest
    .filter(
        (p) =>
            // archived versions are exported under /v/<major>/ and share titles
            !p.url.startsWith('/v/') &&
            p.sourcePath &&
            fs.existsSync(path.join(contentDir, p.sourcePath))
    )
    .map((p) => ({ ...p, absPath: path.join(contentDir, p.sourcePath) }))

test('there are authored pages to check', () => {
    assert.ok(pages.length > 50, `only ${pages.length} pages found`)
})

test('every page sets description and title in frontmatter', () => {
    for (const page of pages) {
        const { data } = matter(fs.readFileSync(page.absPath, 'utf8'))
        assert.ok(data.description, `${page.sourcePath}: missing description`)
        assert.ok(data.title, `${page.sourcePath}: missing title`)
    }
})

test('titles and descriptions fit a search result', () => {
    for (const page of pages) {
        // The page <title> and the og/twitter titles append " | Catalyst".
        const rendered = `${page.title} | Catalyst`
        assert.ok(rendered.length <= 60, `${page.sourcePath}: rendered title ${rendered.length} chars`)
        const d = page.description.length
        assert.ok(d >= 70 && d <= 160, `${page.sourcePath}: description ${d} chars`)
    }
})

test('titles and descriptions are unique across pages', () => {
    for (const key of ['title', 'description']) {
        const seen = new Map()
        for (const page of pages) {
            const value = page[key].trim().toLowerCase()
            assert.ok(
                !seen.has(value),
                `${key} of ${page.sourcePath} duplicates ${seen.get(value)}`
            )
            seen.set(value, page.sourcePath)
        }
    }
})
