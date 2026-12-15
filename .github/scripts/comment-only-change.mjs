// Fail closed before CI skips native jobs. This is a limited lexical check,
// not a JavaScript parser. Keep every byte outside recognised comment lines.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const CODE = /\.(?:js|jsx|ts|tsx|mjs|cjs)$/
const DOCS = /(?:\.mdx?$|^docs\/)/
const UNSAFE_TEXT = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ufffd]/
const LINE_SEPARATOR = /[\r\n\u2028\u2029]/
const DOC_TAG = /^\/\*\* @docs [\w:./$-]+ \*\/$/
const DOC_TAG_BLOCK = /^\/\*\*[ \t]*(?:\r\n|[\r\n])(?:[ \t]*\* @docs [\w:./$-]+[ \t]*(?:\r\n|[\r\n]))+[ \t]*\*\/$/
// Compiler, coverage, lint, bundler and legal comments can change outputs
// even with identical JavaScript tokens. Keep their files on the full CI path.
const DIRECTIVE = /[@#!]|\b(?:ignore|lint|nolint|nosemgrep|nosonar|sonar|disable|enable|format|coverage|bundle|chunk|directive|pragma|eslint|oxlint|prettier|biome|tslint|deno|typescript|flow|istanbul|c8|v8|webpack|vite|rollup|rolldown|parcel|esbuild|babel|swc|pure|no[_ -]?side[_ -]?effects|licen[cs]e|copyright|spdx|source(?:mapping)?url)\b/i

/** Return null when the file needs a parser or may contain a tool directive. */
export function normalize(src) {
    if (UNSAFE_TEXT.test(src) || /[\u2028\u2029]/.test(src) || src.startsWith('#!')) return null

    const chunks = []
    let start = 0
    let line = 0
    let onlyIndent = true
    for (let i = 0; i < src.length;) {
        const char = src[i]
        if (char === '\r' || char === '\n') {
            if (char === '\r' && src[i + 1] === '\n') i++
            line = ++i
            onlyIndent = true
            continue
        }
        if (char === ' ' || char === '\t') {
            i++
            continue
        }
        if (char === '"' || char === "'") {
            onlyIndent = false
            i++
            while (i < src.length && src[i] !== char) {
                if (LINE_SEPARATOR.test(src[i])) return null
                // Escaped newlines and exotic source text are outside this subset.
                if (src[i] === '\\' && (++i >= src.length || LINE_SEPARATOR.test(src[i]))) return null
                i++
            }
            if (i === src.length) return null
            i++
            continue
        }
        // JSX, template expressions, HTML-style comments and slash ambiguity
        // are deliberately outside the subset. An untouched file can use them.
        if (char === '<' || char === '`' || src.startsWith('-->', i) || src.startsWith('#!', i)) return null
        if (char === '/') {
            const next = src[i + 1]
            if (next !== '/' && next !== '*') return null
            let end = i + 2
            if (next === '/') {
                while (end < src.length && !LINE_SEPARATOR.test(src[end])) end++
            } else {
                const close = src.indexOf('*/', end)
                if (close === -1) return null
                end = close + 2
            }
            const comment = src.slice(i, end)
            const docsTag = DOC_TAG.test(comment) || DOC_TAG_BLOCK.test(comment)
            if (!docsTag && (DIRECTIVE.test(comment) || /^\/\/\/|^\/\*\*/.test(comment))) return null
            let after = end
            while (src[after] === ' ' || src[after] === '\t') after++
            const wholeLine = onlyIndent && (after === src.length || LINE_SEPARATOR.test(src[after]))
            if (docsTag && !wholeLine) return null
            if (wholeLine) {
                // Only remove complete comment lines. The preceding code's
                // newline and all token boundaries survive, including ASI.
                chunks.push(src.slice(start, line))
                if (src[after] === '\r') after++
                if (src[after] === '\n') after++
                start = line = i = after
                onlyIndent = true
            } else {
                i = end
                onlyIndent = false
            }
            continue
        }
        onlyIndent = false
        i++
    }
    chunks.push(src.slice(start))
    return chunks.join('')
}

export function classify(path, before, after) {
    if (before == null || after == null || UNSAFE_TEXT.test(before) || UNSAFE_TEXT.test(after)) return 'code'
    if (DOCS.test(path)) return 'docs'
    if (!CODE.test(path)) return 'code'
    const normalized = normalize(before)
    return normalized !== null && normalized === normalize(after) ? 'comment' : 'code'
}

const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
function git(...args) {
    return decoder.decode(execFileSync('git', args, {
        maxBuffer: 64 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'],
    }))
}

export function commentOnly(base, head = 'HEAD', readGit = git) {
    try {
        const commit = (ref) => readGit('rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`).trim()
        const diff = ['-z', '--no-renames', '--no-abbrev', '--no-ext-diff', '--no-textconv',
            '--no-relative', '--ignore-submodules=none', commit(base), commit(head), '--']
        const records = readGit('diff', '--raw', ...diff).split('\0')
        if (records.pop() !== '' || records.length === 0 || records.length % 2 !== 0) return false
        const stats = readGit('diff', '--numstat', ...diff).split('\0')
        if (stats.pop() !== '' || stats.length !== records.length / 2 ||
            stats.some((entry) => !/^\d+\t\d+\t/.test(entry))) return false
        for (let i = 0; i < records.length; i += 2) {
            const match = /^:(100(?:644|755)) \1 ([\da-f]+) ([\da-f]+) M$/.exec(records[i])
            if (!match) return false
            const [, , before, after] = match
            if (classify(records[i + 1], readGit('cat-file', 'blob', before), readGit('cat-file', 'blob', after)) === 'code') return false
        }
        return true
    } catch {
        return false
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const [base, head] = process.argv.slice(2)
    console.log(base && commentOnly(base, head) ? 'true' : 'false')
}
