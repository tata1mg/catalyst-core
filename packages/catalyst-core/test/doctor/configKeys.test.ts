import { describe, it, expect } from "vitest"
import { readdirSync, readFileSync } from "fs"
import path from "path"
import { fileURLToPath } from "url"
import { CONFIG_KEYS } from "../../src/doctor/checks/config.js"

const SRC = fileURLToPath(new URL("../../src", import.meta.url))

// Names catalyst-core reads from process.env that the CLI, the shell or the
// host sets, never config.json.
const ENV_ONLY = [
    "AI_PUBLIC_CONFIG",
    "APPLICATION",
    "APP_MOUNT_PATH",
    "CATALYST_DEBUG",
    "CATALYST_DEV_ALLOWED_HOSTS",
    "CATALYST_NO_HMR",
    "CATALYST_OUTPUT_MODE",
    "CATALYST_STARTED_AT",
    "CATALYST_VITE_CACHE_ID",
    "CATALYST_WRAPPED",
    "CI",
    "HOME",
    "NODE_ENV",
    "NO_COLOR",
    "PWD",
    "filterKeys",
    "src_path",
]

const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const file = path.join(dir, entry.name)
        if (entry.isDirectory()) return sources(file)
        return /\.(c|m)?(j|t)sx?$/.test(entry.name) ? [file] : []
    })

// Every name read as process.env.X, process.env["X"], `const { X } =
// process.env`, or config.X from the parsed config.json.
function keysReadBySource() {
    const keys = new Set<string>()
    for (const file of sources(SRC)) {
        const code = readFileSync(file, "utf8")
            .replace(/\/\*[\s\S]*?\*\//g, "")
            .replace(/(^|\s)\/\/.*$/gm, "$1")
        for (const m of code.matchAll(/process\.env(?:\.(\w+)|\[["'](\w+)["']\])/g)) keys.add(m[1] ?? m[2])
        for (const m of code.matchAll(/\{([^{}]*)\}\s*=\s*process\.env\b/g)) {
            for (const part of m[1].split(",")) if (part.trim()) keys.add(part.trim().split(/[\s:=]/)[0])
        }
        for (const m of code.matchAll(/\b(?:config|appConfig|configJSON)\??\.([A-Z][A-Z0-9_]+)\b/g))
            keys.add(m[1])
    }
    return [...keys].sort()
}

describe("CONFIG_KEYS", () => {
    it("lists every config.json key catalyst-core reads", () => {
        expect(keysReadBySource()).toEqual([...CONFIG_KEYS, ...ENV_ONLY].sort())
    })
})
