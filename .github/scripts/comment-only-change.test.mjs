import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { classify, commentOnly } from './comment-only-change.mjs'

const kind = (before, after) => classify('packages/a/x.tsx', before, after)
const code = (before, after) => assert.equal(kind(before, after), 'code', before)

test('whole ordinary comment lines and explicit docs tags are safe', () => {
    assert.equal(kind('const a = 1\n', '// note\nconst a = 1\n/* ordinary note */\n'), 'comment')
    assert.equal(kind('export const a = 1\n', '/** @docs export:catalyst-core:a */\nexport const a = 1\n'), 'comment')
    assert.equal(kind('const a = "https://a.b/x"\r\n', '// café\r\nconst a = "https://a.b/x"\r\n'), 'comment')
    assert.equal(kind('const a = 1\n', '/* ordinary\nmultiline note */\nconst a = 1\n'), 'comment')
    assert.equal(kind('function f(){return\nx}\n', 'function f(){return\n// note\nx}\n'), 'comment')
})

test('standalone multiline JSDoc may contain only @docs tags', () => {
    const js = 'export const a = 1\n'
    const block = (...lines) => ['/**', ...lines.map((line) => ` * ${line}`), ' */', ''].join('\n')
    const first = '@docs export:catalyst-core:a'
    const second = '@docs export:catalyst-core:b'
    assert.equal(kind(js, block(first, second) + js), 'comment')
    assert.equal(kind(block(first, second) + js, block(second, first) + js), 'comment')
    assert.equal(kind(block(first, second) + js, block(first) + js), 'comment')
    assert.equal(kind(js, block(first).replaceAll('\n', '\r\n').replaceAll(' *', '\t*') + js), 'comment')
    code(js, block(first) + js + 'export const b = 2\n')
    for (const extra of ['description', '@param value', '@ts-ignore', '@vite-ignore', '@docs invalid id']) {
        code(js, block(first, extra) + js)
    }
    code(js, block(first).trimEnd() + ' ' + js)
    code(js, 'const b = 2; ' + block(first) + js)
    code(js, block(first).replace(' */', ' * */') + js)
    code(js, block(first).replace(' */', ' * @docs bad */') + js)
    code(js, block(first).replace(' */', '') + js)
    code(`const b = \`${block(first)}\`\n`, `const b = \`${block(second)}\`\n`)
    code(`const b = <p>\n${block(first)}</p>\n`, `const b = <p>\n${block(second)}</p>\n`)
    code(`const b = ${JSON.stringify(block(first))}\n`, `const b = ${JSON.stringify(block(second))}\n`)
})

test('spacing, token boundaries and ASI remain significant', () => {
    code('function f(){return\nx}', 'function f(){return x}')
    code('function f(){return/*\n*/x}', 'function f(){return/* note */x}')
    code('a\n(b)', 'a(b)')
    code('let a=0,b=0;a\n++b', 'let a=0,b=0;a++ + b')
    code('let a=1,b=2; a + ++b', 'let a=1,b=2; a++ + b')
    code('1 .toString()', '1.toString()')
    code('"use strict";\nx = 1', 'x = 1')
    code('const a=1;\nconst b=2', 'const a = 1;\n\n  const b = 2\n')
    code('const a = 1\n', 'const a = 1\r\n')
})

test('literal contents, slashes, JSX, and other ambiguous syntax fail closed', () => {
    code('const u = "http://a.b/x"', 'const u = "http://a.b/y"')
    code("const u = 'a /* b */'", "const u = 'a /* c */'")
    code('const u = "a\\"//x"', 'const u = "a\\"//y"')
    code("const u = 'a\\\nb'", "const u = 'a\\\nc'")
    code('const t = `x ${`${a}`}`', 'const t = `x ${`${b}`}`')
    code('const t = `x ${/* note */a}`', 'const t = `x ${a}`')
    code('const t = /ab\\/\\/c/', 'const t = /ab\\/\\/d/')
    code('const a = a / b / c', 'const a = a / b / d')
    code('if (x) /ab/.test(x)', 'if (x) /ac/.test(x)')
    code('if (x) {} /ab/.test(x)', 'if (x) {} /ac/.test(x)')
    code('x++ / 2', 'x++ / 3')
    code('<p>\n// visible\n</p>', '<p>\n// changed\n</p>')
    code('<p>/* visible */</p>', '<p>/* changed */</p>')
    code('<p>Hello !</p>', '<p>Hello!</p>')
    code("<p title='// x'>don't{/* note */}</p>", "<p title='// x'>don't{/* other */}</p>")
    code('<p title="/* a */" />', '<p title="/* b */" />')
    code('<!-- foo\nx', '<!-- bar\nx')
    code('x\n--> foo', 'x\n--> bar')
    code('#!/usr/bin/env node\nx', '#!/usr/bin/env bun\nx')
    code('const a = "unterminated', 'const a = "unterminated // note')
    code('a\n/* unterminated', 'a\n/* other')
    code('function f(){return\u2028x}', 'function f(){return x}')
})

test('magic and legal comments keep CI running even if they stay present', () => {
    const directives = [
        '// @ts-ignore', '/// <reference path="x" />', '/* istanbul ignore next */',
        '/* webpackChunkName: "chunk" */', '/* @vite-ignore */', '/** @jsx h */',
        '// eslint-disable', '/*! license */', '//# sourceMappingURL=x.js.map',
        '/*#__PURE__*/', '// oxlint-disable', '/** @type {string} */',
    ]
    for (const directive of directives) {
        code(`${directive}\nconst a = 1\n`, 'const a = 1\n')
        code(`${directive}\nconst a = 1\n`, `${directive}\n// note\nconst a = 1\n`)
    }
})

test('classifies modified docs separately and rejects new, deleted and binary files', () => {
    assert.equal(classify('docs/content/x.md', null, 'a'), 'code')
    assert.equal(classify('packages/a/README.md', 'a', 'b'), 'docs')
    assert.equal(classify('docs/content/x.md', 'a\0', 'b'), 'code')
    assert.equal(classify('packages/a/x.js', 'a', null), 'code')
    assert.equal(classify('.github/workflows/node.js.yml', 'a', 'a # c'), 'code')
    assert.equal(classify('packages/a/Foo.swift', 'a', 'a // c'), 'code')
})

test('large files scan without unbounded backtracking', () => {
    const source = 'const value = "https://example.com/"\n'.repeat(50_000)
    assert.equal(kind(source, '// note\n' + source), 'comment')
})

test('git plumbing flags structural changes and handles NUL-delimited paths', (t) => {
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'comment-only-git-'))
    t.after(() => fs.rmSync(repo, { recursive: true, force: true }))
    const git = (...args) => execFileSync('git', ['-C', repo, ...args], {
        encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    })
    const write = (file, value) => fs.writeFileSync(path.join(repo, file), value)
    const commit = () => {
        git('add', '-A')
        git('commit', '-qm', 'fixture')
        return git('rev-parse', 'HEAD').trim()
    }
    git('init', '-q')
    git('config', 'user.name', 'CI test')
    git('config', 'user.email', 'ci@example.invalid')
    git('config', 'core.fileMode', 'true')
    const odd = 'file\nwith whitespace.js'
    write(odd, 'const a = 1\n')
    write('readme.md', 'start\n')
    write('binary.js', Buffer.from([0, 255, 1]))
    const base = commit()
    write(odd, '// note\nconst a = 1\n')
    write('readme.md', 'edit\n')
    const comments = commit()
    assert.equal(commentOnly(base, comments, git), true)
    assert.equal(commentOnly(comments, comments, git), false)
    assert.equal(commentOnly('missing-base', comments, git), false)

    fs.chmodSync(path.join(repo, odd), 0o755)
    assert.equal(commentOnly(comments, commit(), git), false)
    fs.renameSync(path.join(repo, odd), path.join(repo, 'renamed.js'))
    const renamed = commit()
    assert.equal(commentOnly('HEAD^', renamed, git), false)
    fs.rmSync(path.join(repo, 'readme.md'))
    assert.equal(commentOnly(renamed, commit(), git), false)
    write('binary.js', Buffer.from([0, 255, 3]))
    assert.equal(commentOnly('HEAD^', commit(), git), false)
    write('new.md', 'new\n')
    const added = commit()
    assert.equal(commentOnly('HEAD^', added, git), false)
    git('update-index', '--add', '--cacheinfo', `160000,${base},submodule`)
    git('commit', '-qm', 'gitlink')
    assert.equal(commentOnly(added, 'HEAD', git), false)
    git('update-index', '--cacheinfo', `160000,${comments},submodule`)
    git('commit', '-qm', 'advance gitlink')
    assert.equal(commentOnly('HEAD^', 'HEAD', git), false)
    write('.gitattributes', 'marked.md binary\n')
    write('marked.md', 'string data marked binary\n')
    const marked = commit()
    write('marked.md', 'changed string data\n')
    assert.equal(commentOnly(marked, commit(), git), false)
})
