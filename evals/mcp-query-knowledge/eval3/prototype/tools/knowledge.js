"use strict"

const https = require("https")
const { findCatalystRoot } = require("../lib/helpers")

let _db

// Keywords that signal the LLM wants a complete/live list rather than a concept explanation.
// When a matched KB entry has github_files + query matches these, we auto-fetch from GitHub.
// Narrow on purpose: "page a list" or "add a new page" is not a request for a
// live source file.
const LIST_INTENT_PATTERNS =
    /\b(list\s+(all|every|of)|all\s+(the\s+)?(\w+\s+)?(hooks|apis|exports|commands|options)|enumerate|full\s+list|complete\s+list|latest\s+source|(what|which|any)\s+hooks|what.*available|show.*all)\b/i

function init(db) {
    _db = db

    // Migrate: add github_files column if missing (existing DBs)
    const cols = _db
        .prepare(`PRAGMA table_info(framework_knowledge)`)
        .all()
        .map((c) => c.name)
    if (!cols.includes("github_files")) {
        _db.exec(`ALTER TABLE framework_knowledge ADD COLUMN github_files TEXT`)
    }
    // Drop always_fetch_github if it exists (replaced by intent detection)
    // SQLite can't DROP COLUMN before 3.35 — just leave it, it's ignored

    // An index built before the porter tokenizer (so "params" did not match
    // "param") is rebuilt once.
    const fts = _db.prepare(`SELECT sql FROM sqlite_master WHERE name = 'fk_fts'`).get()
    if (fts && !/porter/.test(fts.sql)) _db.exec(`DROP TABLE fk_fts`)

    // Create FTS5 virtual table if not exists (standalone, not external-content)
    _db.exec(`
    CREATE VIRTUAL TABLE IF NOT EXISTS fk_fts USING fts5(
      title, content, tags, section,
      tokenize='porter unicode61 remove_diacritics 1'
    );
  `)

    // Populate FTS index if empty
    const count = _db.prepare(`SELECT count(*) as c FROM fk_fts`).get().c
    if (count === 0) {
        _db.exec(
            `INSERT INTO fk_fts(rowid, title, content, tags, section) SELECT id, title, content, COALESCE(tags,''), section FROM framework_knowledge`
        )
    }
}

function fetchRaw(url) {
    return new Promise((resolve, reject) => {
        https
            .get(url, { headers: { "User-Agent": "catalyst-mcp/1.0" } }, (res) => {
                if (res.statusCode === 404) return resolve(null)
                if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`))
                const chunks = []
                res.on("data", (c) => chunks.push(c))
                res.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")))
            })
            .on("error", reject)
    })
}

// Only allow known tag shapes or "main" — guards against a tampered/malformed
// installed version string being interpolated into the GitHub fetch URL.
// Covers all observed formats:
//   v0.1.0, v0.1.0-canary.8, v0.0.3-canary-18, v0.1.0-beta.2
function sanitizeGithubTag(version) {
    if (!version) return "main"
    return /^v\d+\.\d+\.\d+(-[a-zA-Z0-9]+([.-]\d+)?)?$/.test(version) ? version : "main"
}

// Fetch first available file — used for KB-miss GitHub fallback
async function fetchFromGithub(files, installedVersion) {
    if (!files || files.length === 0) return null

    const tag = sanitizeGithubTag(installedVersion)
    const base = `https://raw.githubusercontent.com/tata1mg/catalyst-core/${tag}`

    for (const file of files) {
        try {
            const content = await fetchRaw(`${base}/${file}`)
            if (content) return { file, tag, content: content.slice(0, 8000) }
        } catch (_err) {
            // Ignore missing/unreachable files and continue to the next candidate.
        }
    }

    // Retry with main if versioned tag failed
    if (tag !== "main") {
        for (const file of files) {
            try {
                const content = await fetchRaw(
                    `https://raw.githubusercontent.com/tata1mg/catalyst-core/main/${file}`
                )
                if (content) return { file, tag: "main", content: content.slice(0, 8000) }
            } catch (_err) {
                // Ignore missing/unreachable files and continue to the next candidate.
            }
        }
    }

    return null
}

// Words that say nothing about which entry answers the question.
const STOPWORDS = new Set(
    (
        "a an the and or but if of to in on at by for from into onto with without about as is are was were be been " +
        "being do does did doing done how what when where which who why whom whose can could should would will shall " +
        "may might must i me my we our you your it its this that these those there here then than so not no yes " +
        "use using used make making get getting add adding set setting want need needs way ways like just also " +
        "catalyst please help tell show explain work works working"
    ).split(" ")
)

// Upgrade and migration notes (section version_migration) describe older
// releases. They are returned only for a question about upgrading, so a
// normal answer never mixes old and current behaviour.
const UPGRADE_INTENT =
    /\b(upgrad\w*|migrat\w*|bump\w*|breaking|changelog|what changed|release notes?|legacy|webpack|0\.[23](\.\w+)?)\b/i

function isUpgradeQuestion(query, keywords) {
    return UPGRADE_INTENT.test([query, ...(keywords || [])].join(" "))
}

// FTS5 query: the question's own words plus the caller's keywords, each quoted
// (so they are literals) and ORed. Keywords keep their spaces as phrases.
function buildFtsQuery(query, keywords) {
    const words = String(query || "")
        .split(/[^a-zA-Z0-9_]+/)
        .filter((w) => w.length > 1 && !STOPWORDS.has(w.toLowerCase()))
    const versions = String(query || "").match(/\d+\.\d+(?:\.\w+)?/g) || [] // "0.3" -> phrase "0 3"
    const terms = [...(keywords || []), ...versions, ...words]
        .map((k) =>
            String(k)
                .replace(/[^a-zA-Z0-9 _-]/g, " ")
                .replace(/\s+/g, " ")
                .trim()
        )
        .filter((k) => k.length > 1)
    const unique = [...new Set(terms.map((t) => t.toLowerCase()))]
    return unique.map((t) => `"${t}"`).join(" OR ")
}

function stripGithubFiles(rows) {
    return rows.map((row) => {
        const sanitizedRow = { ...row }
        delete sanitizedRow.github_files
        return sanitizedRow
    })
}

// Narrow down which github_file to fetch based on query keywords.
// Avoids fetching all files when query is clearly about one specific hook/file.
function narrowGithubFile(files, query) {
    if (!files || files.length <= 1) return files
    const q = query.toLowerCase()
    // If query mentions a specific file hint, prefer that file
    for (const file of files) {
        const basename = file.split("/").pop().replace(/\.js$/, "").toLowerCase()
        if (q.includes(basename)) return [file]
    }
    // Default: return all (caller fetches first available)
    return files
}

async function handle_query_knowledge({ query, keywords, section, github_files } = {}) {
    if (!query) return { error: "query is required." }

    // ── FTS5 search ────────────────────────────────────────────────────────────
    const ftsQuery = buildFtsQuery(query, keywords)
    const includeUpgradeNotes = section === "version_migration" || isUpgradeQuestion(query, keywords)

    let rows = []
    if (ftsQuery) {
        try {
            // Join back to framework_knowledge to get github_files. A match in the
            // title or tags counts for more than one in the body.
            const sql = `SELECT fk.title, fk.content, fk.tags, fk.section, fk.github_files
         FROM fk_fts
         JOIN framework_knowledge fk ON fk_fts.rowid = fk.id
         WHERE fk_fts MATCH ?${section ? " AND fk_fts.section = ?" : ""}${
             includeUpgradeNotes ? "" : " AND fk.section != 'version_migration'"
         }
         ORDER BY bm25(fk_fts, 8.0, 1.0, 4.0, 1.0) LIMIT 6`
            rows = section ? _db.prepare(sql).all(ftsQuery, section) : _db.prepare(sql).all(ftsQuery)
        } catch (_err) {
            // FTS syntax error — fall through to github
        }
    }

    if (rows.length > 0) {
        // Find first matched entry that has github_files attached
        const entryWithFiles = rows.find((r) => r.github_files)
        const parsedFiles = entryWithFiles ? JSON.parse(entryWithFiles.github_files) : null

        // ── Intent detection: does the query want a live/complete list? ──────────
        const isListIntent = LIST_INTENT_PATTERNS.test(query)

        if (isListIntent && parsedFiles) {
            let installedVersion = null
            try {
                const root = findCatalystRoot()
                installedVersion = root ? root.installedVersion : null
            } catch (_err) {
                // Installed version lookup is best effort.
            }

            // Narrow to the most relevant file based on query keywords
            const targetFiles = narrowGithubFile(parsedFiles, query)
            const github = await fetchFromGithub(targetFiles, installedVersion)

            return {
                query,
                source: "knowledge_base+github",
                results: stripGithubFiles(rows),
                github_file: github ? github.file : null,
                github_tag: github ? github.tag : null,
                github_content: github ? github.content : null,
                installed_version: installedVersion,
                note: `${rows.length} KB entries matched. List intent detected — fetched latest source${github ? ` (${github.file}@${github.tag})` : " (GitHub fetch failed)"}.`,
            }
        }

        // ── Standard KB hit: return results + hint about live source files ───────
        return {
            query,
            source: "knowledge_base",
            results: stripGithubFiles(rows),
            live_source_files: parsedFiles || null, // LLM can re-query with these if it needs fresher data
            note: `${rows.length} entries matched from local knowledge base.${parsedFiles ? " Pass live_source_files as github_files in a follow-up query_knowledge call if you need the latest source." : ""}`,
        }
    }

    // ── GitHub fallback (KB miss) ──────────────────────────────────────────────
    let installedVersion = null
    try {
        const root = findCatalystRoot()
        installedVersion = root ? root.installedVersion : null
    } catch (_err) {
        // Installed version lookup is best effort.
    }

    const github = await fetchFromGithub(github_files || [], installedVersion)

    if (github) {
        return {
            query,
            source: "github",
            github_file: github.file,
            github_tag: github.tag,
            installed_version: installedVersion,
            content: github.content,
            note: `No KB match. Fetched source file '${github.file}' from catalyst-core@${github.tag} on GitHub.`,
        }
    }

    // ── Hard miss ──────────────────────────────────────────────────────────────
    return {
        query,
        source: "none",
        results: [],
        llm_instruction:
            "No match found in the knowledge base and no source file was provided for GitHub fallback. DO NOT search node_modules, dist, or the filesystem. Tell the user this topic is not fully covered in the knowledge base yet, and suggest they check the catalyst-core source directly at node_modules/catalyst-core/src/.",
        note: `No KB match for "${query}". If you know the relevant source file path, retry with github_files: ["src/path/to/file.js"].`,
    }
}


// Eval-only prototype. Runtime source above is untouched.
function createEvalRanker(db) {
    const sql = (allowUpgrade, section) => db.prepare(`
        SELECT fk.id, fk.title, bm25(fk_fts, 8.0, 1.0, 4.0, 1.0) AS native_score
        FROM fk_fts JOIN framework_knowledge fk ON fk_fts.rowid = fk.id
        WHERE fk_fts MATCH ?${section ? " AND fk.section = ?" : ""}${allowUpgrade ? "" : " AND fk.section != 'version_migration'"}
        ORDER BY bm25(fk_fts, 8.0, 1.0, 4.0, 1.0) LIMIT 10
    `)
    const statements = [[sql(false,false),sql(false,true)],[sql(true,false),sql(true,true)]]
    const termPresent = db.prepare("SELECT 1 FROM fk_fts WHERE rowid = ? AND fk_fts MATCH ?")
    return function rank(args, retainCatalyst = false) {
        let expression = buildFtsQuery(args.query, args.keywords)
        if (retainCatalyst && !expression && /\bcatalyst\b/i.test(args.query)) {
            expression = '"catalyst"'
        }
        const allowUpgrade = args.section === "version_migration" || isUpgradeQuestion(args.query, args.keywords)
        const parameters = args.section ? [expression,args.section] : [expression]
        const hits = expression ? statements[Number(allowUpgrade)][Number(Boolean(args.section))].all(...parameters) : []
        if (!hits.length) return { rows: [], bm25: 0, matchedTerms: 0, margin: 0 }
        const topSix = hits.slice(0, 6)
        const scores = topSix.map(row => -row.native_score)
        const middle = Math.floor(scores.length / 2)
        const median = scores.length % 2 ? scores[middle] : (scores[middle-1]+scores[middle])/2
        const literalTerms = expression.match(/"[^"]+"/g) || []
        const matchedTerms = literalTerms.reduce((n,term)=>n+Number(Boolean(termPresent.get(hits[0].id,term))),0)
        return { rows: hits.map(row=>row.title), bm25: scores[0], matchedTerms, margin: scores[0]-median }
    }
}

function acceptEvalResult(candidate, feature, cut) {
    return candidate.rows.length > 0 && candidate[feature] > cut
}

module.exports = { init, handle_query_knowledge, isUpgradeQuestion, createEvalRanker, acceptEvalResult }

