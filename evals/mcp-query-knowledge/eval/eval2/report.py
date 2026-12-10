"""Render the eval summary from the frozen questions and full scored rankings."""
from pathlib import Path
import json

HERE = Path(__file__).resolve().parent
QUERIES = [json.loads(line) for line in (HERE/'questions.jsonl').read_text().splitlines()]
RESULT = json.loads((HERE/'results.json').read_text())
META = RESULT['metadata']
GROUPS = RESULT['groups']
TITLES = RESULT['entryTitles']
RANKS = RESULT['rankings']
MODES = tuple(RANKS)
POS_GROUPS = [name for name in GROUPS if name not in ('off_topic', 'adjacent')]
LINE = '\n'
assert RESULT['rankingIds'] == [q['id'] for q in QUERIES]


def cell(text):
    return str(text).replace('|', r'\|').replace('\n', ' ')


def table(head, rows):
    return '\n'.join('| ' + ' | '.join(map(cell, row)) + ' |'
                     for row in [head, ['---']*len(head), *rows])


def number(value, scale=100):
    return f'{value*scale:.1f}' if scale == 100 else f'{value:.3f}'


def interval(data, scale=100):
    value = data['value']
    if value is None:
        return '—'
    lo, hi = data['ci95']
    return f'{number(value,scale)} [{number(lo,scale)}, {number(hi,scale)}]'


def metric(group, mode, key):
    return GROUPS[group]['metrics'][mode][key]


def rank(index, mode):
    expected = set(QUERIES[index]['relevantIds'])
    return next((i for i, doc in enumerate(RANKS[mode][index], 1) if doc in expected), None)


def descriptions(ids):
    return '; '.join(f'{i} {TITLES[i]}' for i in ids) or '∅'


def worst_misses():
    examples = []
    for i, question in enumerate(QUERIES):
        if not question['relevantIds']:
            continue
        for mode in ('plain','agent'):
            new, old = f'new_{mode}', f'old_{mode}'
            if rank(i,new) is None:
                previous = rank(i,old)
                # Prioritize paired regressions, then misleading six-result misses.
                examples.append(((previous is None, previous or 7, -len(RANKS[new][i]), i, mode), i, mode))
    seen, selected = set(), []
    for _, i, mode in sorted(examples):
        question = QUERIES[i]
        if question['sourceId'] in seen:
            continue
        seen.add(question['sourceId'])
        selected.append((question['id'], mode, question['query'], descriptions(question['relevantIds']),
             rank(i,f'old_{mode}') or '—', len(RANKS[f'new_{mode}'][i]), descriptions(RANKS[f'new_{mode}'][i][:2])))
        if len(selected) == 20:
            break
    return selected


def worst_false_positives():
    examples = []
    for i, question in enumerate(QUERIES):
        if question['relevantIds']:
            continue
        for mode in ('plain','agent'):
            new, old = RANKS[f'new_{mode}'][i], RANKS[f'old_{mode}'][i]
            if new:
                examples.append(((bool(old), -len(new), question['style'] != 'adjacent', i, mode), i, mode))
    selected, seen = [], set()
    for _, i, mode in sorted(examples):
        if i in seen:
            continue
        seen.add(i)
        question = QUERIES[i]
        selected.append((question['id'], mode, question['style'], question['query'], len(RANKS[f'old_{mode}'][i]),
                         len(RANKS[f'new_{mode}'][i]), descriptions(RANKS[f'new_{mode}'][i][:2])))
        if len(selected) == 20:
            break
    return selected


def summary_line(mode):
    v = lambda key: metric('overall', mode, key)['value']
    return f"hit@6 {v('hitAt6'):.1%}; specificity {v('specificity'):.1%} ({v('FP')}/310 negatives returned entries)"


rank_keys = ('recallAt1','recallAt3','recallAt6','hitAt6','MRR','nDCGAt6','positiveEmptyRate','wrongOnlyRate')
rank_table = table(['Style','Run','Recall@1','Recall@3','Recall@6','Hit@6','MRR','nDCG@6','Empty','Wrong only'],
    [(group,mode,*(interval(metric(group,mode,key)) for key in rank_keys)) for group in POS_GROUPS for mode in MODES])
matrix_keys = ('TP','FN','FP','TN','precision','recall','specificity','emptyRate')
matrix_table = table(['Style / cohort','Run','TP','FN','FP','TN','Precision','Recall','Specificity','Empty'],
    [(group,mode,*(metric(group,mode,key)['value'] for key in matrix_keys[:4]),
      *(interval(metric(group,mode,key)) for key in matrix_keys[4:]))
     for group in GROUPS for mode in MODES])
delta_keys = ('hitAt1','hitAt3','hitAt6','MRR','nDCGAt6','wrongOnlyRate','specificity')
delta_table = table(['Input','Δ hit@1','Δ hit@3','Δ hit@6','Δ MRR','Δ nDCG@6','Δ wrong only','Δ specificity'],
    [(mode,*(interval(GROUPS['overall']['pairedNewMinusOld'][mode][k]) for k in delta_keys))
     for mode in ('plain','agent')])
sci = RESULT['scifact']
scitable = table(['Method','nDCG@10','95% CI'],
    [(name,f"{sci[key]['nDCGAt10']:.3f}",'–'.join(f'{x:.3f}' for x in sci[key]['ci95']))
     for key,name in [('productWeights','PR688 query builder + SQLite FTS5, title weight 8'),
                      ('equalWeights','Same SQLite retriever, title weight 1')]] +
    [('Published Lucene BM25 multifield reference', '0.665', '—')])

intro = f'''# Catalyst MCP retrieval eval 2

Evaluated 1,358 questions against both unmodified `query_knowledge` handlers with the same 131-entry PR688 knowledge base. The four fully crossed conditions use the same question text. The plain condition omits `keywords`. The agent condition supplies the frozen keyword arrays in `questions.jsonl`.

- **Plain input.** Main {summary_line('old_plain')}. PR688 {summary_line('new_plain')}.
- **Agent keywords.** Main {summary_line('old_agent')}. PR688 {summary_line('new_agent')}.
- **Comparison.** Main treats the entire plain question as an FTS phrase and uses supplied keywords in place of that phrase. PR688 uses an OR of question terms and supplied keywords, Porter stemming, title/tag weights and an upgrade-intent gate. This compares entire retrievers, so it does not isolate the contribution of any one change.
- **Decision context.** Returning more entries can improve retrieval while weakening unsupported-query rejection. Inspect the negative cohorts alongside the positive ranks before deciding whether this behavior is acceptable.

## Dataset and evaluation

- **1,048 positives.** Eight queries per entry. Each has an authored intent, source document ID and manually assigned additional IDs where another entry directly addresses the same need. Vague and synonym prompts are short enough that labels are necessarily incomplete. Long and typo prompts derive from the same intent; they are not independent users.
- **Lexical controls.** All 131 no-overlap queries share zero case-folded words with any field of their source entry, including camel-case subwords. Those restrictions can make a prompt telegraphic or lose details such as a version number. Synonym prompts avoid meaningful title words but can deliberately reuse terms in body text. Neither group measures truly unseen production language.
- **310 negatives.** 200 unique NQ-Open dev questions, seeded sample (673688) from the first 400 rows after filtering for known Catalyst/technical markers, and 110 authored adjacent questions. The latter ask for capabilities the snapshot does not document, including BLE, payments, biometrics, GraphQL and other frameworks. [NQ-Open source](https://github.com/google-research-datasets/natural-questions/blob/master/nq_open/NQ-open.dev.jsonl) · [Dataset attribution and CC BY-SA 3.0 license](https://github.com/google-research-datasets/natural-questions/tree/master/nq_open)
- **Keywords.** The agent-style question has an author-written search hint. Other hints come from technical tokens and contiguous phrases in the query itself, without looking up the expected entry. These are a frozen stand-in for agent output; they do not measure an LLM keyword generator.
- **Review.** Author spot check of 68 questions (5.0%), stratified by style and negative cohort. See `QA.md` for the sample and changes. Relevance was not independently adjudicated.
- **Ranking.** Recall@k is the fraction of all labeled documents retrieved, averaged over positive queries. Hit@k counts any labeled match. MRR uses the first relevant rank; binary nDCG@6 discounts later ranks. The product returns at most six entries. A positive wrong-only response has entries but no labeled hit. The retrieval table shows positive-only empty rate.
- **Classification.** TP means a positive has a labeled hit in the top six. FN means none, even if the returned context is wrong. FP means any entry for a negative, and TN means an empty result. Classification recall equals hit@6. Each positive style in the confusion table is paired with the same 310 negatives, so its specificity repeats; negative-only cohort rows report their own specificity. Empty in that table includes both classes.
- **Intervals.** 2,000 paired, stratified percentile bootstrap draws. The overall positive estimates resample source entries with all their styles together. Style-specific estimates resample one question per entry. Adjacent and NQ-Open negatives are resampled within cohort. Intervals describe variation in this fixed design, not deployment traffic or label error. At 0% or 100%, empirical intervals may collapse. Raw confusion-count intervals and paired deltas by style are in `results.json`.

## Retrieval by query style

Scores are on a 0–100 scale with 95% intervals in brackets.

{rank_table}

## Confusion matrices

Counts are exact. Rates are percentages with 95% intervals.

{matrix_table}

Paired PR688 minus main across all queries, in percentage points:

{delta_table}

## External sanity check

Ran the same PR688 FTS OR expression and Porter/Unicode61 tokenizer on the complete BEIR SciFact test set (5,183 abstracts, 300 judged test queries, 339 relevance judgments). The corpus, query and qrel Git blob hashes match the fetched mirror. No Catalyst migration filtering or tags apply in SciFact. We kept the PR688 title weight and ran equal weights as a sensitivity check. [BEIR dataset](https://huggingface.co/datasets/BeIR/scifact) · [Data mirror](https://github.com/Jonas-Gustafsson/retrieval-evaluation-thesis/tree/main/data/raw/scifact) · [Published reference, Table 3](https://ehsk.github.io/assets/pdf/SIGIR_2024__BEIR_Resource.pdf)

{scitable}

The weighted result is about 0.027 above the reference, which is inside the query-bootstrap interval. This is a sanity check, with different tokenization, BM25 internals and scoring from the published Lucene setup. SciFact ranking tests top-k relevance; it does not validate Catalyst abstention or prove relevance labels are complete.

## Twenty highest-priority PR688 misses

Ranked by loss of a previously relevant result, then by nonempty misses with more returned context. One query per source entry. Old rank is on the same input condition. Inspect raw results for omitted matches.

{table(['ID','Input','Query','Expected','Old rank','New returned','New top two'],worst_misses())}

## Twenty highest-priority PR688 false positives

Negative questions with a result that main did not return are first, then larger result sets and adjacent topics. There is no comparable calibrated confidence score. One row per question.

{table(['ID','Input','Cohort','Query','Old returned','New returned','New top two'],worst_false_positives())}

## Reproduce

From this directory, with Node 22.16 or newer:

```sh
python3 dataset.py
node run-eval.cjs
python3 report.py
```

The main handler comes from the original harness’s frozen `../old/` copy. Both variants use the PR688 schema and seeder against separate in-memory databases. GitHub fallback is disabled so it cannot mask a retrieval miss. During this run, {META['blockedFetches']} attempts were blocked.

- Node {META['node']}, SQLite {META['sqlite']}.
- KB SHA-256 `{META['kbSha256']}`
- Questions SHA-256 `{META['questionsSha256']}`
- Main handler SHA-256 `{META['oldSourceSha256']}`
- PR688 handler SHA-256 `{META['newSourceSha256']}`
'''
(HERE/'REPORT.md').write_text(intro)
