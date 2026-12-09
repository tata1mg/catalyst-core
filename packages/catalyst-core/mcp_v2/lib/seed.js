"use strict"

const fs = require("fs")
const crypto = require("crypto")

/**
 * Re-seed framework_knowledge (source='static') and known_errors from knowledge-base.json.
 * known_errors entries go to both tables, so query_knowledge can find them too.
 * Caller is responsible for rebuilding fk_fts afterwards (via knowledge.init).
 *
 * @param {ReturnType<typeof import('./db').openDatabase>} db
 * @param {string} kbPath - absolute path to knowledge-base.json
 * @param {?{ dir: string, pkg: { name?: string }, version: string }} projectInfo
 *        When provided, also upserts the project_context row. Pass null at runtime sync
 *        when project_context is already populated.
 * @returns {{ knowledgeCount: number, errorCount: number }}
 */
function seedKnowledgeBase(db, kbPath, projectInfo = null) {
    const kbText = fs.readFileSync(kbPath, "utf8")
    const kb = JSON.parse(kbText)
    if (!Array.isArray(kb)) throw new Error("knowledge-base.json must be a JSON array")

    const deleteKnowledge = db.prepare(`DELETE FROM framework_knowledge WHERE source = 'static'`)
    const deleteErrors = db.prepare(`DELETE FROM known_errors`)

    const insertKnowledge = db.prepare(`
        INSERT INTO framework_knowledge (section, title, content, layer, source, tags, github_files)
        VALUES (@section, @title, @content, @layer, @source, @tags, @github_files)
    `)

    const insertError = db.prepare(`
        INSERT INTO known_errors (symptom, cause, fix, layer, tags)
        VALUES (@symptom, @cause, @fix, @layer, @tags)
    `)

    let knowledgeCount = 0
    let errorCount = 0

    const seedAll = db.transaction(() => {
        deleteKnowledge.run()
        deleteErrors.run()
        for (const entry of kb) {
            if (entry.section === "known_errors") {
                // known_errors entries encode symptom/cause/fix in content as:
                // "Symptom: ... Cause: ... Fix: ..."
                const content = entry.content || ""
                const symptomMatch =
                    content.match(/Symptom:\s*([\s\S]+?)\s*Cause:/i) ||
                    content.match(/Symptom:\s*([^.]+\.?)/i)
                const causeMatch =
                    content.match(/Cause:\s*([\s\S]+?)\s*Fix:/i) || content.match(/Cause:\s*([^.]+\.?)/i)
                const fixMatch = content.match(/Fix:\s*([\s\S]+)/i)
                insertError.run({
                    symptom: symptomMatch ? symptomMatch[1].trim() : entry.title,
                    cause: causeMatch ? causeMatch[1].trim() : "",
                    fix: fixMatch ? fixMatch[1].trim() : "",
                    layer: entry.layer,
                    tags: JSON.stringify(entry.tags || []),
                })
                errorCount++
            }
            insertKnowledge.run({
                section: entry.section,
                title: entry.title,
                content: entry.content,
                layer: entry.layer,
                source: "static",
                tags: JSON.stringify(entry.tags || []),
                github_files: entry.github_files ? JSON.stringify(entry.github_files) : null,
            })
            if (entry.section !== "known_errors") knowledgeCount++
        }
    })

    seedAll()
    db.exec(`CREATE TABLE IF NOT EXISTS kb_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`)
    db.prepare(`INSERT OR REPLACE INTO kb_meta (key, value) VALUES ('kb_hash', ?)`).run(kbHash(kbText))

    if (projectInfo) {
        db.prepare(
            `
            INSERT OR REPLACE INTO project_context (id, repo_path, package_name, catalyst_version, detected_at)
            VALUES (1, @repo_path, @package_name, @catalyst_version, datetime('now'))
        `
        ).run({
            repo_path: projectInfo.dir,
            package_name: projectInfo.pkg.name || "unknown",
            catalyst_version: projectInfo.version,
        })
    }

    return { knowledgeCount, errorCount }
}

function kbHash(text) {
    return crypto.createHash("sha256").update(text).digest("hex").slice(0, 16)
}

/**
 * True when knowledge-base.json changed since the DB was last seeded from it
 * (a package update, a git pull, or a DB seeded before the hash was kept).
 */
function isKnowledgeBaseStale(db, kbPath) {
    let text
    try {
        text = fs.readFileSync(kbPath, "utf8")
    } catch {
        return false
    }
    try {
        const row = db.prepare(`SELECT value FROM kb_meta WHERE key = 'kb_hash'`).get()
        return !row || row.value !== kbHash(text)
    } catch {
        return true // no kb_meta table yet
    }
}

module.exports = { seedKnowledgeBase, isKnowledgeBaseStale }
