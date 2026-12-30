import { mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, existsSync } from "fs"
import path from "path"
import { fileURLToPath, pathToFileURL } from "url"
import { ERROR_DEFINITIONS } from "./registry.js"

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

// packages/catalyst-core/src/errors -> repo root /errors
const DEFAULT_ERRORS_DIR = path.resolve(__dirname, "../../../../errors")

function renderMarkdown(code, def) {
    return `# ${code}

**Category:** ${def.category}

## Message

${def.defaultMessage}

## Details

${def.defaultDetails}

## Suggested action

${def.suggestedAction}
`
}

function clearGeneratedCategoryDirs(errorsDir) {
    if (!existsSync(errorsDir)) return
    const categories = new Set(Object.values(ERROR_DEFINITIONS).map((d) => d.category))
    for (const category of categories) {
        const dir = path.join(errorsDir, category)
        if (existsSync(dir)) {
            for (const file of readdirSync(dir)) {
                if (file.endsWith(".md")) rmSync(path.join(dir, file))
            }
        }
    }
}

// Other packages (e.g. create-catalyst-app) own their own categories and
// merge their entries into this same index.json. Only clear/overwrite keys
// for categories this registry itself defines, so a regen here never wipes
// entries owned by another package's generator.
function readExistingIndex(indexPath) {
    if (!existsSync(indexPath)) return {}
    try {
        return JSON.parse(readFileSync(indexPath, "utf8"))
    } catch {
        return {}
    }
}

// Keys stay where they already are, so regenerating changes only the entries
// that changed. Deleting this package's keys and adding them back moved them
// to the end, and each of the two generators that share index.json then
// reordered the other's entries on every run. A new code goes after the last
// entry of its category.
function mergeIndex(existing, owned, ownedCategories) {
    const entries = Object.entries(existing)
        .filter(([code, entry]) => !ownedCategories.has(entry.category) || owned[code])
        .map(([code, entry]) => [code, owned[code] || entry])
    for (const [code, entry] of Object.entries(owned)) {
        if (entries.some(([existingCode]) => existingCode === code)) continue
        let last = -1
        entries.forEach(([, other], i) => {
            if (other.category === entry.category) last = i
        })
        entries.splice(last === -1 ? entries.length : last + 1, 0, [code, entry])
    }
    return Object.fromEntries(entries)
}

/**
 * Regenerate errors/**\/*.md + errors/index.json from ERROR_DEFINITIONS.
 *
 * `errorsDir` defaults to the real repo-root errors/ dir (the CLI/prepublish
 * use case) but can be overridden — e.g. by the docs-drift contract test
 * (see test/errors/docsDrift.test.js), which regenerates into a temp dir and
 * diffs against the committed output rather than mutating it.
 */
export function generateDocs(errorsDir = DEFAULT_ERRORS_DIR) {
    const indexPath = path.join(errorsDir, "index.json")

    clearGeneratedCategoryDirs(errorsDir)

    const ownedCategories = new Set(Object.values(ERROR_DEFINITIONS).map((d) => d.category))
    const owned = {}

    for (const [code, def] of Object.entries(ERROR_DEFINITIONS)) {
        const dir = path.join(errorsDir, def.category)
        mkdirSync(dir, { recursive: true })
        const filePath = path.join(dir, `${code}.md`)
        writeFileSync(filePath, renderMarkdown(code, def))

        owned[code] = {
            category: def.category,
            message: def.defaultMessage,
            details: def.defaultDetails,
            suggestedAction: def.suggestedAction,
            docUrl: `https://github.com/tata1mg/catalyst-core/blob/main/errors/${def.category}/${code}.md`,
        }
    }

    const index = mergeIndex(readExistingIndex(indexPath), owned, ownedCategories)
    mkdirSync(errorsDir, { recursive: true })
    writeFileSync(indexPath, `${JSON.stringify(index, null, 4)}\n`)

    return { count: Object.keys(ERROR_DEFINITIONS).length, errorsDir }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    const { count, errorsDir } = generateDocs()
    console.log(`Generated ${count} error doc(s) + index.json in ${errorsDir}`)
}
