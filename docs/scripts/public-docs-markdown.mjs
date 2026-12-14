const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const languages = new Map([
    ['js', 'jsx'], ['javascript', 'jsx'], ['mjs', 'jsx'], ['cjs', 'jsx'],
    ['jsx', 'jsx'], ['ts', 'tsx'], ['typescript', 'tsx'], ['tsx', 'tsx'], ['json', 'json'],
])

export function fenceLoader(info) {
    return languages.get(info.trim().match(/^[\w-]+/)?.[0]?.toLowerCase())
}

export function* sections(text) {
    const headings = []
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
                const slug = explicit?.[1] ?? title.toLowerCase()
                    .replace(/[^\p{L}\p{N}_ -]/gu, '').trim().replace(/ /g, '-')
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
    const explicit = new RegExp(`<[^>]+\\bid\\s*=\\s*["']${escapeRegExp(anchor)}["'][^>]*>`, 'i').exec(text)
    if (!explicit) return null
    const tail = text.slice(explicit.index + explicit[0].length)
    return explicit[0] + tail.split(/^#{1,6}\s+/m, 1)[0]
}

export function mentions(text, value) {
    // The docs must present the symbol as code, not happen to use the same word in prose.
    const left = value === 'init' ? '[\\w:/-]' : '[\\w.:/-]'
    const token = new RegExp(`(?<!${left})${escapeRegExp(value)}(?![\\w.:/-])`)
    for (const [, code] of text.matchAll(/`+([^`]+)`+/g)) {
        if (token.test(code.trim())) return true
    }
    return false
}

export function validateImports(code, entrypoints, exportsByEntry) {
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
            const members = new RegExp(`(?<![\\w$.])${escapeRegExp(namespace)}(?:\\??\\.([\\w$]+)|\\[["']([\\w$]+)["']\\])`, 'g')
            for (const [, dot, bracket] of code.matchAll(members)) {
                const member = dot ?? bracket
                if (!exposed.has(member)) throw new Error(`unknown namespace member "${namespace}.${member}" from "${target}"`)
            }
        }
    }
}
