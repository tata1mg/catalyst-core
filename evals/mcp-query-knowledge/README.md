# `query_knowledge` evals (old search vs #688)

Frozen data, scripts and reports behind the numbers on PR #688. Everything runs
from a checkout of this branch. It needs Node 22.16+ (built-in `node:sqlite`
with FTS5) and Python 3 with NumPy. No network and no API keys.

The branch is based on the #688 head, so `packages/catalyst-core/mcp_v2` is the
**new** search. The **old** search (origin/main) is extracted under `eval/old/`.

## Layout

| Dir | What it is |
|---|---|
| `eval/` | Eval 1: 50 hand-written questions, old vs new. `eval/old/` is the baseline code. |
| `eval/eval2/` | Eval 2: 1,358 generated questions (1,048 answerable, 310 not) in 10 styles, plus a SciFact (BEIR) sanity check. Report: `REPORT.md`. |
| `eval3/` | Eval 3: 50,257 requests (about 37,000 public prompts as negatives), a cutoff prototype, and real-agent traces. Report: `REPORT.md`. |
| `eval3-private/` | The answer key for the 300 agent tasks. Keep it away from any agent you test. |

## Replicate the numbers

Run from the repo root.

```bash
# Eval 2: plain-question table and per-style table
cd evals/mcp-query-knowledge/eval/eval2
python3 dataset.py        # regenerates questions.jsonl (same hash as committed)
node run-eval.cjs         # runs old and new search over every question
python3 report.py         # writes REPORT.md

# Eval 3: cutoff table
cd ../../eval3
python3 generate.py       # builds queries.jsonl from the frozen public shards
python3 make-prototype.py # eval-only copy of knowledge.js that exposes the bm25 score
node replay.cjs           # replays 50K requests (about 5 s)
python3 score.py          # confusion matrix, bootstrap CIs, calibration
python3 report.py         # writes REPORT.md
```

Re-running on the committed data gives byte-identical `results.json` and
`score-output.json`. If a number moves, `git diff` will show it.

Not re-runnable without Antigravity or Codex: the real-agent tables
(`traces-*.jsonl`, `agent-results.json`, `build16-*`, `judge-*`). They are
recorded runs. `agent-score.py`, `trace-review.py` and `build16-spotcheck.py`
re-score them, and `setup.py` stages the sandboxes if you want to run them
again.

## What the cutoff is

The new search always returns the six best-ranked rows. It has no "this isn't
relevant" threshold, so a question about cooking or Kubernetes still gets six
Catalyst entries. That is the 8.7% to 15.6% specificity in the report.

The prototype in `eval3/prototype/` asks one more question: is the best
row's bm25 score high enough? If the top score is at or below the cutoff, it
returns nothing. Otherwise it returns the same six rows in the same order.

How the cutoff is chosen (`eval3/score.py`):

1. Take the questions that should return nothing: off-topic, public prompts
   (NQ, MS MARCO, StackOverflow) and Catalyst-adjacent questions that the docs
   don't cover.
2. Score them with the new search and take the 95th percentile of their top
   bm25 scores. That is the cutoff, 9.663 here.
3. Only calibration questions are used to pick it. A disjoint holdout (30,661
   requests, with no shared source-entry clusters) is used to report it.

The trade-off is that real questions sometimes score low, so recall drops about
9 points (79.8% to 70.7%) while specificity rises from 15.6% to 94.8%. It is
not deployed. It is a prototype, and a 95% specificity target is a policy
choice. The report also tries a matched-literal-count rule and a margin rule.
Catalyst-adjacent questions are the weak spot at about 70% specificity, since
they share vocabulary with the real docs.
