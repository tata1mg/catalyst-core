"use strict"

/**
 * Opens context.db with Node's built-in SQLite (node:sqlite, with the FTS5
 * full-text search the knowledge tools need from Node 22.16), so the MCP
 * server installs without a native dependency. The
 * returned object has the small part of the better-sqlite3 API the tools use:
 * prepare(sql).run/get/all, exec, transaction(fn) and close.
 *
 * On an older Node (node:sqlite missing, or built without FTS5 before
 * 22.16) it falls back to better-sqlite3 when that is installed; older
 * create-catalyst-app versions install it.
 */

function loadNodeSqlite() {
    // node:sqlite prints an ExperimentalWarning when it loads. It is expected
    // here, and stderr is where MCP clients show server errors, so drop it.
    const emitWarning = process.emitWarning
    process.emitWarning = function (warning, ...rest) {
        const text = warning && typeof warning === "object" ? warning.message : warning
        if (/SQLite is an experimental feature/.test(String(text))) return
        return emitWarning.call(this, warning, ...rest)
    }
    try {
        const sqlite = require("node:sqlite")
        const probe = new sqlite.DatabaseSync(":memory:")
        probe.exec("CREATE VIRTUAL TABLE fts5_probe USING fts5(a)")
        probe.close()
        return sqlite
    } catch {
        return null
    } finally {
        process.emitWarning = emitWarning
    }
}

function wrap(db) {
    return {
        prepare: (sql) => db.prepare(sql),
        exec: (sql) => db.exec(sql),
        close: () => db.close(),
        // better-sqlite3's db.transaction(fn): returns a function that runs fn
        // inside BEGIN/COMMIT and rolls back if it throws.
        transaction: (fn) =>
            function (...args) {
                db.exec("BEGIN")
                try {
                    const result = fn.apply(this, args)
                    db.exec("COMMIT")
                    return result
                } catch (error) {
                    db.exec("ROLLBACK")
                    throw error
                }
            },
    }
}

/**
 * @param {string} file - path to the database file, or ":memory:"
 */
function openDatabase(file) {
    const sqlite = loadNodeSqlite()
    // Wait up to 5 s for another MCP process's write lock, as better-sqlite3
    // does by default, instead of failing at once with "database is locked".
    if (sqlite) return wrap(new sqlite.DatabaseSync(file, { timeout: 5000 }))

    let BetterSqlite
    try {
        BetterSqlite = require("better-sqlite3")
    } catch {
        throw new Error(
            `Catalyst MCP needs Node 22.16 or newer for its built-in SQLite with full-text search (node:sqlite); this is Node ${process.version}. Upgrade Node, or run npm install better-sqlite3 in ${__dirname.replace(/[\\/]lib$/, "")}`
        )
    }
    return new BetterSqlite(file)
}

module.exports = { openDatabase }
