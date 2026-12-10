"""Copy the PR688 module and add eval-only scores and cutoff policies."""
from pathlib import Path
import shutil
here=Path(__file__).resolve().parent
source=here.parents[2]/'packages/catalyst-core/mcp_v2'
target=here/'prototype'
shutil.copytree(source/'lib',target/'lib',dirs_exist_ok=True)
(target/'tools').mkdir(parents=True,exist_ok=True)
raw=(source/'tools/knowledge.js').read_text()
marker='module.exports = { init, handle_query_knowledge, isUpgradeQuestion }'
assert raw.count(marker)==1
addition=r"""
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
"""
(target/'tools/knowledge.js').write_text(raw.replace(marker,addition))
