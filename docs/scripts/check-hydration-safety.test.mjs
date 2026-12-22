// Needs root npm ci: jsdom/esbuild come from the root workspace.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { build } from 'esbuild'
import { JSDOM } from 'jsdom'

const docs = fileURLToPath(new URL('../', import.meta.url))
const generated = path.join(docs, 'src/js/generated')
const sample = new Set([
    '/content/Introduction/getting-started',
    '/content/API Reference/configuration-api',
    '/content/data-fetching',
])
const invalidNesting = /cannot be (?:a descendant|a child) of|validateDOMNesting|invalid DOM nesting|hydration failed|server rendered HTML didn't match/i

test('release pages and representative docs hydrate without DOM repair', { timeout: 25_000 }, async (t) => {
    const manifest = JSON.parse(fs.readFileSync(path.join(generated, 'docsManifest.json'), 'utf8'))
    // Each page's compiled body is imported by its own generated route module
    // (pages/route-<index>.jsx), loaded through split() in docsRoutes.jsx.
    const generatedImports = new Map()
    for (const index of manifest.keys()) {
        const file = path.join(generated, 'pages', `route-${index}.jsx`)
        const found = fs.existsSync(file) && fs.readFileSync(file, 'utf8').match(/^import Doc from "\.\.\/([^"]+)"$/m)
        if (found) generatedImports.set(index, `./${found[1]}`)
    }
    const cases = manifest.flatMap((meta, index) => meta.kind === 'release' || sample.has(meta.url)
        ? [{ meta, index, spec: generatedImports.get(index) }] : [])
    assert.ok(cases.some(({ meta }) => meta.kind === 'release' && meta.release.story), 'Expected release story fixtures')
    for (const url of sample) assert.ok(cases.some(({ meta }) => meta.url === url), `Missing sampled route: ${url}`)

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'catalyst-docs-hydration-'))
    t.after(() => fs.rmSync(tmp, { recursive: true, force: true }))
    const bundle = path.join(tmp, 'fixture.cjs')
    const css = {
        name: 'fixture-css',
        setup(api) {
            api.onResolve({ filter: /\.scss$/ }, (args) => ({ path: args.path, namespace: 'fixture-css' }))
            api.onLoad({ filter: /.*/, namespace: 'fixture-css' }, () => ({
                contents: 'export default new Proxy({}, { get: (_, key) => key })',
            }))
        },
    }
    const files = cases.map(({ spec, index }) => {
        assert.ok(spec, `Missing generated module for manifest index ${index}`)
        return `import Doc${index} from ${JSON.stringify(spec)};`
    }).join('\n')
    await build({
        stdin: {
            contents: `
                import React, { act } from 'react';
                import { renderToString } from 'react-dom/server';
                import { hydrateRoot } from 'react-dom/client';
                import { MemoryRouter } from 'react-router';
                import DocPage from '../components/docs/DocPage.js';
                import ReleasePage from '../containers/Releases/ReleasePage.js';
                import manifest from './docsManifest.json';
                ${files}
                const components = { ${cases.map(({ index }) => `${index}: Doc${index}`).join(', ')} };
                function page(index) {
                    const meta = manifest[index];
                    const Page = meta.kind === 'release' ? ReleasePage : DocPage;
                    return <MemoryRouter initialEntries={[meta.url]}>
                        <Page meta={meta} Content={components[index]} />
                    </MemoryRouter>;
                }
                export const render = index => renderToString(page(index));
                export { act };
                export const hydrate = (index, node, onRecoverableError) =>
                    hydrateRoot(node, page(index), { onRecoverableError });
            `,
            resolveDir: generated,
            loader: 'jsx',
        },
        bundle: true,
        platform: 'node',
        format: 'cjs',
        loader: { '.js': 'jsx' },
        outfile: bundle,
        define: { 'process.env.NODE_ENV': '"development"' },
        plugins: [css],
    })
    // The bundled browser scheduler allocates MessagePorts in Node.
    // Close fixture-owned ports so they cannot keep the test process alive.
    const MessageChannel = globalThis.MessageChannel
    const channels = []
    globalThis.MessageChannel = class extends MessageChannel {
        constructor() {
            super()
            channels.push(this)
        }
    }
    t.after(() => {
        globalThis.MessageChannel = MessageChannel
        for (const channel of channels) {
            channel.port1.close()
            channel.port2.close()
        }
    })
    const fixture = createRequire(import.meta.url)(bundle)
    const failures = []
    for (const { meta, index } of cases) {
        const errors = []
        const originalError = console.error
        const previous = {
            window: globalThis.window,
            document: globalThis.document,
            IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT,
        }
        let dom
        let root
        console.error = (...args) => {
            const message = args.map(String).join(' ')
            if (invalidNesting.test(message)) errors.push(message)
            else originalError(...args)
        }
        try {
            const html = fixture.render(index)
            dom = new JSDOM(`<!doctype html><div id="app">${html}</div>`, {
                url: `https://catalyst.1mg.com${encodeURI(meta.url)}`,
            })
            globalThis.window = dom.window
            globalThis.document = dom.window.document
            globalThis.IS_REACT_ACT_ENVIRONMENT = true
            await fixture.act(async () => {
                root = fixture.hydrate(index, document.getElementById('app'), (error) => errors.push(error.message))
            })
        } catch (error) {
            errors.push(error.stack ?? String(error))
        } finally {
            try {
                if (root) await fixture.act(async () => root.unmount())
            } finally {
                console.error = originalError
                for (const [key, value] of Object.entries(previous)) {
                    if (value === undefined) delete globalThis[key]
                    else globalThis[key] = value
                }
                dom?.window.close()
            }
        }
        if (errors.length) failures.push(`${meta.url}:\n${errors.join('\n')}`)
    }
    assert.equal(failures.length, 0, failures.join('\n\n'))
    t.diagnostic(`Hydrated ${cases.length} generated routes`)
})
