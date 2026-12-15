import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { anchorSection, fenceLoader, mentions, validateImports } from './public-docs-markdown.mjs'
import { configKeys, docsTags } from './public-surface.mjs'

const script = fileURLToPath(new URL('./check-public-docs.mjs', import.meta.url))
const source = path.resolve(process.env.DOCS_GATE_REPO ?? path.dirname(script) + '/../..')

test('legacy pages are excluded and a new bad latest example fails', (t) => {
    const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'catalyst-doc-gate-'))
    t.after(() => fs.rmSync(fixture, { recursive: true, force: true }))
    for (const dir of ['docs/content', 'packages/catalyst-core/src',
        'packages/catalyst-core/bin', 'packages/create-catalyst-app/templates/common/config']) {
        fs.cpSync(path.join(source, dir), path.join(fixture, dir), { recursive: true })
    }
    for (const file of ['package.json', 'changelog.md']) {
        const rel = path.join('packages/catalyst-core', file)
        fs.copyFileSync(path.join(source, rel), path.join(fixture, rel))
    }
    const run = (...args) => spawnSync(process.execPath, [script, ...args], {
        encoding: 'utf8',
        env: { ...process.env, DOCS_GATE_REPO: fixture },
    })
    const first = run('--report')
    assert.equal(first.status, 0, first.stderr)
    const legacy = path.join(fixture, 'docs/versions/0/content')
    fs.mkdirSync(legacy, { recursive: true })
    const wrong = '\n```js\nexport const serverFetcher = () => {}\n```\n'
    fs.writeFileSync(path.join(legacy, 'legacy.md'), wrong)
    const excluded = run('--report')
    assert.equal(excluded.status, 0, excluded.stderr)
    assert.equal(excluded.stdout, first.stdout)
    fs.writeFileSync(path.join(fixture, 'docs/content/test-gate.md'), wrong)
    const rejected = run()
    assert.equal(rejected.status, 1, rejected.stderr)
    assert.match(rejected.stderr, /test-gate\.md.*attach serverFetcher/)
    const changelog = path.join(fixture, 'packages/catalyst-core/changelog.md')
    fs.appendFileSync(changelog, '\n## [9.0.0] - 2099-01-01\n')
    const migration = run('--report')
    assert.equal(migration.status, 0, migration.stderr)
    assert.match(JSON.parse(migration.stdout).problems['migration:9.0.0'], /one migration page/)
    const keys = new Set(configKeys(fixture).map(({ symbol }) => symbol))
    for (const key of ['SENTRY_CONFIG', 'CSP_NONCE_ENABLE', 'SCRIPT_INTEGRITY_ENABLE',
        'WEBVIEW_CONFIG.cache.maxAge', 'WEBVIEW_CONFIG.android.security.mode']) {
        assert.ok(keys.has(key), key)
    }
    assert.ok(!keys.has('WEBVIEW_CONFIG.android.security.googleToken'), 'commented native readers are excluded')
    const publicIndex = 'packages/catalyst-core/src/index.tsx'
    const id = 'export:catalyst-core:fixtureOnly'
    fs.appendFileSync(path.join(fixture, publicIndex), `\n/** @docs ${id} */\nexport const fixtureOnly = true\n`)
    const tags = docsTags(fixture, [{ id, kind: 'export', symbol: 'catalyst-core:fixtureOnly', source: `${publicIndex}#catalyst-core:fixtureOnly` }])
    assert.ok(tags.some((tag) => tag.id === id && tag.attached))
    const tagged = run('--report')
    assert.equal(tagged.status, 0, tagged.stderr)
    assert.match(Object.keys(JSON.parse(tagged.stdout).problems).join(' '), /tag-unknown:export:catalyst-core:fixtureOnly/)

    // Commented JS config reads must not enter configKeys inventory.
    fs.appendFileSync(
        path.join(fixture, 'packages/catalyst-core/src/server/utils/validator.ts'),
        '\n// config.DOCS_FIXTURE_UNUSED\n/* config.DOCS_FIXTURE_BLOCK */\n',
    )
    const keysAfterComments = new Set(configKeys(fixture).map(({ symbol }) => symbol))
    assert.equal(keysAfterComments.has('DOCS_FIXTURE_UNUSED'), false)
    assert.equal(keysAfterComments.has('DOCS_FIXTURE_BLOCK'), false)

    // Unused TS imports, type-only unpublished imports, and commented vs unexported server hooks.
    const validTsAndHookPage = path.join(fixture, 'docs/content/test-valid-ts-hook.md')
    fs.writeFileSync(validTsAndHookPage, [
        '```ts',
        'import type { CatalystError } from "catalyst-core/errors";',
        'export type E = CatalystError;',
        '// const preServerInit = () => {}',
        '/* function addMiddlewares() {} */',
        'export const answer = 42;',
        '```',
        '',
    ].join('\n'))
    const tsFailingPages = [
        ['test-ts-unused-entry.md', '```ts\nimport { Fake } from "catalyst-core/does-not-exist";\nconsole.log(1);\n```\n', /unpublished import "catalyst-core\/does-not-exist"/],
        ['test-ts-unused-symbol.md', '```ts\nimport { DoesNotExist } from "catalyst-core/errors";\nconsole.log(1);\n```\n', /unknown import "DoesNotExist" from "catalyst-core\/errors"/],
        ['test-ts-unused-default.md', '```ts\nimport BadDef from "catalyst-core/errors";\nconsole.log(1);\n```\n', /missing default export from "catalyst-core\/errors"/],
        ['test-ts-type-import.md', '```ts\nimport type { Foo } from "catalyst-core/does-not-exist";\nconst x: Foo = {} as any;\nexport const answer = x;\n```\n', /unpublished import "catalyst-core\/does-not-exist"/],
        ['test-hook-unexported.md', '```js\nconst preServerInit = () => {};\n```\n', /preServerInit must be a named export/],
    ]
    for (const [name, body] of tsFailingPages) {
        fs.writeFileSync(path.join(fixture, 'docs/content', name), body)
    }
    const tsProblems = Object.values(JSON.parse(run('--report').stdout).problems)
    assert.equal(tsProblems.some((msg) => msg.includes('test-valid-ts-hook.md')), false)
    for (const [name, , expected] of tsFailingPages) {
        const match = tsProblems.find((msg) => msg.includes(name))
        assert.ok(match, `expected problem for ${name}`)
        assert.match(match, expected)
    }
})

test('documentation evidence is formatted code in the mapped section', () => {
    const markdown = [
        '## Unrelated {#custom-id}',
        'Plain prose mentions build, AI_CONFIG, split and useBattery.',
        '### Nested',
        '`serve`',
        '## Actual',
        '`build` `AI_CONFIG` `split()` `useBattery`',
        '## Test',
        '~~~js',
        'const y = split();',
        '~~~',
        '## API',
        '`firstApi`',
        '## API',
        '`secondApi`',
        '```html',
        '<div id="fixture-only">`split`</div>',
        '```',
        '<div id="real-anchor">`split`</div>',
    ].join('\n')
    const unrelated = anchorSection(markdown, 'custom-id')
    assert.ok(unrelated)
    assert.ok(mentions(unrelated, 'serve'))
    for (const symbol of ['build', 'AI_CONFIG', 'split', 'useBattery']) {
        assert.equal(mentions(unrelated, symbol), false, symbol)
        assert.ok(mentions(anchorSection(markdown, 'actual'), symbol))
    }
    assert.ok(mentions(anchorSection(markdown, 'test'), 'split'))
    assert.equal(mentions('Plain prose mentions split only.', 'split'), false)
    assert.ok(mentions(anchorSection(markdown, 'api'), 'firstApi'))
    assert.equal(mentions(anchorSection(markdown, 'api'), 'secondApi'), false)
    assert.ok(mentions(anchorSection(markdown, 'api-1'), 'secondApi'))
    assert.equal(anchorSection(markdown, 'fixture-only'), null)
    assert.ok(mentions(anchorSection(markdown, 'real-anchor'), 'split'))
    assert.equal(anchorSection(markdown, 'missing'), null)
})

test('fence aliases and default and namespace imports are checked', () => {
    for (const info of ['javascript', 'mjs', 'cjs']) assert.equal(fenceLoader(info), 'jsx')
    assert.equal(fenceLoader('typescript title="example"'), 'tsx')
    const entrypoints = new Set(['catalyst-core/errors', 'catalyst-core/WebBridge'])
    const exports = new Map([
        ['catalyst-core/errors', new Set(['CatalystError'])],
        ['catalyst-core/WebBridge', new Set(['default'])],
    ])
    assert.doesNotThrow(() => validateImports(
        'import Bridge from "catalyst-core/WebBridge"; import * as E from "catalyst-core/errors"; new E.CatalystError(); console.log("E.NotReal"); const s = `E.NotReal`;', entrypoints, exports
    ))
    assert.doesNotThrow(() => validateImports(
        'import * as E from "catalyst-core/errors"; const { CatalystError: Alias } = E; new Alias(); const { name } = E.CatalystError; console.log(name);', entrypoints, exports
    ))
    assert.throws(() => validateImports('import E from "catalyst-core/errors";', entrypoints, exports), /missing default/)
    assert.throws(() => validateImports(
        'import * as E from "catalyst-core/errors"; E.NotReal();', entrypoints, exports
    ), /unknown namespace member/)
    assert.throws(() => validateImports(
        'import * as E from "catalyst-core/errors"; E["NotReal"]();', entrypoints, exports
    ), /unknown namespace member/)
    assert.throws(() => validateImports(
        'import * as E from "catalyst-core/errors"; const { NotReal } = E; console.log(NotReal);', entrypoints, exports
    ), /unknown namespace member "E\.NotReal"/)
    assert.throws(() => validateImports(
        'import * as E from "catalyst-core/errors"; const { NotReal: Alias } = E; console.log(Alias);', entrypoints, exports
    ), /unknown namespace member "E\.NotReal"/)
    assert.throws(() => validateImports(
        'import * as E from "catalyst-core/errors"; const s = `${E.NotReal}`;', entrypoints, exports
    ), /unknown namespace member "E\.NotReal"/)
})

test('config keys read from process.env by the renderer and build are in the inventory', async () => {
    const { configKeys } = await import('./public-surface.mjs')
    const keys = new Set(configKeys(process.cwd().endsWith('docs') ? '..' : '.').map(({ symbol }) => symbol))
    for (const key of ['PPR_ENABLE', 'CLOUDFLARE_EARLY_HINTS_ENABLE', 'STABLE_CHUNK_NAMES_ENABLE', 'STATIC_PAGE_CACHE_MAX']) {
        assert.ok(keys.has(key), `${key} is missing from the config inventory`)
    }
    assert.ok(!keys.has('NODE_ENV'), 'NODE_ENV is not an app config key')
})
