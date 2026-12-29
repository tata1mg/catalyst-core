"use strict"

const {
    DROP_CONSOLE,
    DROP_DEBUGGER,
    LEGAL_COMMENTS,
    BANNER,
    FOOTER,
    MANUAL_CHUNKS,
    OPTIMIZE_DEPS,
} = require("./viteMigrationHints.js")

const INFO_MARKERS = new Set(["getModuleInfo", "moduleParsed", "ModuleInfo"])
const CONFIG_MARKERS = new Set([
    "rollupOptions",
    "rolldownOptions",
    "optimizeDeps",
    "configResolved",
    "renderChunk",
    "generateBundle",
    "transformIndexHtml",
])
const CONFIG_OPTIONS = /\b(?:esbuild|esbuildOptions|manualChunks|legalComments)\b/
const WORD = /^(?:[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*)$/u
const TOKEN =
    /\/\/[^\r\n\u2028\u2029]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\\r\n])*"|'(?:\\[\s\S]|[^'\\\r\n])*'|`(?:\\[\s\S]|[^`\\])*`|[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*|\?\.|=>|===?|[^\s]/gu
const REGEX_LITERAL = /\/(?:\\[^\r\n]|\[(?:\\[^\r\n]|[^\]\\\r\n])*\]|[^/\\[\r\n])+\/[a-z]*/y
const BEFORE_REGEX = new Set([undefined, "(", "[", "{", "=", ",", ":", "!", "return", "=>"])
const GROUP_END = new Map([
    ["(", ")"],
    ["[", "]"],
    ["{", "}"],
])

// This is a token heuristic, not a JS parser. Keep original offsets, ignore
// comments/literals, and skip nested groups when looking for direct keys.
function tokenize(source) {
    const tokens = []
    const groups = []
    const next = new RegExp(TOKEN.source, TOKEN.flags)
    for (let match; (match = next.exec(source));) {
        let [text] = match
        if (text.startsWith("//") || text.startsWith("/*")) continue
        if (text === "/" && BEFORE_REGEX.has(tokens.at(-1)?.text)) {
            REGEX_LITERAL.lastIndex = match.index
            const literal = REGEX_LITERAL.exec(source)
            if (literal) {
                text = literal[0]
                next.lastIndex = REGEX_LITERAL.lastIndex
            }
        }
        const token = { text, offset: match.index }
        if (GROUP_END.has(text)) {
            groups.push(tokens.length)
        } else if (GROUP_END.get(tokens[groups.at(-1)]?.text) === text) {
            const open = groups.pop()
            tokens[open].pair = tokens.length
            token.pair = open
        }
        tokens.push(token)
    }
    return tokens
}

const keyName = (text) => (/^["']/.test(text) ? text.slice(1, -1) : text)
const isDot = (text) => text === "." || text === "?."
const startsProperty = (at, i) => at(i - 1) === "{" || at(i - 1) === ","
const isKey = (at, i) => startsProperty(at, i) && at(i + 1) === ":"

function isConfigHook(tokens, at, i) {
    if (keyName(at(i)) !== "config") return false
    if (isKey(at, i)) return true
    // Check for a method body so an ordinary config() call isn't a marker.
    const params = tokens[i + 1]
    return (
        params?.text === "(" &&
        params.pair != null &&
        at(params.pair + 1) === "{" &&
        startsProperty(at, at(i - 1) === "async" ? i - 1 : i)
    )
}

function* objectKeys(tokens, open) {
    if (tokens[open]?.text !== "{") return
    for (let i = open + 1; i < tokens[open].pair; i++) {
        const { text, pair } = tokens[i]
        const name = keyName(text)
        if (WORD.test(name) && (i === open + 1 || tokens[i - 1].text === ",")) yield [name, i]
        if (pair > i) i = pair
    }
}

function moduleInfoFindings(tokens, at, report) {
    const infoNames = new Set(["info", "moduleInfo"])
    const infoCall = (i) =>
        at(i) === "getModuleInfo" && (at(i + 1) === "(" || (at(i + 1) === "?." && at(i + 2) === "("))
    const moduleParsedArgs = (i) => {
        if (at(i) !== "(") return false
        let hook = i - 1
        if (at(hook) === "function") hook--
        if (at(hook) === "async") hook--
        if (at(hook) === ":") hook--
        return (
            keyName(at(hook)) === "moduleParsed" ||
            (at(hook) === "handler" &&
                at(hook - 1) === "{" &&
                at(hook - 2) === ":" &&
                keyName(at(hook - 3)) === "moduleParsed")
        )
    }
    function memberStart(i) {
        while (isDot(at(i - 1)) && WORD.test(at(i - 2))) i -= 2
        return i
    }
    for (const [i, token] of tokens.entries()) {
        if (infoCall(i)) {
            const start = memberStart(i)
            if (at(start - 1) === "=" && WORD.test(at(start - 2))) infoNames.add(at(start - 2))
        }
        if (token.text === "ModuleInfo" && at(i - 1) === ":" && WORD.test(at(i - 2))) {
            infoNames.add(at(i - 2))
        }
        if (moduleParsedArgs(i) && WORD.test(at(i + 1))) infoNames.add(at(i + 1))
        if (keyName(token.text) === "moduleParsed" && at(i + 1) === ":" && at(i + 3) === "=>") {
            infoNames.add(at(i + 2))
        }
    }
    const found = (index) =>
        report(
            "module-info-ast",
            "error",
            tokens[index].offset,
            'Vite 8 throws "UNSUPPORTED: ModuleInfo#ast" when this property is read.',
            "Use this.parse(code) in a transform hook; it works on Vite 6 and Vite 8."
        )
    for (const [i, token] of tokens.entries()) {
        if (token.text === "ast" && isDot(at(i - 1)) && at(i + 1) !== "=") {
            const receiver = tokens[i - 2]
            const call = receiver?.text === ")" ? receiver.pair : undefined
            if (
                infoNames.has(receiver?.text) ||
                (call != null && infoCall(call - (at(call - 1) === "?." ? 2 : 1)))
            ) {
                found(i)
            }
        }
        if (token.text !== "{" || token.pair == null) continue
        const after = token.pair + 1
        let rhs = after + 1
        while (WORD.test(at(rhs)) && isDot(at(rhs + 1)) && WORD.test(at(rhs + 2))) rhs += 2
        if (
            moduleParsedArgs(i - 1) ||
            (at(after) === ":" && at(after + 1) === "ModuleInfo") ||
            (at(after) === "=" && (infoNames.has(at(rhs)) || infoCall(rhs)))
        ) {
            for (const [name, key] of objectKeys(tokens, i)) {
                if (name === "ast") found(key)
            }
        }
    }
}

const ESBUILD_OPTIONS = new Map([
    ["legalComments", ["esbuild.legalComments is not applied on Vite 8.", LEGAL_COMMENTS]],
    ["banner", ["esbuild.banner is deprecated on Vite 8.", BANNER]],
    ["footer", ["esbuild.footer is deprecated on Vite 8.", FOOTER]],
])

function configFindings(tokens, at, report) {
    const found = (i, message, fix, severity = "warning") =>
        report("vite-config-option", severity, tokens[i].offset, message, fix)
    const optimizeDeps = (i) =>
        found(i, "optimizeDeps.esbuildOptions is deprecated on Vite 8.", OPTIMIZE_DEPS)
    const outputComments = (i) =>
        found(
            i,
            "output.legalComments is deprecated; Vite 8's comments.legal takes precedence.",
            LEGAL_COMMENTS
        )

    for (const [i, token] of tokens.entries()) {
        const name = keyName(token.text)
        const property = isKey(at, i)
        const assignment = isDot(at(i - 1)) && at(i + 1) === "="
        const value = i + 2
        if (name === "esbuild" && (property || assignment)) {
            // Only inspect literal option objects; don't follow a variable in esbuild: opts.
            for (const [key, index] of objectKeys(tokens, value)) {
                if (key === "drop") {
                    const drop = tokens[index + 2]
                    const values =
                        drop?.text === "["
                            ? tokens.slice(index + 3, drop.pair).map(({ text }) => keyName(text))
                            : []
                    const onlyConsole = values.includes("console") && !values.includes("debugger")
                    const onlyDebugger = values.includes("debugger") && !values.includes("console")
                    found(
                        index,
                        "esbuild.drop is not applied on Vite 8.",
                        onlyConsole
                            ? DROP_CONSOLE
                            : onlyDebugger
                              ? DROP_DEBUGGER
                              : `${DROP_CONSOLE} ${DROP_DEBUGGER}`
                    )
                } else if (ESBUILD_OPTIONS.has(key)) {
                    found(index, ...ESBUILD_OPTIONS.get(key))
                }
            }
        } else if (
            name === "manualChunks" &&
            (property || assignment || ((at(i - 1) === "{" || at(i - 1) === ",") && at(i + 1) === "("))
        ) {
            let rhs = value
            while (at(rhs) === "(" && at(tokens[rhs].pair + 1) !== "=>") rhs++
            const object = (property || assignment) && at(rhs) === "{"
            found(
                i,
                object
                    ? "Rolldown does not support object-form manualChunks on Vite 8."
                    : "Vite 8 ignores function-form manualChunks in Catalyst's client build because codeSplitting is set.",
                MANUAL_CHUNKS,
                object ? "error" : "warning"
            )
        } else if (name === "optimizeDeps" && (property || assignment)) {
            for (const [key, index] of objectKeys(tokens, value)) {
                if (key === "esbuildOptions") optimizeDeps(index)
            }
        } else if (name === "output" && (property || assignment)) {
            const outputOptions = (open) => {
                for (const [key, index] of objectKeys(tokens, open)) {
                    if (key === "legalComments") outputComments(index)
                }
            }
            if (at(value) === "[") {
                for (let entry = value + 1; entry < tokens[value].pair; entry++) {
                    outputOptions(entry)
                    if (tokens[entry].pair > entry) entry = tokens[entry].pair
                }
            } else outputOptions(value)
        } else if (isDot(at(i - 1))) {
            if (at(i - 2) === "optimizeDeps" && name === "esbuildOptions") optimizeDeps(i)
            if (at(i - 2) === "output" && name === "legalComments") outputComments(i)
        }
    }
}

function inspectMigrationPatterns(source, hasEsbuild, report) {
    const checkConfig = CONFIG_OPTIONS.test(source)
    if (!checkConfig && !/\b(?:transformWithEsbuild|getModuleInfo|moduleParsed|ModuleInfo)\b/.test(source))
        return
    const tokens = tokenize(source)
    const at = (i) => tokens[i]?.text ?? ""
    for (const token of tokens) {
        if (token.text === "transformWithEsbuild") {
            report(
                "transform-with-esbuild",
                hasEsbuild ? "warning" : "error",
                token.offset,
                hasEsbuild
                    ? "transformWithEsbuild is deprecated on Vite 8; esbuild is resolvable for this app."
                    : "transformWithEsbuild cannot run on Vite 8 unless Vite can resolve esbuild; it is not resolvable here.",
                'Use transformWithOxc. For both majors, branch on import { version } from "vite" and use import * as vite; a named import of transformWithOxc fails on Vite 6.'
            )
        }
    }
    if (tokens.some(({ text }) => INFO_MARKERS.has(text))) moduleInfoFindings(tokens, at, report)
    // esbuild alone is not a marker. Catalyst builds with its own Vite config
    // and reads only clientPlugins, ssrPlugins and devServer from buildConfig.js,
    // so a top-level esbuild key there (or any object with one) is never applied
    // on Vite 6 either. Options reach the build through a plugin's config hook,
    // which is a marker.
    if (
        checkConfig &&
        tokens.some(
            ({ text }, i) =>
                CONFIG_MARKERS.has(text) ||
                (isKey(at, i) && (keyName(text) === "enforce" || CONFIG_MARKERS.has(keyName(text)))) ||
                isConfigHook(tokens, at, i)
        )
    ) {
        configFindings(tokens, at, report)
    }
}

module.exports = { inspectMigrationPatterns }
