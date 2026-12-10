"""Write the replay report and attach native-agent results when available."""
import json
from pathlib import Path

H=Path(__file__).resolve().parent
r=json.loads((H/'results.json').read_text())
meta=r['metadata']
def read(name):
    path=H/name
    return [json.loads(line) for line in path.read_text().splitlines() if line.strip()] if path.exists() else []
qs=read('queries.jsonl')
cs=read('candidates.jsonl')
kb=json.loads((H.parents[2]/'packages/catalyst-core/mcp_v2/knowledge-base.json').read_text())
assert len(qs)==len(cs) and all(q['id']==c['id'] for q,c in zip(qs,cs))
hold=r['cohorts']['holdout']
rules=['unfiltered','bm25','matchedTerms','margin','combined','bm25_adjacent']
baseline=hold['metrics']['unfiltered']['relevant']
cut=hold['metrics']['bm25']['relevant']
combined=hold['metrics']['combined']['relevant']
ci=r['holdoutCi95']
pct=lambda value:'—' if value is None else f'{100*value:.1f}%'
frac=lambda value:'—' if value is None else f'{value:.3f}'
def band(value,interval,fmt=pct):
    return fmt(value) if not interval else f'{fmt(value)} [{fmt(interval[0])}, {fmt(interval[1])}]'
def table(header, lines):
    return '\n'.join('| '+' | '.join(str(v).replace('|',r'\|').replace('\n',' ') for v in parts)+' |'
        for parts in [header,['---']*len(header),*lines])
def metric(cohort,rule,key):
    val=r['cohorts'][cohort]['metrics'][rule]
    for part in key.split('.'): val=val[part]
    scope=rule if cohort=='holdout' else cohort+'/'+rule
    return band(val,ci.get(scope,{}).get(key))
def entry(ids):
    return '; '.join(f'{i} {kb[i]["title"]}' for i in ids) or '∅'
matrix=[]
ranking=[]
rankkeys=('hit@1','hit@3','hit@6','hit@10','recall@1','recall@3','recall@6','recall@10','MRR@6','nDCG@6','nDCG@10')
for rule in rules:
    m=hold['metrics'][rule]['relevant']
    matrix.append([rule,*(m[k] for k in ('TP','FN','FP','TN')),
                   *(metric('holdout',rule,'relevant.'+k) for k in ('precision','recall','specificity','F1'))])
    ranking.append([rule,*(metric('holdout',rule,key) for key in rankkeys)])
thresholds=[[name,frac(cfg['cut']),cfg.get('minTerms','—'),pct(cfg['calibrationSpecificity']),
             pct(hold['metrics'][name]['relevant']['specificity'])] for name,cfg in r['calibrationCuts'].items()]
style=[]; negative=[]; conditions=[]
for name,g in r['cohorts'].items():
    if name.startswith('style:'):
        if g['positive']:
            style.append([name.split(':',1)[1],g['n'],*(metric(name,rule,key) for rule in ('unfiltered','bm25')
                          for key in ('hit@6','nDCG@6','wrongOnly'))])
    if name.startswith('source:') and not g['positive']:
        negative.append([name.split(':',1)[1],g['n'],*(metric(name,rule,'relevant.specificity') for rule in ('unfiltered','bm25','bm25_adjacent'))])
    if name.startswith('condition:'):
        conditions.append([name.split(':',1)[1],g['n'],g['positive'],*(metric(name,rule,key) for rule in ('unfiltered','bm25')
                           for key in ('hit@6','relevant.specificity'))])
misses=[]; negatives=[]
cutoff=r['calibrationCuts']['bm25']['cut']
for q,c in zip(qs,cs):
    if q['relevantIds'] and not set(q['relevantIds'])&set(c['rows'][:6]):
        misses.append((-c['bm25'],q['id'],q,c))
    elif not q['relevantIds'] and c['rows']:
        negatives.append((c['bm25']<=cutoff,q['source']!='authored_adjacent',-c['bm25'],q['id'],q,c))
seen=set(); missed=[]
for _,_,q,c in sorted(misses):
    if q['group'] in seen: continue
    seen.add(q['group'])
    missed.append([q['id'],q['query'],entry(q['relevantIds']),entry(c['rows'][:2]),frac(c['bm25']),c['bm25']>cutoff])
    if len(missed)==20:break
false=[[q['id'],q['query'],q['source'],entry(c['rows'][:2]),frac(c['bm25']),c['bm25']>cutoff]
       for _,_,_,_,q,c in sorted(negatives)[:20]]
native=read('traces-codex.jsonl')
judge=read('judgments-codex.jsonl')
agentfile=H/'agent-summary.md'
agent=agentfile.read_text().strip() if agentfile.exists() else '''The 300 tasks are staged. The paired Antigravity pilot uses fresh contexts and a native Catalyst connection. Both arms see the shipped tool schema; the improved arm receives the alternate instructions in its context. It estimates a guidance effect only. The full tool-description A/B is pending.

The two metadata fixtures independently passed a native MCP protocol check. The pilot has not produced a scored trace file, so an Antigravity effect and judge agreement are unavailable.'''
build_notes=H/'build16-notes.md'
build_summary=H/'build16-agent-summary.md'
build_section=(build_notes.read_text().strip()+'\n\n'+build_summary.read_text().strip()
               if build_notes.exists() and build_summary.exists() else '')
label_file=H.parent/'eval3-private/task-labels.jsonl'
task_labels=[json.loads(line) for line in label_file.read_text().splitlines()]
kinds={key:sum(row.get('kind')==key for row in task_labels) for key in ('knowledge_question','build_or_fix')}
probe_table=[[p['query'],entry(p['default'][:1]),entry(p['retainCatalyst'][:1])] for p in meta['probeResults']]
auc_rows=[[k,band(val,ci['auc'][k],frac)] for k,val in r['auc'].items()]
counts=[[k,f'{v:,}'] for k,v in r['sources'].items()]
if conditions:
    condition_table=table(['Trace-derived replay condition','Rows','Positives','Unfiltered hit@6','Unfiltered specificity',
                           'Cut hit@6','Cut specificity'],conditions)
else:
    condition_table=''
doc=f'''# Catalyst MCP Eval 3

## Summary

On the held-out replay, the shipped retriever found a relevant result for **{pct(baseline['recall'])}** of supported queries and abstained on **{pct(baseline['specificity'])}** of unsupported queries. A minimum top-BM25 score produced **{pct(cut['recall'])} recall** and **{pct(cut['specificity'])} specificity**. It removed {baseline['FP']-cut['FP']:,} negative hits and lost {baseline['TP']-cut['TP']:,} positive hits. The combined rule retained more hits ({pct(combined['recall'])}) and also fell slightly below the 95% specificity target on holdout.

Among held-out Catalyst-adjacent negatives, pooled-calibration BM25 specificity was **{metric('source:authored_adjacent','bm25','relevant.specificity')}**. Fitting on adjacent negatives alone reached **{metric('source:authored_adjacent','bm25_adjacent','relevant.specificity')}** there and retained **{metric('holdout','bm25_adjacent','relevant.recall')}** relevant-hit recall. The adjacent-fit cutoff uses just {r['calibrationCuts']['bm25_adjacent']['calibrationNegatives']} negatives, so this is a sensitivity check.

## A. Native agent traces

The staged set has {kinds['knowledge_question']} direct questions and {kinds['build_or_fix']} local build/fix or implementation-assessment tasks. Labels are outside the runner directory and withheld from their prompts. Workspace isolation depends on the runner's permissions.

{agent}

{(H/'agent-notes.md').read_text().strip() if (H/'agent-notes.md').exists() else ''}

Codex also ran {len(native)} native stdio calls on four tasks through the two fixtures, with {len(judge)} full-body row judgments. These unblinded author diagnostics are separate from the randomized pilot. Both arms returned relevant top rows for the haptic, SSR redirect and Google token intents. The token answer depends on the sign-in provider. Both biometric calls returned six irrelevant entries, led by the camera hook. The author diagnostics have one rater. Eight earlier Antigravity docs-build queries were recovered verbatim from the plain-query run report. Their perturbations are tagged historical and are outside the paired agent comparison. The historical report summarizes returned context and does not preserve every raw row or the next action per call.

{build_section}

## B. Replay composition

**{len(qs):,} requests.** Public wording is retained. Keyword arrays are generated from each query when the source supplied none. The Catalyst positives use model-authored intent seeds, expanded with fixed context, synonym, no-overlap, symptom, typo, truncation and multi-intent transformations. The 100 calls per entry share wording roots and labels. These are composed variants, with independently written agent calls counted separately.

{table(['Source','Rows'],counts)}

- NQ-Open questions were sampled deterministically from frozen train and development line ranges. Prior Eval 2 questions, duplicates and explicit Catalyst vocabulary were filtered before scoring. [Official NQ-Open source and CC BY-SA 3.0 attribution](https://github.com/google-research-datasets/natural-questions/tree/master/nq_open)
- STC2 technical negatives use actual Stack Overflow titles. The choice follows FreshStack's method of starting with developer questions. [StackOverflow STC2](https://github.com/jacoxu/StackOverflow/tree/master/rawText) · [FreshStack paper](https://arxiv.org/abs/2504.13128)
- MS MARCO uses Anserini's passage development topics. [Topics](https://github.com/castorini/eval/blob/master/topics/topics.msmarco-passage.dev-subset.txt) · [Microsoft data description](https://github.com/microsoft/msmarco/blob/master/Datasets.md)
- **Toucan-1.5M and FreshStack queries contributed zero rows.** Direct downloads failed DNS resolution. Their Hugging Face row endpoints were also inaccessible through browser search. Toucan publishes synthetic tasks run against real tool environments. [Toucan-1.5M](https://huggingface.co/datasets/Agent-Ark/Toucan-1.5M) · [FreshStack queries](https://huggingface.co/datasets/freshstack/queries-oct-2024)
- Public negatives are presumed unsupported after domain screening. The sets have no Catalyst relevance judgments. Adjacent negatives are more representative of a Catalyst agent asking for an unavailable feature. CoIR and CodeSearchNet contributed zero queries.

## C. Held-out scoring

{hold['n']:,} held-out requests, including {hold['positive']:,} positives. Source-entry clusters are disjoint across calibration and holdout. All intervals use {r['bootstrapDraws']} paired bootstrap draws, resampling positive entry clusters and negatives within each source. Cutoffs are fixed within that bootstrap. Intervals omit label and threshold-selection uncertainty.

Binary nDCG is discounted rank gain relative to the ideal. Recall is the fraction of labeled documents retrieved. Hit counts any labeled match. The deployed tool returns six rows. @10 is diagnostic, from a copy that extends the limit. All {meta['equivalence']} paired samples matched the unmodified tool's first six rows. [BEIR evaluation](https://github.com/beir-cellar/beir) · [MTEB paper](https://aclanthology.org/2023.eacl-main.148/)

{table(['Rule',*rankkeys],ranking)}

A true positive requires a labeled result in six rows. Wrong-only output is a false negative. Any accepted row on an unsupported query is a false positive. Results JSON also gives conventional answerability matrices, where any accepted result on a supported query counts as positive.

{table(['Rule','TP','FN','FP','TN','Precision','Recall','Specificity','F1'],matrix)}

ROC and PR use query answerability as the label and the positive form of the top SQLite BM25 score as confidence. Tied scores are kept together. Empty outputs have zero confidence. The ROC-at-95%-specificity statistic is descriptive on holdout; the deployed cutoff experiment below uses calibration data only.

{table(['Statistic','Holdout [95% CI]'],auc_rows)}

### By style and source

{table(['Style','Rows','Base hit@6','Base nDCG@6','Base wrong-only','Cut hit@6','Cut nDCG@6','Cut wrong-only'],style)}

{table(['Negative source','Rows','Base specificity','BM25 specificity','Adjacent-fit BM25 specificity'],negative)}

{condition_table}

## D. Cutoff prototype

The eval-only copy of knowledge.js exposes top BM25, the number of exact FTS literals matched in the first row, and the top score's margin over the first six scores' median. Each cutoff takes the 95th percentile of calibration negatives and accepts scores strictly greater than that value. For the combined rule, one to four required literals were tried on calibration. The adjacent-fit row uses only adjacent calibration negatives. Its holdout column is pooled; adjacent holdout is shown separately above. Accepted rankings keep their order.

{table(['Rule','Cut','Combined min literals','Calibration specificity','Holdout specificity'],thresholds)}

The keep-Catalyst prototype preserves “catalyst” only if no other searchable literal remains. Five bare-name queries that previously returned nothing then ranked the framework introduction first. These isolated probes are outside pooled metrics. Retaining the term changed {meta['keepOnlyChanges']} requests in the replay pool. This behavior does not override the prototype cutoff.

{table(['Query','Shipped first row','Keep-Catalyst first row'],probe_table)}

## Twenty high-confidence misses

Highest BM25 with no labeled hit in the first six, one query per source entry.

{table(['ID','Query','Expected','New top two','BM25','Passes cutoff'],missed)}

## Twenty false positives

Rows passing the calibrated cutoff come first, then adjacent queries before open-domain prompts, then the highest BM25 scores.

{table(['ID','Query','Source','New top two','BM25','Passes cutoff'],false)}

## Reproduce

Run generate.py, make-prototype.py, replay.cjs, score.py and report.py in that order. Use Node {meta['node']} with SQLite FTS5 and Python with NumPy. The frozen public shard manifests contain source line ranges and Git blob IDs. Raw queries, rankings, all style/condition metrics, confidence intervals and paired cutoff deltas are included. No repository code was edited.
'''
(H/'REPORT.md').write_text(doc)
