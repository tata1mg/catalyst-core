const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const languages = new Map([
    ['js', 'jsx'], ['javascript', 'jsx'], ['mjs', 'jsx'], ['cjs', 'jsx'],
    ['jsx', 'jsx'], ['ts', 'tsx'], ['typescript', 'tsx'], ['tsx', 'tsx'], ['json', 'json'],
])

const regexKeywords = new Set([
    'return', 'case', 'throw', 'typeof', 'void', 'delete',
    'in', 'instanceof', 'of', 'new', 'await', 'yield', 'else', 'do',
])

const multiPuncts = ['...', '?.', '=>', '++', '--', '===', '!==', '==', '!=', '<=', '>=', '&&', '||', '??']

function createSlugger() {
    const occurrences = Object.create(null)
    return (value) => {
        const original = value.toLowerCase().replace(/[^\p{L}\p{N}\p{M}_ -]/gu, '').replace(/ /g, '-')
        let result = original
        while (Object.hasOwn(occurrences, result)) {
            occurrences[original]++
            result = `${original}-${occurrences[original]}`
        }
        occurrences[result] = 0
        return result
    }
}

function maskFencedAndInlineCode(text) {
    const masked = []
    let block = null
    for (const line of text.split('\n')) {
        const fence = /^\s*(`{3,}|~{3,})(.*)$/.exec(line)
        if (fence) {
            if (!block) block = fence[1]
            else if (fence[1][0] === block[0] && fence[1].length >= block.length && !fence[2].trim()) block = null
            masked.push(' '.repeat(line.length))
        } else if (block) {
            masked.push(' '.repeat(line.length))
        } else {
            masked.push(line.replace(/`+[^`]+`+/g, (span) => ' '.repeat(span.length)))
        }
    }
    return masked.join('\n')
}

function canStartRegex(prev) {
    if (!prev) return true
    if (prev.type === 'id') return regexKeywords.has(prev.value)
    if (prev.type === 'punct') return !['.', '?.', ')', ']', '++', '--', '<'].includes(prev.value)
    return false
}

function jsTokens(source) {
    const tokens = []
    let i = 0
    const emit = (token) => {
        tokens.push(token)
        return token
    }
    const scanQuoted = (quote) => {
        i++
        let value = ''
        while (i < source.length && source[i] !== quote) {
            if (source[i] === '\\' && i + 1 < source.length) {
                value += source[i + 1]
                i += 2
            } else {
                value += source[i++]
            }
        }
        if (source[i] === quote) i++
        return emit({ type: 'string', value })
    }
    const scanTemplate = () => {
        i++
        let chunk = ''
        while (i < source.length) {
            const ch = source[i]
            if (ch === '`') {
                i++
                if (chunk) emit({ type: 'template', value: chunk })
                return
            }
            if (ch === '\\' && i + 1 < source.length) {
                chunk += source[i + 1]
                i += 2
            } else if (ch === '$' && source[i + 1] === '{') {
                if (chunk) emit({ type: 'template', value: chunk })
                chunk = ''
                i += 2
                scanUntilClosingBrace()
            } else {
                chunk += ch
                i++
            }
        }
    }
    const scanRegex = () => {
        let end = i + 1
        let inClass = false
        while (end < source.length) {
            const ch = source[end]
            if (ch === '\n' || ch === '\r') return false
            if (ch === '\\') {
                end += 2
                continue
            }
            if (ch === '[') inClass = true
            else if (ch === ']' && inClass) inClass = false
            else if (ch === '/' && !inClass) {
                end++
                while (end < source.length && /[a-z]/i.test(source[end])) end++
                emit({ type: 'regex', value: source.slice(i, end) })
                i = end
                return true
            }
            end++
        }
        return false
    }
    const scanUntilClosingBrace = (stopOnTemplateBrace = true) => {
        let braceDepth = stopOnTemplateBrace ? 1 : 0
        while (i < source.length) {
            const ch = source[i]
            if (/\s/.test(ch)) {
                i++
            } else if (ch === '/' && source[i + 1] === '/') {
                const nl = source.indexOf('\n', i + 2)
                i = nl === -1 ? source.length : nl + 1
            } else if (ch === '/' && source[i + 1] === '*') {
                const close = source.indexOf('*/', i + 2)
                i = close === -1 ? source.length : close + 2
            } else if (ch === '\'' || ch === '"') {
                scanQuoted(ch)
            } else if (ch === '`') {
                scanTemplate()
            } else if (ch === '/' && canStartRegex(tokens.at(-1)) && scanRegex()) {
                // Emitted by scanRegex.
            } else if (/[A-Za-z_$]/.test(ch)) {
                let end = i + 1
                while (end < source.length && /[\w$]/.test(source[end])) end++
                emit({ type: 'id', value: source.slice(i, end) })
                i = end
            } else if (/\d/.test(ch) || (ch === '.' && /\d/.test(source[i + 1] ?? ''))) {
                let end = i + 1
                while (end < source.length && /[\w.]/.test(source[end])) end++
                emit({ type: 'number', value: source.slice(i, end) })
                i = end
            } else {
                const multi = multiPuncts.find((op) => source.startsWith(op, i))
                const value = multi ?? ch
                i += value.length
                if (stopOnTemplateBrace) {
                    if (value === '{') braceDepth++
                    else if (value === '}' && --braceDepth === 0) return
                }
                emit({ type: 'punct', value })
            }
        }
    }
    scanUntilClosingBrace(false)
    return tokens
}

export function fenceLoader(info) {
    return languages.get(info.trim().match(/^[\w-]+/)?.[0]?.toLowerCase())
}

export function* sections(text) {
    const headings = []
    const slugger = createSlugger()
    let block = null
    let at = 0
    for (const line of text.split('\n')) {
        const fence = /^\s*(`{3,}|~{3,})(.*)$/.exec(line)
        if (fence) {
            if (!block) block = fence[1]
            else if (fence[1][0] === block[0] && fence[1].length >= block.length && !fence[2].trim()) block = null
        } else if (!block) {
            const match = /^(#{1,6})\s+(.+?)\s*$/.exec(line)
            if (match) {
                const [, depth, title] = match
                const explicit = title.match(/\{#([\w-]+)\}\s*$/)
                const plain = title.replace(/\s+#+\s*$/, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/`([^`]*)`/g, '$1').trim()
                const slug = explicit?.[1] ?? slugger(plain)
                headings.push({ anchor: slug, depth: depth.length, start: at })
            }
        }
        at += line.length + 1
    }
    for (const [index, heading] of headings.entries()) {
        const next = headings.slice(index + 1).find(({ depth }) => depth <= heading.depth)
        yield { anchor: heading.anchor, text: text.slice(heading.start, next?.start ?? text.length) }
    }
}

export function anchorSection(text, anchor) {
    for (const section of sections(text)) {
        if (section.anchor === anchor) return section.text
    }
    const masked = maskFencedAndInlineCode(text)
    // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp - anchor comes from the repo's own docs contract and goes through escapeRegExp, so it matches literally; this only runs in the docs check.
    const explicit = new RegExp(`<[^>]+\\bid\\s*=\\s*["']${escapeRegExp(anchor)}["'][^>]*>`, 'i').exec(masked)
    if (!explicit) return null
    const after = explicit.index + explicit[0].length
    const nextHeading = /^#{1,6}\s+/m.exec(masked.slice(after))
    return text.slice(explicit.index, nextHeading ? after + nextHeading.index : text.length)
}

export function mentions(text, value) {
    // The docs must present the symbol as code, not happen to use the same word in prose.
    const left = value === 'init' ? '[\\w:/-]' : '[\\w.:/-]'
    // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp - value is a symbol name from the repo's own public surface and goes through escapeRegExp, so it matches literally; this only runs in the docs check.
    const token = new RegExp(`(?<!${left})${escapeRegExp(value)}(?![\\w.:/-])`)
    let block = null
    const body = []
    for (const line of text.split('\n')) {
        const fence = /^\s*(`{3,}|~{3,})(.*)$/.exec(line)
        if (fence) {
            if (!block) {
                block = fence[1]
                body.length = 0
            } else if (fence[1][0] === block[0] && fence[1].length >= block.length && !fence[2].trim()) {
                if (token.test(body.join('\n'))) return true
                block = null
                body.length = 0
            }
        } else if (block) {
            body.push(line)
        } else {
            for (const [, code] of line.matchAll(/`+([^`]+)`+/g)) {
                if (token.test(code.trim())) return true
            }
        }
    }
    if (block && token.test(body.join('\n'))) return true
    return false
}

export function topLevelDeclarations(code) {
    const tokens = jsTokens(code)
    const declared = new Set()
    let brace = 0
    let paren = 0
    let bracket = 0
    for (let i = 0; i < tokens.length; i++) {
        const tok = tokens[i]
        if (tok.type === 'punct') {
            if (tok.value === '{') brace++
            else if (tok.value === '}') brace = Math.max(0, brace - 1)
            else if (tok.value === '(') paren++
            else if (tok.value === ')') paren = Math.max(0, paren - 1)
            else if (tok.value === '[') bracket++
            else if (tok.value === ']') bracket = Math.max(0, bracket - 1)
            continue
        }
        if (brace || paren || bracket || tok.type !== 'id') continue
        const prev = tokens[i - 1]
        if (prev?.type === 'punct' && (prev.value === '.' || prev.value === '?.')) continue
        if (tok.value === 'function') {
            let next = i + 1
            if (tokens[next]?.type === 'punct' && tokens[next].value === '*') next++
            if (tokens[next]?.type === 'id') declared.add(tokens[next].value)
        } else if (tok.value === 'const' || tok.value === 'let' || tok.value === 'var') {
            let dBrace = 0
            let dParen = 0
            let dBracket = 0
            let expectName = true
            for (let j = i + 1; j < tokens.length; j++) {
                const cur = tokens[j]
                if (cur.type === 'punct') {
                    if (cur.value === '{') dBrace++
                    else if (cur.value === '}') dBrace = Math.max(0, dBrace - 1)
                    else if (cur.value === '(') dParen++
                    else if (cur.value === ')') dParen = Math.max(0, dParen - 1)
                    else if (cur.value === '[') dBracket++
                    else if (cur.value === ']') dBracket = Math.max(0, dBracket - 1)
                    else if (cur.value === ';' && !dBrace && !dParen && !dBracket) {
                        i = j
                        break
                    } else if (cur.value === ',' && !dBrace && !dParen && !dBracket) {
                        expectName = true
                        continue
                    } else if (cur.value === '=' && !dBrace && !dParen && !dBracket) {
                        expectName = false
                    }
                    continue
                }
                if (expectName && !dBrace && !dParen && !dBracket && cur.type === 'id') {
                    declared.add(cur.value)
                    expectName = false
                }
            }
        }
    }
    return declared
}

export function validateTypeImports(raw, entrypoints) {
    const tokens = jsTokens(raw)
    for (let i = 0; i < tokens.length; i++) {
        const tok = tokens[i]
        if (tok.type !== 'id' || tok.value !== 'import') continue
        const prev = tokens[i - 1]
        if (prev?.type === 'punct' && (prev.value === '.' || prev.value === '?.')) continue
        const next = tokens[i + 1]
        if (!next || (next.type === 'punct' && (next.value === '(' || next.value === '.'))) continue
        if (next.type === 'string') {
            if ((next.value === 'catalyst-core' || next.value.startsWith('catalyst-core/')) && !entrypoints.has(next.value)) {
                throw new Error(`unpublished import "${next.value}"`)
            }
            continue
        }
        let depth = 0
        for (let j = i + 1; j < tokens.length; j++) {
            const cur = tokens[j]
            if (cur.type === 'punct') {
                if (cur.value === '{' || cur.value === '(') depth++
                else if (cur.value === '}' || cur.value === ')') depth = Math.max(0, depth - 1)
                else if (cur.value === ';' && !depth) break
            } else if (cur.type === 'id' && cur.value === 'from' && !depth) {
                const target = tokens[j + 1]
                if (target?.type === 'string' && (target.value === 'catalyst-core' || target.value.startsWith('catalyst-core/'))) {
                    if (!entrypoints.has(target.value)) throw new Error(`unpublished import "${target.value}"`)
                }
                break
            } else if (cur.type === 'id' && cur.value === 'import' && !depth) {
                break
            }
        }
    }
}

export function validateImports(code, entrypoints, exportsByEntry) {
    const tokens = jsTokens(code)
    for (const match of code.matchAll(/\b(?:import\s*(?:([^;]*?)\s+from\s*)?|import\s*\(\s*|require\s*\(\s*)["'](catalyst-core(?:\/[^"']*)?)["']/g)) {
        const [, bindings, target] = match
        if (!entrypoints.has(target)) throw new Error(`unpublished import "${target}"`)
        if (!bindings || /^type\s/.test(bindings.trim())) continue
        const exposed = exportsByEntry.get(target) ?? new Set()
        if (/^\s*[\w$]+(?:\s*,|\s*$)/.test(bindings) && !exposed.has('default')) {
            throw new Error(`missing default export from "${target}"`)
        }
        for (const [, fields] of bindings.matchAll(/\{([^}]+)\}/g)) {
            for (const field of fields.split(',')) {
                const value = field.trim()
                if (!value || /^type\s/.test(value)) continue
                const name = value.split(/\s+as\s+/)[0]
                if (!exposed.has(name)) throw new Error(`unknown import "${name}" from "${target}"`)
            }
        }
        const namespace = /\*\s+as\s+([\w$]+)/.exec(bindings)?.[1]
        if (namespace) {
            const assertMember = (member) => {
                if (!exposed.has(member)) throw new Error(`unknown namespace member "${namespace}.${member}" from "${target}"`)
            }
            for (let i = 0; i < tokens.length; i++) {
                const tok = tokens[i]
                const prev = tokens[i - 1]
                const afterMember = prev?.type === 'punct' && (prev.value === '.' || prev.value === '?.')
                if (tok.type === 'id' && tok.value === namespace && !afterMember) {
                    const t1 = tokens[i + 1]
                    const t2 = tokens[i + 2]
                    const t3 = tokens[i + 3]
                    const t4 = tokens[i + 4]
                    if (t1?.type === 'punct' && (t1.value === '.' || t1.value === '?.') && t2?.type === 'id') {
                        assertMember(t2.value)
                    } else if (t1?.type === 'punct' && t1.value === '[' && t2?.type === 'string' && t3?.type === 'punct' && t3.value === ']') {
                        assertMember(t2.value)
                    } else if (t1?.type === 'punct' && t1.value === '?.' && t2?.type === 'punct' && t2.value === '[' && t3?.type === 'string' && t4?.type === 'punct' && t4.value === ']') {
                        assertMember(t3.value)
                    }
                }
                if (tok.type === 'punct' && tok.value === '}' && tokens[i + 1]?.type === 'punct' && tokens[i + 1].value === '='
                    && tokens[i + 2]?.type === 'id' && tokens[i + 2].value === namespace
                    && !(tokens[i + 3]?.type === 'punct' && ['.', '?.', '[', '('].includes(tokens[i + 3].value))) {
                    let depth = 1
                    let open = i - 1
                    while (open >= 0 && depth > 0) {
                        if (tokens[open].type === 'punct') {
                            if (tokens[open].value === '}') depth++
                            else if (tokens[open].value === '{') depth--
                        }
                        if (depth > 0) open--
                    }
                    if (open >= 0) {
                        let innerBrace = 0
                        let innerBracket = 0
                        let innerParen = 0
                        let atFieldStart = true
                        for (let j = open + 1; j < i; j++) {
                            const cur = tokens[j]
                            if (cur.type === 'punct') {
                                if (cur.value === '{') innerBrace++
                                else if (cur.value === '}') innerBrace = Math.max(0, innerBrace - 1)
                                else if (cur.value === '[') innerBracket++
                                else if (cur.value === ']') innerBracket = Math.max(0, innerBracket - 1)
                                else if (cur.value === '(') innerParen++
                                else if (cur.value === ')') innerParen = Math.max(0, innerParen - 1)
                                else if (cur.value === ',' && !innerBrace && !innerBracket && !innerParen) {
                                    atFieldStart = true
                                    continue
                                }
                            }
                            if (atFieldStart && !innerBrace && !innerBracket && !innerParen) {
                                atFieldStart = false
                                if (cur.type === 'id' || cur.type === 'string') assertMember(cur.value)
                            }
                        }
                    }
                }
            }
        }
    }
}
