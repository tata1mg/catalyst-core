#!/usr/bin/env node
/**
 * Docs manifest generator.
 *
 * Walks ./content and reproduces the Docusaurus permalink scheme exactly
 * (numeric `NN-` prefixes stripped per path segment, spaces/case preserved,
 * frontmatter slug/id overrides honored). Those URLs are indexed, so keeping
 * them byte-identical is the whole point of this file surviving the move off
 * Docusaurus. It emits:
 *
 *   src/js/generated/docsManifest.json  — url, title, description, category
 *                                         chain, order, toc,
 *                                         prev/next, source path (no search text)
 *   src/js/generated/docsSearch.json    — url -> searchText, loaded lazily by
 *                                         search.js for the search modal
 *   public/docsFullText.json            — url -> { text, sections }: whole page
 *                                         text, a static asset fetched by the
 *                                         WebMCP tools outside the client bundle
 *   src/js/generated/docsRoutes.jsx     — one explicit route per page
 *                                         (ssr + offline), each a split() import
 *   src/js/generated/pages/route-N.jsx  — per-page route module: compiled MDX,
 *                                         <head> tags and JSON-LD
 *   src/js/generated/pageFactories.jsx  — makeDocPage / makeReleasePage helpers
 *
 * release-pages.json adds one /releases/<version> announcement page per entry,
 * built from that version's section of the catalyst-core changelog.
 *
 * Modes:
 *   node scripts/generate-docs-manifest.mjs           # generate both files
 *   node scripts/generate-docs-manifest.mjs --check <urls.txt>
 *       # print URL parity diff against a canonical list and exit non-zero
 *       # on mismatch (used against the built Docusaurus sitemap)
 *   node scripts/generate-docs-manifest.mjs --export
 *       # git archive each non-latest version into versions/. Needs .git, so
 *       # it never runs as part of npm run build (Docker has no .git). Run
 *       # it before `docker build` when versions.json lists a live old major.
 */

import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import matter from 'gray-matter'
import { sanitizeCatalog } from '../src/js/data/errorsRoute.js'
import { categorySlug } from '../server/sectionSlug.mjs'
import GithubSlugger from 'github-slugger'
import { compile } from '@mdx-js/mdx'
import remarkGfm from 'remark-gfm'
import remarkDirective from 'remark-directive'
import remarkFrontmatter from 'remark-frontmatter'
import rehypeSlug from 'rehype-slug'
import remarkAdmonitions, {
    normalizeAdmonitionTitles,
} from './remark-admonitions.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const APP_ROOT = path.resolve(__dirname, '..')
const CONTENT_ROOT = path.resolve(APP_ROOT, 'content')
const OUT_DIR = path.join(APP_ROOT, 'src/js/generated')
const ROUTE_BASE = '/content'
const REPO_ROOT = path.resolve(APP_ROOT, '..')
const VERSIONS_DIR = path.join(APP_ROOT, 'versions')
const VERSIONS_FILE = path.resolve(
    APP_ROOT,
    process.env.DOCS_VERSIONS || 'versions.json'
)
const CHANGELOG = path.resolve(REPO_ROOT, 'packages/catalyst-core/changelog.md')
const ERRORS_INDEX = path.join(REPO_ROOT, 'errors/index.json')
const RELEASES_FILE = path.join(APP_ROOT, 'release-pages.json')
const RELEASE_STORIES_DIR = path.join(APP_ROOT, 'release-stories')
const RELEASES_BASE = '/releases'

const readErrorCatalog = () => {
    let data
    try {
        data = JSON.parse(fs.readFileSync(ERRORS_INDEX, 'utf8'))
    } catch (error) {
        throw new Error(`Cannot read errors/index.json: ${error.message}`, { cause: error })
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error('errors/index.json must be an object keyed by error code.')
    }
    const { catalog, dropped } = sanitizeCatalog(data)
    if (!Object.keys(catalog).length) {
        throw new Error('errors/index.json has no valid error entries.')
    }
    if (dropped) console.warn(`errors/index.json: skipped ${dropped} malformed entries.`)
    return catalog
}

const readVersions = () => JSON.parse(fs.readFileSync(VERSIONS_FILE, 'utf8'))

const latestOf = (versions) => versions.find((entry) => entry.latest)

const versionDir = (version) => path.join(VERSIONS_DIR, String(version.major))

/** Versions built from an export: every one that is not latest. */
const exportedVersions = (versions) =>
    versions.filter((version) => !version.latest)

const stripPrefix = (segment) => segment.replace(/^\d+-/, '')

const walk = (dir, files = []) => {
    for (const entry of fs
        .readdirSync(dir, { withFileTypes: true })
        .sort((a, b) =>
            a.name.localeCompare(b.name, 'en', { numeric: true })
        )) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) {
            walk(full, files)
        } else if (/\.mdx?$/.test(entry.name) && !entry.name.startsWith('_')) {
            files.push(full)
        }
    }
    return files
}

const readCategoryMeta = (dir) => {
    const metaPath = path.join(dir, '_category_.json')
    if (!fs.existsSync(metaPath)) return null
    try {
        return JSON.parse(fs.readFileSync(metaPath, 'utf8'))
    } catch {
        return null
    }
}

/** Order key: numeric prefix of each path segment (frontmatter sidebar_position wins for the file). */
const orderKeyFor = (relPath, frontmatter) => {
    const segments = relPath.split(path.sep)
    return segments.map((segment, index) => {
        const isFile = index === segments.length - 1
        if (isFile && typeof frontmatter.sidebar_position === 'number') {
            return frontmatter.sidebar_position
        }
        const match = segment.match(/^(\d+)-/)
        return match ? Number(match[1]) : 999
    })
}

const compareOrderKeys = (a, b) => {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const left = a[i] ?? -1
        const right = b[i] ?? -1
        if (left !== right) return left - right
    }
    return 0
}

/** Docusaurus doc URL: routeBase + cleaned dir segments + doc id (slug/id/frontmatter aware). */
const urlFor = (relPath, frontmatter, urlBase) => {
    const segments = relPath.split(path.sep)
    const fileName = segments.pop().replace(/\.mdx?$/, '')
    const dirSegments = segments.map(stripPrefix)

    if (typeof frontmatter.slug === 'string' && frontmatter.slug.trim()) {
        const slug = frontmatter.slug.trim()
        if (slug.startsWith('/')) {
            // Absolute slug replaces the whole path under the route base.
            return `${urlBase}${slug === '/' ? '' : slug}`.replace(/\/$/, '')
        }
        return [urlBase, ...dirSegments, slug].join('/')
    }

    const id =
        typeof frontmatter.id === 'string' && frontmatter.id.trim()
            ? frontmatter.id.trim()
            : stripPrefix(fileName)
    return [urlBase, ...dirSegments, id].join('/')
}

const stripMarkdown = (markdown) => {
    return markdown
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/^import\s.+$/gm, ' ')
        .replace(/^export\s.+$/gm, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/[#>*`~_|-]/g, ' ')
        .replace(/:{3,}\w*/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
}

// Client search (SearchModal + initial manifest) keeps the 5000-char excerpt so the client JS bundle stays lean.
// Full page text (with fenced code and section offsets, capped safely at 400_000 chars) is written separately to
// public/docsFullText.json and lazy-loaded by the WebMCP search_docs / get_doc_content tools on first call.
const EXCERPT_CHARS = 5000
const MAX_PAGE_TEXT = 400_000

// Prose is stripped as for the description; fenced code is kept (fence markers removed), because the examples are where an agent finds
// the exact names (registerDeviceImageEngine, useTool, config keys) that the prose only mentions.
const stripWithCode = (markdown) =>
    markdown
        .split(/(```[\s\S]*?```|~~~[\s\S]*?~~~)/g)
        .map((part, index) => (index % 2 === 1 ? part.replace(/^(```|~~~)[^\n]*\n?/, '').replace(/(```|~~~)\s*$/, '').replace(/[ \t]+/g, ' ').replace(/ ?\n[ \t]*/g, '\n').replace(/\n{3,}/g, '\n\n') : stripMarkdown(part)))
        .join(' ')
        // Collapse spaces and tabs only: a newline inside fenced code ends a `//` comment, so it has to survive.
        .replace(/[ \t]+/g, ' ')
        .replace(/ ?\n ?/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()

/**
 * The page's full plain text plus where each section (## and ###, the same headings as the table of contents) starts in it, so a
 * reader can ask for one section of a long page instead of its first few thousand characters.
 */
const buildPageText = (title, markdown, toc) => {
    const chunks = [{ id: null, title, lines: [] }]
    let inFence = false
    let next = 0
    for (const line of markdown.split('\n')) {
        if (/^\s*(```|~~~)/.test(line)) inFence = !inFence
        else if (!inFence && /^(#{2,3})\s+(.+?)\s*#*\s*$/.test(line) && next < toc.length) {
            chunks.push({ id: toc[next].id, title: toc[next].text, lines: [] })
            next++
        }
        chunks[chunks.length - 1].lines.push(line)
    }
    let text = `${title}`
    const sections = []
    for (const chunk of chunks) {
        const plain = stripWithCode(chunk.lines.join('\n'))
        if (chunk.id) sections.push({ id: chunk.id, title: chunk.title, start: text.length + 1 })
        text += ` ${plain}`
    }
    if (text.length > MAX_PAGE_TEXT) console.warn(`[docs manifest] "${title}" is ${text.length} characters; text past ${MAX_PAGE_TEXT} is not searchable`)
    return { fullText: text.slice(0, MAX_PAGE_TEXT), sections }
}

const extractToc = (markdown) => {
    const slugger = new GithubSlugger()
    const toc = []
    let inFence = false
    for (const line of markdown.split('\n')) {
        if (/^\s*(```|~~~)/.test(line)) {
            inFence = !inFence
            continue
        }
        if (inFence) continue
        const match = line.match(/^(#{2,3})\s+(.+?)\s*#*\s*$/)
        if (match) {
            const text = match[2]
                .replace(/[*_`]/g, '')
                .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
                .trim()
            toc.push({ depth: match[1].length, text, id: slugger.slug(text) })
        }
    }
    return toc
}

const firstHeading = (markdown) => {
    let inFence = false
    for (const line of markdown.split('\n')) {
        if (/^\s*(```|~~~)/.test(line)) {
            inFence = !inFence
            continue
        }
        if (inFence) continue
        const match = line.match(/^#\s+(.+?)\s*#*\s*$/)
        if (match) return match[1].trim()
    }
    return null
}

const CHANGELOG_SOURCE = path
    .relative(REPO_ROOT, CHANGELOG)
    .split(path.sep)
    .join('/')

/** The package changelog, rendered as the last page in the latest partition. */
const changelogPage = (version) => {
    const raw = fs.readFileSync(CHANGELOG, 'utf8')
    const plain = stripMarkdown(raw)
    const full = `Changelog ${plain}`
    return {
        url: `${ROUTE_BASE}/changelog`,
        sourcePath: CHANGELOG_SOURCE,
        absPath: CHANGELOG,
        title: 'Changelog',
        sidebarLabel: 'Changelog',
        description: plain.slice(0, 160),
        categories: [],
        orderKey: [Number.MAX_SAFE_INTEGER],
        toc: extractToc(raw),
        searchText: full.slice(0, EXCERPT_CHARS),
        fullText: full.slice(0, MAX_PAGE_TEXT),
        sections: [],
        isMdx: false,
        version,
    }
}

/**
 * One changelog section (`## [x.y.z] - date` up to the next `## [`), minus
 * its own heading, with every heading raised one level so the section's
 * `###` become the page's `##` (the TOC reads depth 2 and 3).
 */
const changelogSection = (raw, release) => {
    const lines = raw.split('\n')
    const heading = `## [${release}]`
    const start = lines.findIndex((line) => line.startsWith(heading))
    if (start === -1) {
        throw new Error(
            `release-pages.json lists ${release}, but ${CHANGELOG_SOURCE} has no "${heading}" section`
        )
    }
    const rest = lines.slice(start + 1)
    const end = rest.findIndex((line) => line.startsWith('## ['))
    let inFence = false
    return rest
        .slice(0, end === -1 ? rest.length : end)
        .map((line) => {
            if (/^\s*(```|~~~)/.test(line)) inFence = !inFence
            return !inFence && /^#{3,6}\s/.test(line) ? line.slice(1) : line
        })
        .join('\n')
        .trim()
}

/**
 * A release's page body. With release-stories/<version>.mdx, that story
 * (written with the components in containers/Releases/storyComponents.js)
 * comes first and the changelog section follows inside <FullNotes>.
 * Without one, the page is the changelog section alone.
 */
const releaseBody = (changelog, version) => {
    const section = changelogSection(changelog, version)
    const storyPath = path.join(RELEASE_STORIES_DIR, `${version}.mdx`)
    if (!fs.existsSync(storyPath)) return { raw: section, story: false }
    const story = fs.readFileSync(storyPath, 'utf8').trim()
    return {
        raw: `${story}\n\n<FullNotes>\n\n${section}\n\n</FullNotes>\n`,
        story: true,
    }
}

/**
 * Release announcement pages, one per release-pages.json entry (newest first),
 * each built from its changelog section. They live outside the docs
 * sequence: own URL base, own prev/next, never in the sidebar.
 */
const releasePages = (version) => {
    const releases = JSON.parse(fs.readFileSync(RELEASES_FILE, 'utf8'))
    const changelog = fs.readFileSync(CHANGELOG, 'utf8')
    const pages = releases.map((release) => {
        if (release.video && !release.poster?.trim()) {
            throw new Error(`Release film is missing a poster: ${RELEASES_BASE}/${release.version}`)
        }
        const { raw, story } = releaseBody(changelog, release.version)
        const title = `Catalyst ${release.version}`
        const releaseText = `${title} release ${release.headline} ${stripMarkdown(raw)}`
        return {
            url: `${RELEASES_BASE}/${release.version}`,
            // Unique per release: canonical lookup is keyed by sourcePath.
            sourcePath: `${CHANGELOG_SOURCE}#${release.version}`,
            raw,
            kind: 'release',
            release: { ...release, story },
            title,
            sidebarLabel: title,
            description: release.summary,
            categories: ['Releases'],
            toc: extractToc(raw),
            searchText: releaseText.slice(0, EXCERPT_CHARS),
            fullText: releaseText.slice(0, MAX_PAGE_TEXT),
            sections: [],
            isMdx: false,
            version,
        }
    })
    // Newest first, so "previous" reads as the older release.
    return pages.map((page, index) => ({
        ...page,
        prev: pages[index + 1]
            ? { url: pages[index + 1].url, title: pages[index + 1].sidebarLabel }
            : null,
        next:
            index > 0
                ? { url: pages[index - 1].url, title: pages[index - 1].sidebarLabel }
                : null,
    }))
}

const buildPages = (contentRoot, urlBase, version) => {
    if (!fs.existsSync(contentRoot)) {
        throw new Error(`Docs content root not found: ${contentRoot}`)
    }

    const pages = walk(contentRoot).map((absPath) => {
        const relPath = path.relative(contentRoot, absPath)
        const raw = fs.readFileSync(absPath, 'utf8')
        const { data: frontmatter, content } = matter(raw)

        const dirSegments = relPath.split(path.sep).slice(0, -1)
        const categories = dirSegments.map((segment, index) => {
            const meta = readCategoryMeta(
                path.join(contentRoot, ...dirSegments.slice(0, index + 1))
            )
            return meta?.label || stripPrefix(segment)
        })

        const fileTitle = stripPrefix(
            path.basename(relPath).replace(/\.mdx?$/, '')
        )
        const title = frontmatter.title || firstHeading(content) || fileTitle
        const plain = stripMarkdown(content)
        const toc = extractToc(content)
        const { fullText, sections } = buildPageText(title, content, toc)

        return {
            url: urlFor(relPath, frontmatter, urlBase),
            sourcePath: relPath.split(path.sep).join('/'),
            title,
            sidebarLabel: frontmatter.sidebar_label || title,
            description: frontmatter.description || plain.slice(0, 160),
            ...(Array.isArray(frontmatter.videos) ? { videos: frontmatter.videos } : {}),
            categories,
            orderKey: orderKeyFor(relPath, frontmatter),
            toc,
            searchText: version.latest ? `${title} ${plain}`.slice(0, EXCERPT_CHARS) : '',
            fullText,
            sections,
            isMdx: absPath.endsWith('.mdx'),
            absPath,
            version,
        }
    })

    if (version.latest) pages.push(changelogPage(version))

    pages.sort((a, b) => compareOrderKeys(a.orderKey, b.orderKey))

    const duplicates = new Map()
    for (const page of pages) {
        if (duplicates.has(page.url)) {
            throw new Error(
                `Duplicate URL generated: ${page.url}\n  ${duplicates.get(page.url)}\n  ${page.sourcePath}`
            )
        }
        duplicates.set(page.url, page.sourcePath)
    }

    // A category has no page of its own, so its breadcrumb (and the
    // BreadcrumbList JSON-LD, where every crumb but the last needs a URL)
    // points at the category's first page.
    const firstUrlByCategory = new Map()
    for (const page of pages) {
        page.categories.forEach((_, i) => {
            const key = page.categories.slice(0, i + 1).join('\u0000')
            if (!firstUrlByCategory.has(key)) firstUrlByCategory.set(key, page.url)
        })
    }

    return pages.map((page, index) => ({
        ...page,
        breadcrumbs: page.categories.map((name, i) => ({
            name,
            url: firstUrlByCategory.get(page.categories.slice(0, i + 1).join('\u0000')),
        })),
        // Prev/next and breadcrumbs show the short sidebar label, not the
        // longer SEO title.
        prev:
            index > 0
                ? { url: pages[index - 1].url, title: pages[index - 1].sidebarLabel }
                : null,
        next:
            index < pages.length - 1
                ? { url: pages[index + 1].url, title: pages[index + 1].sidebarLabel }
                : null,
    }))
}

const IMAGE_EXTENSIONS = new Set([
    '.png',
    '.jpg',
    '.jpeg',
    '.gif',
    '.svg',
    '.webp',
    '.ico',
    '.webmanifest', // PWA manifest ships beside its icons
])

/**
 * Copy image assets so rendered pages resolve them:
 * - docs/static/img/**            -> public/img/**            (absolute /img/... refs)
 * - docs/content/** (images)      -> public/docs-assets/**    (relative ./x.png refs,
 *                                     rewritten at render time from the page's sourcePath)
 */
const copyAssets = (contentRoot, staticRoot, imgOut, assetsOut) => {
    const copyTree = (from, to) => {
        if (!fs.existsSync(from)) return 0
        let count = 0
        for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
            const src = path.join(from, entry.name)
            const dest = path.join(to, entry.name)
            if (entry.isDirectory()) {
                count += copyTree(src, dest)
            } else if (
                IMAGE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())
            ) {
                fs.mkdirSync(path.dirname(dest), { recursive: true })
                fs.copyFileSync(src, dest)
                count++
            }
        }
        return count
    }

    // Clear first: copyTree merges, so a file deleted from the source would
    // otherwise linger here forever and get shipped in the Docker image.
    fs.rmSync(imgOut, { recursive: true, force: true })
    fs.rmSync(assetsOut, { recursive: true, force: true })

    const staticCount = copyTree(staticRoot, imgOut)
    const contentCount = copyTree(contentRoot, assetsOut)
    console.log(
        `Copied ${staticCount} static + ${contentCount} content image asset(s)`
    )
}

/**
 * Rehype plugin that lifts `title="..."` / `title='...'` from fenced code block
 * meta onto `data-title` so DocPage/CodeBlock can render titled file headers.
 */
const rehypeCodeMeta = () => {
    const walk = (node) => {
        if (!node || typeof node !== 'object') return
        if (node.type === 'element' && node.tagName === 'code') {
            const meta = node.data?.meta
            if (typeof meta === 'string') {
                const match = meta.match(/\btitle=(?:"([^"]*)"|'([^']*)')/)
                if (match) {
                    node.properties = node.properties || {}
                    node.properties['data-title'] = match[1] ?? match[2]
                }
            }
        }
        if (Array.isArray(node.children)) {
            for (const child of node.children) walk(child)
        }
    }
    return (tree) => walk(tree)
}

/**
 * Extract Q&A pairs from `## Question` headings in the FAQ page for FAQPage JSON-LD.
 */
const extractFaqItems = (markdown) => {
    const body = markdown.replace(/^---[\s\S]*?---\s*/, '')
    const sections = body.split(/^##\s+/m).slice(1)
    const items = []
    for (const section of sections) {
        const nl = section.indexOf('\n')
        if (nl === -1) continue
        const question = section.slice(0, nl).trim()
        if (!question || /^common errors$/i.test(question)) continue
        const answer = section
            .slice(nl + 1)
            .replace(/```[\s\S]*?```/g, ' ')
            .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
            .replace(/[`*_>#]/g, '')
            .replace(/\s+/g, ' ')
            .trim()
        if (answer) items.push({ question, answer })
    }
    return items
}

/**
 * Compile a content file to ESM at generation time. The app then hands stock
 * .mjs modules to the framework, keeping generated docs source out of .js
 * module-format handling. Same pipeline Docusaurus applies: md and mdx both
 * compile as MDX.
 */
const compileDoc = async (page) => {
    const compiled = await compile(
        {
            path: page.absPath ?? CHANGELOG,
            value: normalizeAdmonitionTitles(
                page.raw ?? fs.readFileSync(page.absPath, 'utf8')
            ),
        },
        {
            format: 'mdx',
            providerImportSource: '@mdx-js/react',
            remarkPlugins: [
                remarkFrontmatter,
                remarkGfm,
                remarkDirective,
                remarkAdmonitions,
            ],
            rehypePlugins: [rehypeSlug, rehypeCodeMeta],
            development: false,
        }
    )
    // Docusaurus-era aliases → the ported components (relative to generated/docs/).
    return String(compiled)
        .replace(
            /(["'])@site\/src\/components\//g,
            '$1../../components/docs/site/'
        )
        .replace(
            /(["'])@site\/src\/data\//g,
            '$1../../components/docs/site/data/'
        )
}

// JSON.stringify output is valid JS except for U+2028/U+2029 in older engines and a literal
// </script> in HTML; escape those so a generated string literal can never break out.
const jsStringLiteral = (value) =>
    JSON.stringify(value).replace(/[\u2028\u2029<>]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)

const compiledFileName = (page, index) =>
    `page-${index}-${page.sourcePath.replace(/\.mdx?$/, '').replace(/[^a-zA-Z0-9]+/g, '_')}.mjs`

const emit = async (pages, versions, errorCatalog) => {
    fs.mkdirSync(OUT_DIR, { recursive: true })
    fs.writeFileSync(
        path.join(OUT_DIR, 'errorsCatalog.js'),
        `export default ${JSON.stringify(errorCatalog)}\n`
    )

    copyAssets(
        CONTENT_ROOT,
        path.resolve(APP_ROOT, 'static/img'),
        path.join(APP_ROOT, 'public/img'),
        path.join(APP_ROOT, 'public/docs-assets')
    )
    // Mirrors the latest layout under public/v/<major>/, mounted by server.js.
    for (const version of exportedVersions(versions)) {
        const root = versionDir(version)
        const out = path.join(APP_ROOT, 'public/v', String(version.major))
        copyAssets(
            path.join(root, 'content'),
            path.join(root, 'static/img'),
            path.join(out, 'img'),
            path.join(out, 'docs-assets')
        )
    }

    // Internal-only bookkeeping; the manifest keeps the shape the app reads.
    // searchText (up to 5,000 chars a page) lives in its own file, keyed by
    // URL, and is dynamically imported by search.js. Keeping it out of
    // docsManifest.json keeps ~340 KB out of the app chunk (#713).
    const searchIndex = {}
    const manifest = pages.map(
        ({ orderKey, absPath, raw, version, searchText, fullText, sections, ...page }) => {
            searchIndex[page.url] = searchText
            return { ...page, version: version.label }
        }
    )
    fs.writeFileSync(
        path.join(OUT_DIR, 'docsManifest.json'),
        JSON.stringify(manifest, null, 2)
    )
    fs.writeFileSync(
        path.join(OUT_DIR, 'docsSearch.json'),
        JSON.stringify(searchIndex)
    )

    // Full page text and section offsets live in public/ as a static JSON asset
    // fetched lazily by WebMCP tools so they never inflate the client JS bundle.
    const fullTextByUrl = Object.fromEntries(
        pages.map((page) => [
            page.url,
            { text: page.fullText, sections: page.sections || [] },
        ])
    )
    const publicDir = path.join(APP_ROOT, 'public')
    fs.mkdirSync(publicDir, { recursive: true })
    fs.writeFileSync(
        path.join(publicDir, 'docsFullText.json'),
        JSON.stringify(fullTextByUrl)
    )

    const docsDir = path.join(OUT_DIR, 'docs')
    fs.rmSync(docsDir, { recursive: true, force: true })
    fs.mkdirSync(docsDir, { recursive: true })
    for (const [index, page] of pages.entries()) {
        fs.writeFileSync(
            path.join(docsDir, compiledFileName(page, index)),
            await compileDoc(page)
        )
    }

    // One route module per page, loaded through split(). The main bundle keeps
    // only the thin route table; each page's compiled MDX, <head> tags and
    // JSON-LD live in their own chunk. split() loads a route's chunk before the
    // server renders it (the router awaits wrapper.load()), so a cold request
    // still gets the full page and its <head>, which is what crawlers index.
    const pagesDir = path.join(OUT_DIR, 'pages')
    fs.rmSync(pagesDir, { recursive: true, force: true })
    fs.mkdirSync(pagesDir, { recursive: true })
    const faqPageEntry = pages.find(
        (page) => page.version.latest && page.url === '/content/faqs'
    )
    const faqItems = faqPageEntry?.absPath
        ? extractFaqItems(fs.readFileSync(faqPageEntry.absPath, 'utf8'))
        : []

    for (const [index, page] of pages.entries()) {
        const make =
            page.kind === 'release' ? 'makeReleasePage' : 'makeDocPage'
        fs.writeFileSync(
            path.join(pagesDir, `route-${index}.jsx`),
            `// AUTO-GENERATED by scripts/generate-docs-manifest.mjs — do not edit.
import Doc from "../docs/${compiledFileName(page, index)}"
import { ${make} } from "../pageFactories"

export default ${make}(${index}, Doc)
`
        )
        if (page.kind === 'release' && page.release?.video) {
            fs.writeFileSync(
                path.join(pagesDir, `watch-${index}.jsx`),
                `// AUTO-GENERATED by scripts/generate-docs-manifest.mjs — do not edit.
import { makeReleaseWatchPage } from "../pageFactories"

export default makeReleaseWatchPage(${index})
`
            )
        }
    }

    const routeEntries = pages
        .flatMap((page, index) => {
            const entries = [
                `    {
        path: ${JSON.stringify(page.url)},
        end: true,
        offline: true,
        component: split(() => import("./pages/route-${index}.jsx")),
    },`,
            ]
            if (page.kind === 'release' && page.release?.video) {
                entries.push(`    {
        path: ${JSON.stringify(`${page.url}/watch`)},
        end: true,
        offline: true,
        component: split(() => import("./pages/watch-${index}.jsx")),
    },`)
            }
            return entries
        })
        .join('\n')

    const factoriesFile = `// AUTO-GENERATED by scripts/generate-docs-manifest.mjs — do not edit.
import React from "react"
import DocPage from "../components/docs/DocPage"
import ReleasePage from "../containers/Releases/ReleasePage"
import ReleaseWatchPage from "../containers/Releases/ReleaseWatchPage"
import { releaseVideoObject, isoUploadDate } from "../containers/Releases/releaseData"
import manifest from "./docsManifest.json"

const SITE_URL = (process.env.SITE_URL || "https://catalyst.1mg.com").split("/").slice(0, 3).join("/")
const FAQ_ITEMS = ${JSON.stringify(faqItems).replace(/[\u2028\u2029<>]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)}

// JSON-LD for search engines: the article itself plus its breadcrumb trail.
const structuredData = (meta) => {
    const url = SITE_URL + encodeURI(meta.canonical || meta.url)
    const crumbs = [
        { name: "Catalyst", item: SITE_URL },
        ...(meta.breadcrumbs || [])
            .map((crumb) => ({
                name: crumb.name,
                item: SITE_URL + encodeURI(crumb.url),
            }))
            .filter((crumb) => crumb.item !== url),
        { name: meta.sidebarLabel || meta.title, item: url },
    ]
    // Talks listed in a page's frontmatter (videos): one VideoObject each, so
    // search engines get the title, date, length and description of every talk.
    const talks = (meta.videos || []).map((video) => ({
        "@context": "https://schema.org",
        "@type": "VideoObject",
        name: video.name,
        description: video.description,
        thumbnailUrl: [SITE_URL + "/img/talks/" + video.id + ".jpg"],
        uploadDate: video.uploadDate,
        duration: video.duration,
        embedUrl: "https://www.youtube-nocookie.com/embed/" + video.id,
        url: "https://www.youtube.com/watch?v=" + video.id,
        author: { "@type": "Person", name: video.speaker },
        inLanguage: "en",
    }))
    const faqSchema =
        meta.url === "/content/faqs" && FAQ_ITEMS.length > 0
            ? [
                  {
                      "@context": "https://schema.org",
                      "@type": "FAQPage",
                      mainEntity: FAQ_ITEMS.map((item) => ({
                          "@type": "Question",
                          name: item.question,
                          acceptedAnswer: {
                              "@type": "Answer",
                              text: item.answer,
                          },
                      })),
                  },
              ]
            : []
    return JSON.stringify([
        {
            "@context": "https://schema.org",
            "@type": "TechArticle",
            headline: meta.title,
            description: meta.description,
            url,
            inLanguage: "en",
            isPartOf: { "@type": "WebSite", name: "Catalyst", url: SITE_URL },
        },
        {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: crumbs.map((crumb, index) => ({
                "@type": "ListItem",
                position: index + 1,
                name: crumb.name,
                ...(crumb.item ? { item: crumb.item } : {}),
            })),
        },
        ...faqSchema,
        ...talks,
    ])
}

export const makeDocPage = (manifestIndex, Content) => {
    const meta = manifest[manifestIndex]
    const Page = () => <DocPage meta={meta} Content={Content} />
    Page.displayName = "DocPage_" + manifestIndex
    Page.setMetaData = () => [
        <title key="title">{meta.title + " | Catalyst"}</title>,
        <meta key="description" name="description" content={meta.description} />,
        <meta key="og:title" property="og:title" content={meta.title + " | Catalyst"} />,
        <meta key="og:description" property="og:description" content={meta.description} />,
        <meta key="twitter:title" name="twitter:title" content={meta.title + " | Catalyst"} />,
        <meta key="twitter:description" name="twitter:description" content={meta.description} />,
        <script key="ld-json" type="application/ld+json">{structuredData(meta)}</script>,
    ]
    return Page
}

export const makeReleasePage = (manifestIndex, Content) => {
    const meta = manifest[manifestIndex]
    const Page = () => <ReleasePage meta={meta} Content={Content} />
    Page.displayName = "ReleasePage_" + manifestIndex
    const pageUrl = SITE_URL + encodeURI(meta.canonical || meta.url)
    const pageTitle = "What's new in " + meta.title
    const schema = [
        {
            "@context": "https://schema.org",
            "@type": "TechArticle",
            headline: pageTitle,
            description: meta.description,
            datePublished: isoUploadDate(meta.release.date),
            url: pageUrl,
            inLanguage: "en",
            isPartOf: { "@type": "WebSite", name: "Catalyst", url: SITE_URL },
        },
        {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
                { "@type": "ListItem", position: 1, name: "Catalyst", item: SITE_URL },
                { "@type": "ListItem", position: 2, name: "Releases", item: SITE_URL + "/releases" },
                { "@type": "ListItem", position: 3, name: meta.title, item: pageUrl },
            ],
        },
    ]
    Page.setMetaData = () => [
        <title key="title">{pageTitle}</title>,
        <meta key="description" name="description" content={meta.description} />,
        <meta key="og:title" property="og:title" content={pageTitle} />,
        <meta key="og:description" property="og:description" content={meta.description} />,
        <meta key="twitter:title" name="twitter:title" content={pageTitle} />,
        <meta key="twitter:description" name="twitter:description" content={meta.description} />,
        <script key="ld-json" type="application/ld+json">{JSON.stringify(schema)}</script>,
    ]
    return Page
}

export const makeReleaseWatchPage = (manifestIndex) => {
    const meta = manifest[manifestIndex]
    const Page = () => <ReleaseWatchPage meta={meta} />
    Page.displayName = "ReleaseWatchPage_" + manifestIndex
    const releaseUrl = SITE_URL + encodeURI(meta.canonical || meta.url)
    const watchUrl = releaseUrl + "/watch"
    const pageTitle = meta.title + " Release Film | Catalyst"
    const description = meta.release.summary || meta.description
    const schema = [
        {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
                { "@type": "ListItem", position: 1, name: "Catalyst", item: SITE_URL },
                { "@type": "ListItem", position: 2, name: "Releases", item: SITE_URL + "/releases" },
                { "@type": "ListItem", position: 3, name: meta.title, item: releaseUrl },
                { "@type": "ListItem", position: 4, name: "Watch", item: watchUrl },
            ],
        },
        releaseVideoObject(meta.release, meta.title, watchUrl, SITE_URL),
    ]
    Page.setMetaData = () => [
        <title key="title">{pageTitle}</title>,
        <meta key="description" name="description" content={description} />,
        <meta key="og:title" property="og:title" content={pageTitle} />,
        <meta key="og:description" property="og:description" content={description} />,
        <meta key="twitter:title" name="twitter:title" content={pageTitle} />,
        <meta key="twitter:description" name="twitter:description" content={description} />,
        <script key="ld-json" type="application/ld+json">{JSON.stringify(schema)}</script>,
    ]
    return Page
}

`
    // nosemgrep: javascript.lang.security.audit.unknown-value-with-script-tag.unknown-value-with-script-tag - false positive: OUT_DIR is a fixed path inside the docs app and only decides where this file is written; it never reaches the <script> tag in the template.
    fs.writeFileSync(path.join(OUT_DIR, 'pageFactories.jsx'), factoriesFile)

    const routesFile = `// AUTO-GENERATED by scripts/generate-docs-manifest.mjs — do not edit.
import { split } from "catalyst-core"

const docsRoutes = [
${routeEntries}
]

export default docsRoutes
`
    fs.writeFileSync(path.join(OUT_DIR, 'docsRoutes.jsx'), routesFile)
    fs.writeFileSync(
        path.join(OUT_DIR, 'versions.json'),
        JSON.stringify(versions, null, 2)
    )
    emitSeoFiles(pages.filter((page) => page.version.latest))
    console.log(`Generated manifest + routes for ${pages.length} pages`)
}

/**
 * One sitemap-docs-<section>.xml per sidebar section, plus robots.txt, served by
 * server/server.js. (/sitemap.xml is an index the server builds from these and
 * the live error sitemaps.)
 * SITE_URL overrides the canonical origin (defaults to the production host).
 */
const emitSeoFiles = (pages) => {
    const siteUrl = (
        process.env.SITE_URL || 'https://catalyst.1mg.com'
    ).replace(/\/$/, '')
    // Companion surfaces (/app, /try, /showcase) are noindexed and deliberately
    // left out of the sitemap.
    // /errors is the error reference index. Its code pages are listed in the
    // live per-category sitemaps the server builds (server/sitemaps.js).
    // One sitemap per sidebar section, so Search Console reports indexing per
    // section. Pages with no section (Fonts, CLI, MCP...) go under "General".
    const sections = new Map()
    const addTo = (name, url) => {
        const slug = categorySlug(name)
        if (!sections.has(slug)) sections.set(slug, { name, slug, urls: [] })
        sections.get(slug).urls.push(url)
    }
    addTo('Site', '/')
    addTo('Site', '/errors')
    addTo('Releases', RELEASES_BASE)
    for (const page of pages) {
        addTo(page.categories?.[0] ?? 'General', page.url)
        if (page.kind === 'release' && page.release?.video) {
            addTo('Releases', `${page.url}/watch`)
        }
    }

    const esc = (text) =>
        String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    // Release films live on dedicated /releases/<version>/watch pages so Google
    // Video indexing treats the video as the page's primary content.
    const films = new Map(
        pages
            .filter((page) => page.kind === 'release' && page.release?.video)
            .map((page) => [`${page.url}/watch`, page])
    )
    const videoDate = (date) =>
        /^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date}T00:00:00+05:30` : date
    const videoXml = (page) =>
        [
            `        <video:video>`,
            `            <video:thumbnail_loc>${esc(siteUrl + page.release.poster)}</video:thumbnail_loc>`,
            `            <video:title>${esc(page.title + ' release film')}</video:title>`,
            `            <video:description>${esc(page.release.summary || page.description)}</video:description>`,
            `            <video:content_loc>${esc(page.release.video)}</video:content_loc>`,
            ...(page.release.videoSeconds
                ? [`            <video:duration>${page.release.videoSeconds}</video:duration>`]
                : []),
            `            <video:publication_date>${esc(videoDate(page.release.date))}</video:publication_date>`,
            `        </video:video>`,
        ].join('\n')

    const xmlFor = (urls) =>
        [
            `<?xml version="1.0" encoding="UTF-8"?>`,
            `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">`,
            ...urls.map((url) => {
                const escaped = esc(`${siteUrl}${url === '/' ? '' : encodeURI(url)}`)
                const film = films.get(url)
                return film
                    ? `    <url>\n        <loc>${escaped}</loc>\n${videoXml(film)}\n    </url>`
                    : `    <url><loc>${escaped || siteUrl}</loc></url>`
            }),
            `</urlset>`,
            '',
        ].join('\n')

    const robots = [
        'User-agent: *',
        'Allow: /',
        '',
        `Sitemap: ${siteUrl}/sitemap.xml`,
        '',
    ].join('\n')

    const publicDir = path.join(APP_ROOT, 'public')
    fs.mkdirSync(publicDir, { recursive: true })
    // /sitemap.xml itself is an index built by the server (these section
    // sitemaps plus the live error sitemaps), so no static copy may shadow it.
    for (const file of fs.readdirSync(publicDir)) {
        if (/^sitemap(-docs(-.*)?)?\.xml$/.test(file) || file === 'sitemap-sections.json') {
            fs.rmSync(path.join(publicDir, file), { force: true })
        }
    }
    const manifestOfSections = []
    for (const { name, slug, urls } of sections.values()) {
        fs.writeFileSync(path.join(publicDir, `sitemap-docs-${slug}.xml`), xmlFor(urls))
        manifestOfSections.push({ name, slug, urls: urls.length })
    }
    // The server reads this to build the sitemap index.
    fs.writeFileSync(
        path.join(publicDir, 'sitemap-sections.json'),
        JSON.stringify(manifestOfSections, null, 2)
    )
    fs.writeFileSync(path.join(publicDir, 'robots.txt'), robots)

    // LLM discovery index (llms.txt) + consolidated corpus (llms-full.txt).
    const groupedForLlms = new Map()
    for (const page of pages) {
        const section = page.categories?.[0] ?? 'General'
        if (!groupedForLlms.has(section)) groupedForLlms.set(section, [])
        groupedForLlms.get(section).push(page)
    }
    const llmsLines = [
        '# Catalyst',
        '',
        '> Open-source React 19 SSR framework on Express and Vite (6 or 8) with Streaming SSR, Partial Prerendering (PPR), Static LRU Caching, optional signed Android and iOS builds, built-in MCP tooling, and multi-platform AI (`catalyst-ai`). Built by Tata 1mg.',
        '',
        `- Documentation: ${siteUrl}`,
        `- Full text corpus: ${siteUrl}/llms-full.txt`,
        `- Repository: https://github.com/tata1mg/catalyst-core`,
        `- npm: https://www.npmjs.com/package/catalyst-core`,
        `- Error reference: ${siteUrl}/errors`,
        '',
    ]
    for (const [section, sectionPages] of groupedForLlms.entries()) {
        llmsLines.push(`## ${section}`)
        for (const page of sectionPages) {
            const url = `${siteUrl}${encodeURI(page.url)}`
            llmsLines.push(
                `- [${page.title}](${url})${page.description ? `: ${page.description}` : ''}`
            )
        }
        llmsLines.push('')
    }
    fs.writeFileSync(path.join(publicDir, 'llms.txt'), llmsLines.join('\n'))

    const llmsFull = pages
        .filter((page) => page.kind !== 'release')
        .map(
            (page) =>
                `# ${page.title}\nURL: ${siteUrl}${encodeURI(page.url)}\n\n${page.fullText || page.description || ''}\n`
        )
        .join('\n---\n\n')
    fs.writeFileSync(path.join(publicDir, 'llms-full.txt'), llmsFull)

    const total = manifestOfSections.reduce((n, section) => n + section.urls, 0)
    console.log(`Generated ${manifestOfSections.length} section sitemaps (${total} URLs) + robots.txt + llms.txt + llms-full.txt`)
}

const isTracked = (dir) => {
    const out = execFileSync('git', ['ls-files', '--', dir], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
    })
    return out.trim().length > 0
}

/** git archive each non-latest version into versions/<major>/. */
const exportVersions = () => {
    for (const version of exportedVersions(readVersions())) {
        const dest = versionDir(version)
        // A version committed to the repo (0.x) is vendored: re-archiving it
        // would need the ref in git history, which a shallow clone lacks.
        if (isTracked(dest)) {
            console.log(`Skipped ${version.label}: vendored in the repo`)
            continue
        }
        fs.rmSync(dest, { recursive: true, force: true })
        fs.mkdirSync(dest, { recursive: true })
        // Two calls, no shell: a pipeline hides a bad ref behind tar's status.
        const archive = execFileSync(
            'git',
            ['archive', version.ref, 'docs/content', 'docs/static/img'],
            { cwd: REPO_ROOT, maxBuffer: 1 << 28 }
        )
        execFileSync('tar', ['-x', '-C', dest, '--strip-components=1'], {
            input: archive,
        })
        console.log(
            `Exported ${version.label} -> ${path.relative(APP_ROOT, dest)}`
        )
    }
}

const main = async () => {
    if (process.argv.includes('--export')) {
        exportVersions()
        return
    }

    const checkIndex = process.argv.indexOf('--check')
    const errorCatalog = checkIndex === -1 ? readErrorCatalog() : null
    const versions = readVersions()
    const pages = [
        ...buildPages(CONTENT_ROOT, ROUTE_BASE, latestOf(versions)),
        ...exportedVersions(versions).flatMap((version) =>
            buildPages(
                path.join(versionDir(version), 'content'),
                `/v/${version.major}${ROUTE_BASE}`,
                version
            )
        ),
        // After every docs page, so each version's first manifest entry is
        // still its first docs page (the navbar version links use that).
        ...releasePages(latestOf(versions)),
    ]

    const latestBySource = new Map(
        pages
            .filter((page) => page.version.latest)
            .map((page) => [page.sourcePath, page])
    )
    for (const page of pages) {
        page.canonical = latestBySource.get(page.sourcePath)?.url ?? page.url
    }

    if (checkIndex !== -1) {
        const canonicalPath = process.argv[checkIndex + 1]
        const canonical = new Set(
            fs
                .readFileSync(canonicalPath, 'utf8')
                .split('\n')
                .map((line) => line.trim())
                .filter(Boolean)
        )
        const generated = new Set(
            pages.filter((page) => page.version.latest).map((page) => page.url)
        )
        const missing = [...canonical]
            .filter((url) => !generated.has(url))
            .sort()
        const extra = [...generated].filter((url) => !canonical.has(url)).sort()

        console.log(
            `canonical: ${canonical.size}, generated: ${generated.size}`
        )
        if (missing.length)
            console.log(
                'MISSING (in canonical, not generated):\n  ' +
                    missing.join('\n  ')
            )
        if (extra.length)
            console.log(
                'EXTRA (generated, not canonical):\n  ' + extra.join('\n  ')
            )
        if (missing.length || extra.length) process.exit(1)
        console.log('URL parity: exact match ✓')
        return
    }

    await emit(pages, versions, errorCatalog)
}

await main()
