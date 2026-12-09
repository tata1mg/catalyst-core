// openDatabase waits for another connection's write lock (busy timeout)
// instead of failing at once with "database is locked".
const fs: typeof import("fs") = require("fs")
const os: typeof import("os") = require("os")
const path: typeof import("path") = require("path")
const { openDatabase }: typeof import("../lib/db.js") = require("../lib/db.js")

describe("openDatabase", () => {
    it("sets a 5000 ms busy timeout on each connection to the same file", () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), "catalyst-mcp-db-"))
        const file = path.join(dir, "context.db")
        const first = openDatabase(file)
        const second = openDatabase(file)
        try {
            for (const db of [first, second]) {
                expect(Object.values(db.prepare("PRAGMA busy_timeout").get() as object)[0]).toBe(5000)
            }
        } finally {
            first.close()
            second.close()
            fs.rmSync(dir, { recursive: true, force: true })
        }
    })
})
