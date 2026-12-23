import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
export const { transformSync } = require('esbuild')
export const read = (file) => fs.readFileSync(file, 'utf8')
export const json = (file) => JSON.parse(read(file))
export function files(dir, pattern) {
    return fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
        .flatMap((entry) => {
            const file = path.join(dir, entry.name)
            return entry.isDirectory() ? files(file, pattern) : pattern.test(entry.name) ? [file] : []
        })
}

const codeFiles = /\.[cm]?[jt]sx?$/
const core = 'packages/catalyst-core'
const source = core + '/src/'
const entryOverrides = {
    './hooks': 'native/bridge/hooks/index.ts',
    './WebBridge': 'native/bridge/WebBridge.ts',
    './sentry': 'sentry.js',
}

function resolveSource(base) {
    const stem = base.replace(codeFiles, '')
    return [base, ...['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'].map((ext) => stem + ext)]
        .find((file) => fs.existsSync(file) && fs.statSync(file).isFile())
}

function exportsFrom(file, ancestors = new Set()) {
    if (ancestors.has(file)) return []
    const raw = read(file)
    const loader = path.extname(file).slice(1).replace(/^[cm](?=[jt]s$)/, '')
    const { code } = transformSync(raw, { loader: loader === 'js' ? 'jsx' : loader, format: 'esm', sourcefile: file })
    const names = [...code.matchAll(/^export\s*\{([^}]+)\}/gm)]
        .flatMap((match) => match[1].split(',').map((entry) => entry.trim().split(/\s+as\s+/).at(-1)?.trim()).filter(Boolean))
    // esbuild leaves star re-exports intact in a single-file transform.
    for (const match of code.matchAll(/^export \* from ["'](\.[^"']+)["']/gm)) {
        const target = resolveSource(path.resolve(path.dirname(file), match[1]))
        if (!target) throw new Error(`Cannot resolve re-export ${match[1]} from ${file}`)
        names.push(...exportsFrom(target, new Set([...ancestors, file])).filter((name) => name !== 'default'))
    }
    return [...new Set(names)]
}

function executableCode(file) {
    const loader = path.extname(file).slice(1).replace(/^[cm](?=[jt]s$)/, '')
    return transformSync(read(file), {
        loader: loader === 'js' ? 'jsx' : loader,
        sourcefile: file,
        legalComments: 'none',
    }).code
}

function strings(text) {
    return [...text.matchAll(/["']([\w:-]+)["']/g)].map((match) => match[1])
}

function expect(text, regex, name) {
    const hit = regex.exec(text)
    if (!hit) throw new Error(`Cannot extract ${name}; update the source adapter`)
    return hit[1]
}

// Environment variables the readers touch that are not config.json keys.
const NOT_CONFIG_ENV = new Set(['NODE_ENV', 'HOME', 'PWD', 'NO_COLOR', 'CI', 'PATH', 'DEBUG', 'TZ', 'PORT'])

export function configKeys(repo) {
    const keys = new Map()
    const template = 'packages/create-catalyst-app/templates/common/config/config.json'
    function add(key, provenance) {
        if (key && !/\.(trim|toLowerCase|toUpperCase|includes|length|map|split|startsWith|endsWith)$/.test(key) && !keys.has(key)) keys.set(key, provenance)
    }
    function walk(value, prefix) {
        for (const [key, child] of Object.entries(value)) {
            const full = prefix ? `${prefix}.${key}` : key
            add(full, template)
            if (child && typeof child === 'object' && !Array.isArray(child)) walk(child, full)
        }
    }
    walk(json(path.join(repo, template)), '')
    const readers = [
        ...['server/utils/validator.ts', 'server/expressServer.ts', 'native/nativeConfig.js',
            'native/buildIos/config.js', 'vite/vite.config.js', 'server/renderer/handler.tsx',
            'sentry.js', 'scripts/plugins.js', 'server/utils/cspNonce.ts', 'vite/script-integrity-plugin.js',
            'server/renderer/ppr.ts', 'vite/stable-chunk-names-plugin.js', 'vite/vite.config.client.js'].map((file) => path.join(repo, source, file)),
        ...files(path.join(repo, source, 'native/buildAndroid'), codeFiles),
    ]
    for (const file of readers) {
        const provenance = path.relative(repo, file)
        const raw = executableCode(file)
        const nativeRoot = provenance.endsWith('/nativeConfig.js') ? 'base|wv' : 'wvConfig'
        for (const [, chain] of raw.matchAll(new RegExp(
            `\\b(?:${nativeRoot})((?:\\??\\.[a-zA-Z_]\\w*)+)`, 'g',
        ))) {
            add('WEBVIEW_CONFIG' + chain.replaceAll('?.', '.'), provenance)
        }
        if (provenance.includes('/buildAndroid/')) {
            for (const [, chain] of raw.matchAll(/\bandroidConfig((?:\??\.[a-zA-Z_]\w*)+)/g)) {
                add('WEBVIEW_CONFIG.android' + chain.replaceAll('?.', '.'), provenance)
            }
        }
        // Recognized config roots and named platform aliases in the native resolvers.
        for (const match of raw.matchAll(/\b(config|appConfig|raw|WEBVIEW_CONFIG|wv)\s*((?:(?:\?\.|\.)[A-Za-z_]\w*|(?:\?\.)?\[["'][A-Za-z_]\w*["']\])+)/g)) {
            const [, root, chain] = match
            const segments = chain.match(/[A-Za-z_]\w*/g)
            if (root === 'WEBVIEW_CONFIG' || root === 'wv') {
                if (!['android', 'ios', 'location', 'accessControl', 'plugins', 'appInfo', 'notifications',
                    'googleSignIn', 'cache', 'edgeToEdge', 'ai', 'splashScreen', 'profiler', 'deployment'].includes(segments[0])
                    && !keys.has('WEBVIEW_CONFIG.' + segments[0])) continue
                add('WEBVIEW_CONFIG.' + segments.join('.'), provenance)
            } else if (/^[A-Z][A-Z0-9_]+$/.test(segments[0])) {
                add(segments.join('.'), provenance)
            }
        }
        // config.json values are promoted to process.env, and several features read
        // their switch from there. Anything else in the environment (the shell, the
        // CLI's own switches) is not an app config key.
        for (const match of raw.matchAll(/\bprocess\.env\.([A-Z][A-Z0-9_]+)\b/g)) {
            if (!NOT_CONFIG_ENV.has(match[1])) add(match[1], provenance)
        }
        for (const match of raw.matchAll(/\bWEBVIEW_CONFIG(?:\??\.[a-zA-Z_]\w*)+/g)) {
            add(match[0].replaceAll('?.', '.'), provenance)
        }
    }
    // Native-side key names are generated into platform config rather than
    // mirroring the public paths. Keep the adaptation explicit and traceable.
    for (const [key, file, needle] of [
        ['WEBVIEW_CONFIG.ios.cachePattern', 'native/buildIos/config.js', 'cachePattern'],
        ['WEBVIEW_CONFIG.ios.bundleIdentifier', 'native/nativeConfig.js', 'bundleIdentifier'],
    ]) {
        if (!executableCode(path.join(repo, source, file)).includes(needle)) throw new Error(`Stale config adapter: ${key}`)
        add(key, source + file)
    }
    const kotlinRoot = path.join(repo, source, 'native/androidProject/app/src/main')
    for (const file of files(kotlinRoot, /^(WebCacheManager|EdgeToEdgeUtils|SecurityCheckManager|NativeBridge|MainActivity)\.kt$/)) {
        for (const [, key] of read(file).replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[^]*?\*\//g, '').matchAll(/getProperty\(\s*"((?:cache|edgeToEdge|android\.security|googleSignIn|profiler)\.[\w.]+)"/g)) {
            const parts = key.split('.')
            for (let length = 1; length <= parts.length; length++) {
                add('WEBVIEW_CONFIG.' + parts.slice(0, length).join('.'), path.relative(repo, file))
            }
        }
    }
    for (const [root, pattern, filename] of [
        ['WEBVIEW_CONFIG.ios.deployment', /iosConfig\.deployment\?\.([\w]+)/g, 'native/buildIos/config.js'],
        ['WEBVIEW_CONFIG.notifications', /notificationConfig\.(color)\b/g, 'native/buildAndroid/assets.js'],
    ]) {
        for (const [, key] of executableCode(path.join(repo, source, filename)).matchAll(pattern)) {
            add(root, source + filename)
            add(`${root}.${key}`, source + filename)
        }
    }
    return [...keys].sort(([a], [b]) => a.localeCompare(b)).map(([symbol, file]) => ({ symbol, file }))
}

export function inventory(repo) {
    const items = new Map()
    function add(kind, symbol, file) {
        const id = `${kind}:${symbol}`
        items.set(id, { id, kind, symbol, source: `${file}#${symbol}` })
    }
    const pkgFile = core + '/package.json'
    for (const [entry, spec] of Object.entries(json(path.join(repo, pkgFile)).exports)) {
        const name = 'catalyst-core' + (entry === '.' ? '' : entry.slice(1))
        add('entry', name, pkgFile)
        if (entry === './package.json') continue
        const runtime = typeof spec === 'string' ? spec : spec.default ?? spec.import ?? spec.require
        if (!runtime?.startsWith('./dist/')) throw new Error(`Unhandled export mapping for ${entry}`)
        const file = resolveSource(path.join(repo, source, entryOverrides[entry] ?? runtime.slice('./dist/'.length)))
        if (!file) throw new Error(`Missing source for ${name}`)
        for (const symbol of exportsFrom(file)) {
            add(entry === './hooks' ? 'hook' : 'export', `${name}:${symbol}`, path.relative(repo, file))
        }
    }
    const commandFile = core + '/bin/catalyst.js'
    const cli = read(path.join(repo, commandFile))
    const platform = expect(cli, /const platformScripts\s*=\s*\{([^}]+)\}/, 'platformScripts')
    const commands = [
        ...strings(expect(cli, /const webCommands\s*=\s*new Set\(\[([^\]]+)\]/, 'webCommands')),
        ...strings(expect(cli, /const validCommands\s*=\s*new Set\(\[([^\]]+)\]/, 'validCommands')),
        ...[...platform.matchAll(/["']([\w:-]+)["']\s*:/g)].map((match) => match[1]),
    ]
    for (const command of new Set(commands)) add('cli', command, commandFile)
    const hooks = source + 'server/utils/validator.ts'
    for (const hook of strings(expect(read(path.join(repo, hooks)), /SERVER_HOOK_NAMES\s*=\s*\[([^\]]+)\]/, 'SERVER_HOOK_NAMES'))) {
        add('server-hook', hook, hooks)
    }
    for (const { symbol, file } of configKeys(repo)) add('config', symbol, file)
    const result = [...items.values()].sort((a, b) => a.id.localeCompare(b.id))
    for (const tag of docsTags(repo, result)) {
        const item = items.get(tag.id)
        if (item) (item.tags ??= []).push(tag)
    }
    return result
}

export function docsTags(repo, items) {
    const byId = new Map(items.map((item) => [item.id, item]))
    const authored = [
        path.join(repo, core, 'bin/catalyst.js'),
        ...files(path.join(repo, source), codeFiles).filter((file) => !/\.(?:test|spec)\./.test(file)),
    ]
    const tags = []
    for (const file of authored) {
        const raw = read(file)
        if (!raw.includes('@docs ')) continue
        const relative = path.relative(repo, file)
        for (const comment of raw.matchAll(/\/\*\*[^]*?\*\//g)) {
            const tail = raw.slice(comment.index + comment[0].length)
                .replace(/^\s*(?:(?:\/\*\*[^]*?\*\/|\/\/[^\n]*|\/\*[^]*?\*\/)\s*)*/, '')
            for (const [, id] of comment[0].matchAll(/(?:^|[\s*])@docs\s+([^\s*]+)/g)) {
                const item = byId.get(id)
                const symbol = item?.symbol.split(':').at(-1)
                const declaration = tail.match(/^export\s*\{([^}]+)\}/)?.[1]
                const names = declaration?.split(',').map((entry) => entry.trim().split(/\s+as\s+/).at(-1)) ?? []
                const named = /^export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([\w$]+)/.exec(tail)?.[1]
                const attached = !!item && relative === item.source.split('#')[0] && (
                    item.kind === 'server-hook' ? /^const\s+SERVER_HOOK_NAMES\s*=/.test(tail)
                        : names.includes(symbol) || named === symbol
                            || (symbol === 'default' && /^export\s+default\b/.test(tail))
                )
                tags.push({ id, file: relative, attached })
            }
        }
    }
    return tags
}
