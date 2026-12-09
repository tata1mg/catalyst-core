#!/usr/bin/env node
/**
 * Catalyst MCP v2 — setup.js
 * Run once: npx catalyst-mcp-setup (or node setup.js from mcp_v2/)
 *
 * Steps:
 * 1. Verify this is a valid catalyst-core project
 * 2. Create context.db, run schema.sql
 * 3. Seed framework_knowledge from knowledge-base.json (static rows)
 * 4. Seed known_errors from knowledge-base.json known_errors section
 * 5. Build FTS index over static rows
 *
 * It does not pull knowledge-base.json from GitHub: the file shipped with the
 * installed catalyst-core describes that version. The sync_knowledge_base
 * tool still fetches main's copy on request.
 */

const fs = require("fs")
const path = require("path")
const { openDatabase } = require("./lib/db")
const knowledge = require("./tools/knowledge")
const { seedKnowledgeBase } = require("./lib/seed")
const { findCatalystRoot } = require("./lib/helpers")

const MCP_DIR = __dirname
const DB_PATH = path.join(MCP_DIR, "context.db")
const SCHEMA_PATH = path.join(MCP_DIR, "schema.sql")
const KB_PATH = path.join(MCP_DIR, "knowledge-base.json")

// mcp.js requires this file to set up a missing DB; stdout is its JSON-RPC
// channel then, so progress goes to stderr.
const log = require.main === module ? console.log : console.error

// ── 2. DB init ────────────────────────────────────────────────────────────────

function initDb() {
    const schema = fs.readFileSync(SCHEMA_PATH, "utf8")
    const db = openDatabase(DB_PATH)
    db.exec(schema)
    return db
}

// ── 3 & 4. Seed from knowledge-base.json ─────────────────────────────────────

function seedFromLocalKb(db, projectInfo) {
    const { knowledgeCount, errorCount } = seedKnowledgeBase(db, KB_PATH, projectInfo)
    log(`  ✓ Seeded ${knowledgeCount} knowledge entries`)
    log(`  ✓ Seeded ${errorCount} known_errors entries`)
    log(
        `  ✓ Project context stored (${projectInfo.pkg.name}, ${projectInfo.catalystPackageName}@${projectInfo.version})`
    )
}

// ── Main ──────────────────────────────────────────────────────────────────────

function main() {
    log("Catalyst MCP v2 — Setup\n")

    // 1. Validate catalyst project
    const projectInfo = findCatalystRoot()
    if (!projectInfo) {
        console.error("✗ No catalyst-core dependency found in any package.json above this directory.")
        console.error("  Run setup from inside your catalyst project.")
        process.exit(1)
    }
    log(`✓ Catalyst project: ${projectInfo.pkg.name || projectInfo.dir}`)
    log(`  ${projectInfo.catalystPackageName}@${projectInfo.version}`)

    // 2. Init DB
    log("\nInitializing context.db...")
    const db = initDb()
    log(`  ✓ DB created at ${DB_PATH}`)

    // 3 & 4. Seed static knowledge
    log("\nSeeding knowledge-base.json...")
    seedFromLocalKb(db, projectInfo)

    // 5. Build FTS index from the just-seeded static rows.
    //    DROP first so re-runs of setup don't leave orphan rowids pointing at deleted rows.
    db.exec(`DROP TABLE IF EXISTS fk_fts`)
    knowledge.init(db)

    db.close()
    log("\n✓ Setup complete. MCP is ready.\n")
    const mcpConfig = JSON.stringify(
        {
            "catalyst-mcp": {
                command: "node",
                args: [path.join(MCP_DIR, "mcp.js")],
                disabledTools: [],
                disabled: false,
            },
        },
        null,
        2
    )
    log("Add to your MCP config (Claude, Cursor, Windsurf, or any MCP-compatible client):")
    log(mcpConfig)
}

if (require.main === module) {
    try {
        main()
    } catch (e) {
        console.error("Setup failed:", e.message)
        process.exit(1)
    }
} else {
    main() // mcp.js reports a failure
}
