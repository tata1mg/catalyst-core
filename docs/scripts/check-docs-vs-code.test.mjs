// Docs must match the code they describe. These checks read the catalyst-core
// source and the create-catalyst-app templates and fail when a page names
// something that does not exist or states a stale baseline. Each assertion
// reports every offender at once, as "<doc file>: <problem>".
//
// Needs the whole monorepo checkout (docs/ alone, as in the Docker build
// context, skips them). Run with `npm --prefix docs test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const docsRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = path.join(docsRoot, '..')
const corePkgDir = path.join(repoRoot, 'packages/catalyst-core')
const templatesDir = path.join(repoRoot, 'packages/create-catalyst-app/templates')
const contentDir = path.join(docsRoot, 'content')
const haveRepo = fs.existsSync(corePkgDir) && fs.existsSync(templatesDir)
const opts = { skip: haveRepo ? false : 'needs the full monorepo checkout' }

const read = (p) => fs.readFileSync(p, 'utf8')
const walk = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const full = path.join(dir, e.name)
        return e.isDirectory() ? walk(full) : /\.mdx?$/.test(e.name) ? [full] : []
    })
const docs = haveRepo
    ? walk(contentDir).map((file) => ({
          file,
          rel: path.relative(contentDir, file),
          text: read(file),
      }))
    : []
// Migration guides legitimately talk about older versions.
const isHistorical = (d) => d.rel.startsWith('12-Migration') || d.rel.includes('Version-Upgrades')

const report = (problems) =>
    assert.equal(problems.length, 0, `\n${problems.join('\n')}\n`)

// ---- facts from the code ---------------------------------------------------
const exportedNames = (source) => {
    const names = new Set()
    for (const m of source.matchAll(/export\s*\{([^}]*)\}/g)) {
        for (const part of m[1].split(',')) {
            const name = part.trim().split(/\s+as\s+/).pop().trim()
            if (name) names.add(name)
        }
    }
    for (const m of source.matchAll(/export\s+(?:const|function|class|let)\s+(\w+)/g)) {
        names.add(m[1])
    }
    return names
}
const serverHooks = () => {
    const src = read(path.join(corePkgDir, 'src/server/utils/validator.ts'))
    const block = src.match(/SERVER_HOOK_NAMES\s*=\s*\[([^\]]*)\]/)?.[1] ?? ''
    return [...block.matchAll(/"(\w+)"/g)].map((m) => m[1])
}

test('SSR lifecycle page lists exactly the server hooks the code reads', opts, () => {
    const hooks = serverHooks()
    assert.ok(hooks.length > 0, 'could not read SERVER_HOOK_NAMES')
    const page = docs.find((d) => d.rel.endsWith('04-SSR-Lifecycle.md'))
    const problems = []
    for (const m of page.text.matchAll(/^\|\s*`(\w+)`/gm)) {
        if (!hooks.includes(m[1])) problems.push(`${page.rel}: table row for unknown hook ${m[1]}`)
    }
    for (const hook of hooks) {
        if (!page.text.includes(`\`${hook}\``)) problems.push(`${page.rel}: hook ${hook} is not documented`)
    }
    const conv = docs.find((d) => d.rel.endsWith('03-File-Conventions.md'))
    for (const m of conv.text.matchAll(/^- `(on\w+|preServerInit)`/gm)) {
        if (!hooks.includes(m[1])) problems.push(`${conv.rel}: unknown hook ${m[1]}`)
    }
    for (const hook of hooks) {
        if (!conv.text.includes(`\`${hook}\``)) problems.push(`${conv.rel}: hook ${hook} is not listed`)
    }
    report(problems)
})

test('named imports from catalyst-core exist', opts, () => {
    const root = exportedNames(read(path.join(corePkgDir, 'src/index.tsx')))
    const hooksSrc = read(path.join(corePkgDir, 'src/native/bridge/hooks/index.ts'))
    const hooks = exportedNames(hooksSrc)
    const hooksUseStar = /export\s*\*/.test(hooksSrc)
    const pkg = JSON.parse(read(path.join(corePkgDir, 'package.json')))
    const subpaths = new Set(Object.keys(pkg.exports).map((k) => k.replace(/^\.\/?/, '')))
    const problems = []
    const importRe = /import\s+(?:\w+\s*,\s*)?(?:\{([^}]*)\})?[^;'"]*?from\s+["']catalyst-core(?:\/([^"']*))?["']/g
    for (const d of docs) {
        if (isHistorical(d)) continue // upgrade guides show the old API on purpose
        for (const m of d.text.matchAll(importRe)) {
            const sub = m[2] ?? ''
            if (sub && !subpaths.has(sub)) {
                problems.push(`${d.rel}: catalyst-core/${sub} is not an exported subpath`)
                continue
            }
            const names = (m[1] ?? '').split(',').map((n) => n.trim().split(/\s+as\s+/)[0]).filter(Boolean)
            const known = sub === '' ? root : sub === 'hooks' ? hooks : null
            if (!known || (sub === 'hooks' && hooksUseStar)) continue
            for (const name of names) {
                if (!known.has(name)) problems.push(`${d.rel}: ${name} is not exported by catalyst-core${sub ? '/' + sub : ''}`)
            }
        }
    }
    report(problems)
})

test('npm run scripts named in the guides exist in the app templates', opts, () => {
    const scripts = new Set(['start', 'test'])
    for (const t of fs.readdirSync(templatesDir)) {
        const f = path.join(templatesDir, t, 'package.json')
        if (fs.existsSync(f)) Object.keys(JSON.parse(read(f)).scripts ?? {}).forEach((s) => scripts.add(s))
    }
    const problems = []
    for (const d of docs) {
        // The contribution guide and docs-site notes talk about the monorepo's own scripts.
        if (isHistorical(d) || /Contribute|Community/.test(d.rel)) continue
        for (const m of d.text.matchAll(/npm run ([\w:.-]+)/g)) {
            if (!scripts.has(m[1])) problems.push(`${d.rel}: npm run ${m[1]} is not a template script`)
        }
    }
    report(problems)
})

test('import aliases in samples are ones a new app has (or an npm scope)', opts, () => {
    const aliases = new Set()
    // @opentelemetry and @sentry are optional installs the guides tell you to add.
    const scopes = new Set(['site', 'opentelemetry', 'sentry'])
    const collectDeps = (f) => {
        if (!fs.existsSync(f)) return
        const j = JSON.parse(read(f))
        for (const k of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
            for (const dep of Object.keys(j[k] ?? {})) if (dep.startsWith('@')) scopes.add(dep.slice(1).split('/')[0])
        }
        for (const a of Object.keys(j._moduleAliases ?? {})) aliases.add(a.slice(1))
    }
    collectDeps(path.join(corePkgDir, 'package.json'))
    collectDeps(path.join(docsRoot, 'package.json'))
    for (const t of fs.readdirSync(templatesDir)) collectDeps(path.join(templatesDir, t, 'package.json'))
    const problems = []
    for (const d of docs) {
        // Module-Aliases is about adding your own; upgrade guides show old setups.
        if (d.rel.includes('Module-Aliases') || isHistorical(d)) continue
        for (const m of d.text.matchAll(/(?:from\s+|import\s+|require\(\s*)["']@([A-Za-z][\w-]*)(?:\/|["'])/g)) {
            if (!aliases.has(m[1]) && !scopes.has(m[1])) problems.push(`${d.rel}: alias @${m[1]} is not set up in a new app`)
        }
    }
    report(problems)
})

test('no stale Node baseline or "documents Catalyst 0.x" labels', opts, () => {
    const problems = []
    const nodeMin = /node(?:\.js)?(?: version)?\s*\[?(\d+)(?:\.\d+)*\]?(?:\([^)]*\))?\s*(?:or later|or newer|or higher|\+)/gi
    for (const d of docs) {
        if (isHistorical(d)) continue
        for (const m of d.text.matchAll(nodeMin)) {
            if (Number(m[1]) < 22) problems.push(`${d.rel}: "${m[0]}" (minimum is 22.12)`)
        }
        for (const m of d.text.matchAll(/FROM node:(\d+)/g)) {
            if (Number(m[1]) < 22) problems.push(`${d.rel}: ${m[0]} (minimum is 22.12)`)
        }
        if (/documents Catalyst `?0\.\d/i.test(d.text)) problems.push(`${d.rel}: "documents Catalyst 0.x" label`)
    }
    report(problems)
})

test('repo paths named in the docs exist', opts, () => {
    const problems = []
    for (const d of docs) {
        for (const m of d.text.matchAll(/`((?:packages|examples)\/[\w./@-]+\.\w+)`/g)) {
            if (!fs.existsSync(path.join(repoRoot, m[1]))) problems.push(`${d.rel}: ${m[1]} does not exist`)
        }
    }
    report(problems)
})
