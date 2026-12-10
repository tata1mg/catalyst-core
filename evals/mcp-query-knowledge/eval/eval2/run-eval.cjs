'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { createHash } = require('node:crypto');

const here = __dirname;
const current = path.resolve(here, '../../../../packages/catalyst-core/mcp_v2');
const baseline = path.resolve(here, '../old/packages/catalyst-core/mcp_v2');
const kbPath = path.join(current, 'knowledge-base.json');
const read = file => fs.readFileSync(file, 'utf8');
const jsonLines = file => read(file).trim().split('\n').map(line => JSON.parse(line));
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const questionsFile = path.join(here, 'questions.jsonl');
const questions = jsonLines(questionsFile);
const kb = JSON.parse(read(kbPath));
const byTitle = new Map(kb.map(({ title }, id) => [title, id]));
if (byTitle.size !== kb.length) throw new Error('Titles must be unique for output mapping');

const http = require('node:https');
let blockedFetches = 0;
http.get = () => {
  blockedFetches++;
  const stream = new EventEmitter();
  setImmediate(() => stream.emit('error', new Error('Offline retrieval benchmark')));
  return stream;
};
const { openDatabase } = require(path.join(current, 'lib/db.js'));
const { seedKnowledgeBase } = require(path.join(current, 'lib/seed.js'));

const keys = ['tp', 'fn', 'fp', 'tn', 'hit1', 'hit3', 'hit6', 'recall1', 'recall3',
  'recall6', 'mrr', 'ndcg6', 'empty', 'wrong', 'returned', 'relevantReturned'];
const divide = (a, b) => b ? a / b : null;
const sum = values => values.reduce((a, b) => a + b, 0);
const isPositive = q => q.sourceId !== undefined;

function grade(question, rows) {
  const expected = new Set(question.relevantIds);
  const positive = isPositive(question);
  const included = rows.slice(0, 6).map(id => expected.has(id));
  const rank = included.indexOf(true) + 1;
  const hits = k => sum(included.slice(0, k).map(Number));
  const dcg = sum(included.map((rel, index) => rel ? 1 / Math.log2(index + 2) : 0));
  const ideal = sum(Array.from({ length: Math.min(6, expected.size) }, (_, index) => 1 / Math.log2(index + 2)));
  return [
    Number(positive && rank > 0),
    Number(positive && rank === 0),
    Number(!positive && rows.length > 0),
    Number(!positive && rows.length === 0),
    Number(rank === 1), Number(rank > 0 && rank <= 3), Number(rank > 0),
    divide(hits(1), expected.size) ?? 0,
    divide(hits(3), expected.size) ?? 0,
    divide(hits(6), expected.size) ?? 0,
    rank ? 1 / rank : 0, divide(dcg, ideal) ?? 0,
    Number(!rows.length), Number(positive && !!rows.length && rank === 0),
    positive ? rows.length : 0, hits(6)
  ];
}

function metrics(counts) {
  const [tp, fn, fp, tn, hit1, hit3, hit6, rec1, rec3, rec6, mrr, ndcg, empty,
    wrong, returned, relevant] = counts;
  const positive = tp + fn;
  return {
    TP:tp, FN:fn, FP:fp, TN:tn,
    precision:divide(tp, tp+fp), recall:divide(tp,positive), specificity:divide(tn,tn+fp),
    recallAt1:divide(rec1,positive), recallAt3:divide(rec3,positive), recallAt6:divide(rec6,positive),
    hitAt1:divide(hit1,positive), hitAt3:divide(hit3,positive), hitAt6:divide(hit6,positive),
    MRR:divide(mrr,positive), nDCGAt6:divide(ndcg,positive),
    emptyRate:divide(empty,positive+tn+fp), positiveEmptyRate:divide(fn-wrong,positive),
    wrongOnlyRate:divide(wrong,positive), positiveDocumentPrecisionAt6:divide(relevant,returned),
  };
}

function makeRandom(seed = 688) {
  let state = seed;
  return bound => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor(state / 4294967296 * bound);
  };
}
const zero = () => Array(keys.length).fill(0);
function add(a, b) { for (let j=0; j<a.length; ++j) a[j] += b[j]; }
const percentile = (values, fraction) => values[Math.round((values.length - 1)*fraction)];

function groupedQuestions(group) {
  const strata = [new Map(), new Map(), new Map()];
  for (const [i,q] of questions.entries()) {
    if (isPositive(q) && group !== 'overall' && group !== q.style) continue;
    if (!isPositive(q) && ['adjacent','off_topic'].includes(group) && group !== q.style) continue;
    const stratum = isPositive(q) ? 0 : q.style === 'off_topic' ? 1 : 2;
    const key = isPositive(q) ? q.sourceId : q.id;
    if (!strata[stratum].has(key)) strata[stratum].set(key, []);
    strata[stratum].get(key).push(i);
  }
  return strata.map(stratum => [...stratum.values()]);
}

function interval(values) {
  const sorted = values.filter(v => v !== null).sort((a,b)=>a-b);
  return sorted.length ? [percentile(sorted,0.025),percentile(sorted,0.975)] : null;
}

function bootstrap(groups, observations) {
  const names = Object.keys(observations);
  const metricNames = Object.keys(metrics(zero()));
  const clusters = groups.map(group => group.map(members => names.map(name => {
    const subtotal = zero();
    for (const i of members) add(subtotal, observations[name][i]);
    return subtotal;
  })));
  const point = names.map((_, variant) => {
    const subtotal = zero();
    for (const stratum of clusters) for (const cluster of stratum) add(subtotal, cluster[variant]);
    return metrics(subtotal);
  });
  const metricsSamples = point.map(() => Object.fromEntries(metricNames.map(key=>[key,[]])));
  const deltaKeys = ['hitAt1','hitAt3','hitAt6','MRR','nDCGAt6','wrongOnlyRate','specificity'];
  const deltaSamples = [0,1].map(() => Object.fromEntries(deltaKeys.map(key=>[key,[]])));
  const random = makeRandom();
  const draws = 2000;
  for (let iteration=0; iteration<draws; iteration++) {
    const counts = names.map(zero);
    for (const stratum of clusters) {
      for (let i=0; i<stratum.length; i++) {
        const sampled = stratum[random(stratum.length)];
        for (let v=0; v<names.length; v++) add(counts[v], sampled[v]);
      }
    }
    const values = counts.map(metrics);
    for (let v=0; v<names.length; v++) {
      for (const key of metricNames) metricsSamples[v][key].push(values[v][key]);
    }
    for (let v=0; v<2; v++) {
      for (const key of deltaKeys) {
        const [a,b] = [values[v][key], values[v+2][key]];
        deltaSamples[v][key].push(a === null || b === null ? null : b-a);
      }
    }
  }
  return {
    metrics: Object.fromEntries(names.map((name,v)=>[name,Object.fromEntries(metricNames.map(key =>
      [key, { value: point[v][key], ci95: interval(metricsSamples[v][key]) }]))])),
    pairedNewMinusOld: Object.fromEntries(['plain','agent'].map((mode,v)=>[mode,
      Object.fromEntries(deltaKeys.map(key => {
        const [a,b] = [point[v][key],point[v+2][key]];
        return [key, { value: a === null || b === null ? null : b-a, ci95:interval(deltaSamples[v][key]) }];
      }))])),
  };
}

function exactProductQuery(query) {
  // Evaluate the unmodified PR helper in isolation, including its stopword list.
  const source = read(path.join(current, 'tools/knowledge.js'));
  const start = source.indexOf('const STOPWORDS');
  const end = source.indexOf('function stripGithubFiles');
  if (start < 0 || end < start) throw new Error('Could not locate PR688 FTS query helper');
  return Function(source.slice(start,end)+'\nreturn buildFtsQuery;')()(query);
}

function scifact() {
  const corpusPath = path.join(here,'scifact/corpus.jsonl');
  const queryPath = path.join(here,'scifact/queries.jsonl');
  const qrelsPath = path.join(here,'scifact/qrels/test.tsv');
  const corpus = jsonLines(corpusPath);
  const queries = new Map(jsonLines(queryPath).map(q=>[q._id,q.text]));
  const qrels = new Map();
  for (const line of read(qrelsPath).trim().split(/\r?\n/).slice(1)) {
    const [query,id,rel] = line.split('\t');
    if (!qrels.has(query)) qrels.set(query,new Map());
    qrels.get(query).set(id,Number(rel));
  }
  if(corpus.length!==5183 || queries.size!==1109 || qrels.size!==300 || sum([...qrels.values()].map(x=>x.size))!==339)
    throw new Error('Unexpected SciFact benchmark cardinality');
  const corpusIds = new Set(corpus.map(item=>item._id));
  for (const [q, judgments] of qrels) {
    if (!queries.has(q) || [...judgments.keys()].some(id=>!corpusIds.has(id))) throw new Error('Unresolved BEIR qrel');
  }
  const db = openDatabase(':memory:');
  db.exec("CREATE VIRTUAL TABLE sci USING fts5(id UNINDEXED,title,content, tokenize='porter unicode61 remove_diacritics 1')");
  const insert = db.prepare('INSERT INTO sci VALUES (?,?,?)');
  db.transaction(() => { for (const item of corpus) insert.run(item._id,item.title,item.text); })();
  const sql = {
    productWeights: db.prepare('SELECT id FROM sci WHERE sci MATCH ? ORDER BY bm25(sci,0,8,1), rowid LIMIT 10'),
    equalWeights: db.prepare('SELECT id FROM sci WHERE sci MATCH ? ORDER BY bm25(sci,0,1,1), rowid LIMIT 10'),
  };
  const dcg = grades => sum(grades.map((grade,i)=>(2**grade-1)/Math.log2(i+2)));
  const output = {};
  for (const [field, statement] of Object.entries(sql)) {
    const observed = [...qrels].map(([id,judgments]) => {
      const expression = exactProductQuery(queries.get(id));
      const rows = expression ? statement.all(expression) : [];
      return dcg(rows.map(row=>judgments.get(row.id)||0))/dcg([...judgments.values()].sort((a,b)=>b-a).slice(0,10));
    });
    const random=makeRandom(23);
    const resamples=Array.from({length:2000},()=>sum(observed.map(()=>observed[random(observed.length)]))/observed.length);
    output[field]={nDCGAt10:sum(observed)/observed.length,ci95:interval(resamples)};
  }
  db.close();
  return { corpus:corpus.length, testQueries:qrels.size, publishedReference:0.665,
    publishedUrl:'https://ehsk.github.io/assets/pdf/SIGIR_2024__BEIR_Resource.pdf',
    files: Object.fromEntries([corpusPath,queryPath,qrelsPath].map(p=>[path.relative(here,p),sha(p)])),
    ...output };
}

async function main() {
  const observations = {};
  const rankings = {};
  for (const [name,dir] of [['old',baseline],['new',current]]) {
    const db = openDatabase(':memory:');
    db.exec(read(path.join(current,'schema.sql')));
    seedKnowledgeBase(db,kbPath,null);
    const product = require(path.join(dir,'tools/knowledge.js'));
    product.init(db);
    for (const mode of ['plain','agent']) {
      const variant = name+'_'+mode;
      rankings[variant] = [];
      for (const question of questions) {
        const request = {query:question.query};
        if(mode==='agent') request.keywords=question.keywords;
        const response = await product.handle_query_knowledge(request);
        const ranks = (response.results ?? []).map(row=>{
          if(!byTitle.has(row.title)) throw new Error('Unknown result: '+row.title);
          return byTitle.get(row.title);
        });
        if(ranks.length>6 || ranks.length!==new Set(ranks).size) throw new Error('Unexpected result shape '+JSON.stringify(ranks));
        rankings[variant].push(ranks);
      }
      observations[variant]=questions.map((q,i)=>grade(q,rankings[variant][i]));
    }
    db.close();
  }
  const groups = Object.fromEntries(['overall', ...new Set(questions.map(q=>q.style))].map(group =>
    [group,bootstrap(groupedQuestions(group),observations)]));
  const result = { metadata:{node:process.version,sqlite:process.versions.sqlite, blockedFetches,
    questionCount:questions.length, kbCount:kb.length, kbSha256:sha(kbPath), questionsSha256:sha(questionsFile),
    oldSourceSha256:sha(path.join(baseline,'tools/knowledge.js')), newSourceSha256:sha(path.join(current,'tools/knowledge.js')),
    bootstrapDraws:2000}, groups, scifact:scifact(), rankingIds:questions.map(q=>q.id), rankings,
    entryTitles:kb.map(e=>e.title) };
  fs.writeFileSync(path.join(here,'results.json'),JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify({metadata:result.metadata, scifact:result.scifact},null,2));
}

main().catch(e=>{console.error(e);process.exitCode=1;});
