'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { createHash } = require('node:crypto');
const src = path.resolve(__dirname,'../../../packages/catalyst-core/mcp_v2');
const kbFile = path.join(src,'knowledge-base.json');
const read = file => fs.readFileSync(file,'utf8');
const jsonl = file => read(file).trim().split('\n').map(line=>JSON.parse(line));
const queries = jsonl(path.join(__dirname,'queries.jsonl'));
const probes = jsonl(path.join(__dirname,'catalyst-probes.jsonl'));
const kb = JSON.parse(read(kbFile));
const titleIds = new Map(kb.map((entry,id)=>[entry.title,id]));
const hash = file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
require('node:https').get = () => {
  const response = new EventEmitter();
  setImmediate(()=>response.emit('error',new Error('Offline KB benchmark')));
  return response;
};
const product = require(path.join(src,'tools/knowledge.js'));
const { openDatabase } = require(path.join(src,'lib/db.js'));
const { seedKnowledgeBase } = require(path.join(src,'lib/seed.js'));
const { createEvalRanker } = require('./prototype/tools/knowledge.js');
const out = path.join(__dirname,'candidates.jsonl');
const productHash = hash(path.join(src,'tools/knowledge.js'));
const db = openDatabase(':memory:');
db.exec(read(path.join(src,'schema.sql')));
seedKnowledgeBase(db,kbFile,null);
product.init(db);
const run = createEvalRanker(db);
const lookup = name => {
  if (!titleIds.has(name)) throw Error('Unknown entry: '+name);
  return titleIds.get(name);
};
let equivalence = 0;
let keepOnlyChanges = 0;

async function main() {
  const fd = fs.openSync(out,'w');
  try {
    for (let i=0; i<queries.length; i++) {
      const question=queries[i];
      const agent={query:question.query,keywords:question.keywords};
      if (question.section) agent.section=question.section;
      let value;
      try { value=run(agent); }
      catch { value={rows:[],bm25:0,matchedTerms:0,margin:0,syntaxError:true}; }
      if (i%211===0) {
        const actual=(await product.handle_query_knowledge(agent)).results ?? [];
        if(JSON.stringify(value.rows.slice(0,6))!==JSON.stringify(actual.map(row=>row.title))) {
          throw Error(`Replay differs from shipping handler on ${question.id}`);
        }
        equivalence++;
      }
      if (!value.rows.length && /\bcatalyst\b/i.test(question.query) && !value.syntaxError) {
        const alternatives=run(agent,true);
        if(alternatives.rows.length){
          keepOnlyChanges++;
          value.keepOnly=alternatives.rows.map(lookup);
        }
      }
      value.rows=value.rows.map(lookup);
      fs.writeSync(fd,JSON.stringify({id:question.id,...value})+'\n');
    }
  } finally { fs.closeSync(fd); }
  const probeResults=probes.map(q=>{
    const args={query:q.query,keywords:q.keywords};
    const a=run(args),b=run(args,true);
    return {id:q.id,query:q.query,default:a.rows.slice(0,6).map(lookup),
      retainCatalyst:b.rows.slice(0,6).map(lookup)};
  });
  db.close();
  fs.writeFileSync(path.join(__dirname,'replay-meta.json'),JSON.stringify({
    questions:queries.length,equivalence,keepOnlyChanges,productHash,kbHash:hash(kbFile),
    queryHash:hash(path.join(__dirname,'queries.jsonl')),node:process.version,sqlite:process.versions.sqlite,
    probeResults},null,2)+'\n');
  console.log(`${queries.length} replayed; ${equivalence} checks against unmodified tool handler`);
}

main().catch(error=>{console.error(error);process.exitCode=1});
