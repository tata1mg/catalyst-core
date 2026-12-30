// Every video on the docs site must carry the metadata search engines need
// (title, description, upload date, length, thumbnail), and every player on a
// page must have matching structured data. Run after `npm run docs:generate`.
//
// Adding a release film: put video, poster, videoSeconds in release-pages.json.
// Adding a talk: add the card to <VideoLinkGrid> in the page AND an entry under
// `videos:` in that page's frontmatter (see docs/README.md, "Adding a video").
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import matter from 'gray-matter'
import { fileURLToPath } from 'node:url'
import { releaseVideoObject } from '../src/js/containers/Releases/releaseVideoMeta.js'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}(Z|[+-]\d{2}:\d{2}))?$/
const ISO_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(Z|[+-]\d{2}:\d{2})$/
const ISO_DURATION = /^PT(\d+H)?(\d+M)?(\d+S)?$/
const YT_ID = /^[A-Za-z0-9_-]{11}$/

const releases = JSON.parse(read('release-pages.json'))

test('every release film has poster, date, summary and a duration', () => {
    for (const r of releases.filter((x) => x.video)) {
        assert.match(r.date, ISO_DATE, `${r.version}: date`)
        assert.ok(r.summary && r.summary.length >= 70, `${r.version}: summary too short`)
        assert.ok(r.poster, `${r.version}: poster missing`)
        assert.ok(
            fs.existsSync(path.join(root, 'public', r.poster)),
            `${r.version}: poster file ${r.poster} not found in public/`
        )
        assert.ok(
            Number.isInteger(r.videoSeconds) && r.videoSeconds > 0,
            `${r.version}: videoSeconds must be a positive integer (ffprobe the file)`
        )
        assert.match(r.video, /^https:\/\//, `${r.version}: video must be an https URL`)
    }
})

test('the releases sitemap lists every release film with a duration', () => {
    const xml = read('public/sitemap-docs-releases.xml')
    const films = releases.filter((x) => x.video)
    assert.equal((xml.match(/<video:video>/g) || []).length, films.length)
    assert.equal((xml.match(/<video:duration>/g) || []).length, films.length)
    const dates = [...xml.matchAll(/<video:publication_date>([^<]+)<\/video:publication_date>/g)].map((m) => m[1])
    assert.equal(dates.length, films.length)
    for (const date of dates) {
        assert.match(date, ISO_DATETIME, `video:publication_date missing timezone: ${date}`)
    }
    for (const r of films) {
        const vo = releaseVideoObject(
            r,
            `Catalyst ${r.version}`,
            `https://catalyst.1mg.com/releases/${r.version}`,
            'https://catalyst.1mg.com'
        )
        assert.match(vo.uploadDate, ISO_DATETIME, `${r.version}: VideoObject uploadDate missing timezone`)
    }
})

test('self-hosted PNG social preview card exists', () => {
    assert.ok(fs.existsSync(path.join(root, 'static/img/og-card.png')), 'static/img/og-card.png missing')
})

// Pages with talks: authored content that has a <VideoLinkGrid> or `videos:`.
const contentDir = path.join(root, 'content')
const walk = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]
    )
const pages = walk(contentDir)
    .filter((f) => /\.mdx?$/.test(f))
    .map((f) => {
        const { data, content } = matter(fs.readFileSync(f, 'utf8'))
        return { file: path.relative(root, f), data, content }
    })
const withTalks = pages.filter((p) => p.data.videos || /<VideoLinkGrid/.test(p.content))

test('there is at least one page with talks to check', () => {
    assert.ok(withTalks.length >= 1)
})

test('every talk in frontmatter has complete metadata and a thumbnail', () => {
    for (const p of withTalks) {
        const videos = p.data.videos || []
        const ids = new Set()
        for (const v of videos) {
            const where = `${p.file}: ${v.id}`
            assert.match(String(v.id), YT_ID, `${where}: id must be an 11 character YouTube id`)
            assert.ok(!ids.has(v.id), `${where}: duplicate id`)
            ids.add(v.id)
            assert.ok(v.name, `${where}: name`)
            assert.ok(v.speaker, `${where}: speaker`)
            assert.match(String(v.uploadDate), ISO_DATE, `${where}: uploadDate`)
            assert.match(String(v.duration), ISO_DURATION, `${where}: duration like PT25M6S`)
            assert.ok(
                v.description && v.description.length >= 70,
                `${where}: description must be at least 70 chars`
            )
            assert.ok(
                fs.existsSync(path.join(root, 'public/img/talks', `${v.id}.jpg`)),
                `${where}: public/img/talks/${v.id}.jpg is missing`
            )
        }
    }
})

test('every card in a VideoLinkGrid has matching frontmatter, and the reverse', () => {
    for (const p of withTalks) {
        const cards = [...p.content.matchAll(/youtube\.com\/watch\?v=([A-Za-z0-9_-]{11})/g)].map(
            (m) => m[1]
        )
        // links in prose are fine; only ids used as cards must have metadata
        const gridIds = new Set()
        for (const grid of p.content.matchAll(/<VideoLinkGrid[\s\S]*?\/>/g)) {
            for (const m of grid[0].matchAll(/watch\?v=([A-Za-z0-9_-]{11})/g)) gridIds.add(m[1])
        }
        const metaIds = new Set((p.data.videos || []).map((v) => v.id))
        for (const id of gridIds) {
            assert.ok(metaIds.has(id), `${p.file}: card ${id} has no entry under videos: in frontmatter`)
        }
        for (const id of metaIds) {
            assert.ok(gridIds.has(id), `${p.file}: videos: entry ${id} has no card on the page`)
        }
        assert.ok(cards.length >= gridIds.size)
    }
})

test('the CSP allows the YouTube no-cookie player and nothing broader', () => {
    // The policy lives in its own module so a test can exercise it directly.
    const server = read('server/contentSecurityPolicy.js')
    assert.match(server, /"frame-src https:\/\/www\.youtube-nocookie\.com"/)
    assert.doesNotMatch(server, /frame-src[^"]*\*/, 'frame-src must not use a wildcard')
})
