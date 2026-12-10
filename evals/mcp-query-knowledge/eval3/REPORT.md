# Catalyst MCP Eval 3

## Summary

On the held-out replay, the shipped retriever found a relevant result for **80.0%** of supported queries and abstained on **15.6%** of unsupported queries. A minimum top-BM25 score produced **70.8% recall** and **94.8% specificity**. It removed 17,719 negative hits and lost 767 positive hits. The combined rule retained more hits (72.5%) and also fell slightly below the 95% specificity target on holdout.

Among held-out Catalyst-adjacent negatives, pooled-calibration BM25 specificity was **71.0% [60.8%, 81.2%]**. Fitting on adjacent negatives alone reached **95.7% [91.3%, 100.0%]** there and retained **63.1% [59.3%, 66.9%]** relevant-hit recall. The adjacent-fit cutoff uses just 41 negatives, so this is a sensitivity check.

## A. Native agent traces

The staged set has 251 direct questions and 49 local build/fix or implementation-assessment tasks. Labels are outside the runner directory and withheld from their prompts. Workspace isolation depends on the runner's permissions.

Native runner records are reported by the registration condition actually used. Provisional hit uses the authored task labels, while judged row relevance is separate.

| Arm | Task kind | Tasks with records | Calls | Zero-call | Provisional task-hit | Provisional unsupported abstention | Response coverage | Next-action coverage | Primary judge coverage | Relevant among definite primary ratings |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| improved_prompt_only | all | 25 | 47 | 0 | 21/21 (100.0%) | 0/4 (0.0%) | 47/47 (100.0%) | 47/47 (100.0%) | 243/243 (100.0%) | 49/223 (22.0%) |
| improved_prompt_only | knowledge_question | 25 | 47 | 0 | 21/21 (100.0%) | 0/4 (0.0%) | 47/47 (100.0%) | 47/47 (100.0%) | 243/243 (100.0%) | 49/223 (22.0%) |
| shipped_prompt_only | all | 25 | 42 | 0 | 20/21 (95.2%) | 0/4 (0.0%) | 42/42 (100.0%) | 42/42 (100.0%) | 191/191 (100.0%) | 35/175 (20.0%) |
| shipped_prompt_only | knowledge_question | 25 | 42 | 0 | 20/21 (95.2%) | 0/4 (0.0%) | 42/42 (100.0%) | 42/42 (100.0%) | 191/191 (100.0%) | 35/175 (20.0%) |

- prompt_only, supported, n=21: paired difference +4.8% (bootstrap +0.0% to +14.3%).
- prompt_only, unsupported, n=4: paired difference +0.0% (bootstrap +0.0% to +0.0%).

antigravity-gemini-flash supplied 361/361 linked unique ratings (69 relevant, 261 irrelevant, 31 uncertain). 2 unrecognized ID records were excluded from scoring.

- antigravity-gemini-flash, codex-spot-check: 37 joint labels, agreement 78.4%, Cohen’s κ 0.432.

The native pilot completed **25 paired tasks**, all direct knowledge questions. Both arms used the **shipped tool description** and the same Catalyst version. The intervention was the guidance shown to the agent. The runner identified its model only as `antigravity-inherit`; the exact model revision is unavailable. The build/fix tranche is reported separately below. The full metadata A/B is still pending.

The shipped and improved arms made 52 and 57 total MCP calls, respectively. Of these, 42 and 47 used query_knowledge. On supported tasks, the first query_knowledge call found an authored relevant entry in 14/21 shipped tasks and 17/21 improved tasks. Across all attempts, those counts rose to 20/21 and 21/21. The one shipped miss was the development-mode offline snapshot question (t192), which the runner logged as out of scope. This is a one-task difference in a small sample.

All 11 shipped and 14 improved query_knowledge calls on the four unsupported tasks returned titles at least once per call. All eight final task answers explicitly said the requested capability was unsupported. The pilot shows a distinction between an unreliable retrieval abstention and agents that can still disregard unrelated results. It does not show how reliably an agent would do so on new unsupported tasks.

The trace exports contain tool arguments, returned titles and summaries, ordered calls, and the final task action. The normalized next-action field is the next recorded tool or the final action when applicable. Intervening actions and verbatim bodies were not captured. The 361 blind judge items restore matched entry bodies from the frozen KB, excluding any unlogged GitHub content. Codex reviewed 37 of the 361 unique items (10.2%) against those full bodies. Six directly addressed the question or a concrete sub-intent. That pooled audit describes only the reviewed items. Independent judge coverage and three-class agreement are reported above. The audit is too small to treat the agreement estimate as precise.

The replay expands only pilot calls whose wording matches the full task after punctuation normalization and that the runner attributed to the KB. Authored task labels are reused provisionally for those perturbations. Rephrased calls can ask different sub-questions, so they are excluded from that replay subset.

Codex also ran 8 native stdio calls on four tasks through the two fixtures, with 48 full-body row judgments. These unblinded author diagnostics are separate from the randomized pilot. Both arms returned relevant top rows for the haptic, SSR redirect and Google token intents. The token answer depends on the sign-in provider. Both biometric calls returned six irrelevant entries, led by the camera hook. The author diagnostics have one rater. Eight earlier Antigravity docs-build queries were recovered verbatim from the plain-query run report. Their perturbations are tagged historical and are outside the paired agent comparison. The historical report summarizes returned context and does not preserve every raw row or the next action per call.

### Separate 16-pair build/fix tranche

Both arms used the shipped MCP registration and changed only the prompt guidance. The runner identified the model family as Gemini and did not expose the exact revision. The shipped arm made 29 total MCP calls, 26 of them query_knowledge. The improved arm made 33 total calls, 32 of them query_knowledge.

Both arms found a labeled entry on the first query for 14/15 supported tasks and eventually found one for 15/15. A labeled entry ranked first on the first call in 12/15 shipped tasks and 14/15 improved tasks. The improved arm used six more retrieval calls and covered the same supported tasks. On the one unsupported background-upload task, the shipped arm got titles on all three calls and the improved arm on all six. Both final answers said the wrapper lacked that capability.

The export contains 336 query_knowledge rows. One returned title could not be mapped to the frozen KB and was excluded from text judging. The other rows produced 322 unique judge items after deduplication. The log records a next action after each call and a text excerpt for each mapped result. The judges read the full frozen KB body. This measures retrieval and logged agent behavior; it does not verify scaffold patches or successful builds. Codex spot-checked 33 items (10.2%), with 11 judged relevant. Independent judge coverage and agreement are reported separately for this tranche.

Only two build/fix calls repeated the complete task verbatim, had a KB result, and qualified for the perturbation replay. Both came from the shipped arm. Those replays do not support an arm-to-arm comparison.

Native runner records are reported by the registration condition actually used. Provisional hit uses the authored task labels, while judged row relevance is separate.

| Arm | Task kind | Tasks with records | Calls | Zero-call | Provisional task-hit | Provisional unsupported abstention | Response coverage | Next-action coverage | Primary judge coverage | Relevant among definite primary ratings |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| improved_prompt_only | all | 16 | 32 | 0 | 15/15 (100.0%) | 0/1 (0.0%) | 32/32 (100.0%) | 32/32 (100.0%) | 183/184 (99.5%) | 56/157 (35.7%) |
| improved_prompt_only | build_or_fix | 16 | 32 | 0 | 15/15 (100.0%) | 0/1 (0.0%) | 32/32 (100.0%) | 32/32 (100.0%) | 183/184 (99.5%) | 56/157 (35.7%) |
| shipped_prompt_only | all | 16 | 26 | 0 | 15/15 (100.0%) | 0/1 (0.0%) | 26/26 (100.0%) | 26/26 (100.0%) | 152/152 (100.0%) | 44/125 (35.2%) |
| shipped_prompt_only | build_or_fix | 16 | 26 | 0 | 15/15 (100.0%) | 0/1 (0.0%) | 26/26 (100.0%) | 26/26 (100.0%) | 152/152 (100.0%) | 44/125 (35.2%) |

- prompt_only, supported, n=15: paired difference +0.0% (bootstrap +0.0% to +0.0%).
- prompt_only, unsupported, n=1: paired difference +0.0% (bootstrap +0.0% to +0.0%).

antigravity-gemini-flash supplied 322/322 linked unique ratings (94 relevant, 176 irrelevant, 52 uncertain).

- antigravity-gemini-flash, codex-spot-check: 33 joint labels, agreement 90.9%, Cohen’s κ 0.800.

## B. Replay composition

**50,350 requests.** Public wording is retained. Keyword arrays are generated from each query when the source supplied none. The Catalyst positives use model-authored intent seeds, expanded with fixed context, synonym, no-overlap, symptom, typo, truncation and multi-intent transformations. The 100 calls per entry share wording roots and labels. These are composed variants, with independently written agent calls counted separately.

| Source | Rows |
| --- | --- |
| composed_catalyst | 13,100 |
| nq_open_train | 19,000 |
| nq_open_dev | 2,500 |
| stackoverflow_stc2 | 10,000 |
| msmarco_dev | 5,500 |
| authored_adjacent | 110 |
| real_trace_perturbation_codex | 24 |
| real_trace_perturbation_historical_antigravity | 23 |
| real_trace_perturbation_current_antigravity | 87 |
| real_trace_perturbation_build16 | 6 |

- NQ-Open questions were sampled deterministically from frozen train and development line ranges. Prior Eval 2 questions, duplicates and explicit Catalyst vocabulary were filtered before scoring. [Official NQ-Open source and CC BY-SA 3.0 attribution](https://github.com/google-research-datasets/natural-questions/tree/master/nq_open)
- STC2 technical negatives use actual Stack Overflow titles. The choice follows FreshStack's method of starting with developer questions. [StackOverflow STC2](https://github.com/jacoxu/StackOverflow/tree/master/rawText) · [FreshStack paper](https://arxiv.org/abs/2504.13128)
- MS MARCO uses Anserini's passage development topics. [Topics](https://github.com/castorini/eval/blob/master/topics/topics.msmarco-passage.dev-subset.txt) · [Microsoft data description](https://github.com/microsoft/msmarco/blob/master/Datasets.md)
- **Toucan-1.5M and FreshStack queries contributed zero rows.** Direct downloads failed DNS resolution. Their Hugging Face row endpoints were also inaccessible through browser search. Toucan publishes synthetic tasks run against real tool environments. [Toucan-1.5M](https://huggingface.co/datasets/Agent-Ark/Toucan-1.5M) · [FreshStack queries](https://huggingface.co/datasets/freshstack/queries-oct-2024)
- Public negatives are presumed unsupported after domain screening. The sets have no Catalyst relevance judgments. Adjacent negatives are more representative of a Catalyst agent asking for an unavailable feature. CoIR and CodeSearchNet contributed zero queries.

## C. Held-out scoring

30,733 held-out requests, including 8,378 positives. Source-entry clusters are disjoint across calibration and holdout. All intervals use 600 paired bootstrap draws, resampling positive entry clusters and negatives within each source. Cutoffs are fixed within that bootstrap. Intervals omit label and threshold-selection uncertainty.

Binary nDCG is discounted rank gain relative to the ideal. Recall is the fraction of labeled documents retrieved. Hit counts any labeled match. The deployed tool returns six rows. @10 is diagnostic, from a copy that extends the limit. All 239 paired samples matched the unmodified tool's first six rows. [BEIR evaluation](https://github.com/beir-cellar/beir) · [MTEB paper](https://aclanthology.org/2023.eacl-main.148/)

| Rule | hit@1 | hit@3 | hit@6 | hit@10 | recall@1 | recall@3 | recall@6 | recall@10 | MRR@6 | nDCG@6 | nDCG@10 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| unfiltered | 63.5% [58.8%, 67.5%] | 75.2% [71.8%, 78.4%] | 80.0% [76.8%, 82.5%] | 83.0% [80.1%, 85.4%] | 51.9% [47.1%, 56.4%] | 69.5% [65.4%, 72.9%] | 75.9% [72.2%, 78.9%] | 79.5% [76.2%, 82.2%] | 69.8% [66.2%, 73.2%] | 69.3% [65.3%, 72.6%] | 70.6% [66.8%, 73.7%] |
| bm25 | 59.6% [54.9%, 63.8%] | 68.2% [64.3%, 71.3%] | 70.8% [67.2%, 73.6%] | 72.0% [68.7%, 74.7%] | 48.9% [43.6%, 53.2%] | 63.4% [58.9%, 67.3%] | 68.0% [63.8%, 71.4%] | 69.9% [65.9%, 72.9%] | 64.1% [59.9%, 67.7%] | 63.4% [59.0%, 67.1%] | 64.1% [59.7%, 67.6%] |
| matchedTerms | 54.5% [50.1%, 58.2%] | 63.1% [59.7%, 65.8%] | 66.1% [63.1%, 68.5%] | 68.1% [65.4%, 70.4%] | 44.2% [39.6%, 47.9%] | 58.3% [54.5%, 61.4%] | 63.1% [59.6%, 65.8%] | 65.7% [62.6%, 68.2%] | 59.1% [55.4%, 62.0%] | 58.4% [54.7%, 61.5%] | 59.3% [55.8%, 62.2%] |
| margin | 52.1% [47.0%, 56.8%] | 56.2% [51.7%, 60.5%] | 56.9% [52.6%, 61.0%] | 57.2% [52.8%, 61.3%] | 42.6% [37.5%, 47.4%] | 52.8% [48.0%, 57.3%] | 55.2% [50.6%, 59.6%] | 55.9% [51.4%, 60.3%] | 54.2% [49.5%, 58.8%] | 53.2% [48.5%, 57.5%] | 53.4% [48.8%, 57.8%] |
| combined | 60.1% [55.4%, 64.1%] | 69.5% [65.9%, 72.5%] | 72.5% [69.1%, 75.2%] | 74.0% [70.7%, 76.6%] | 49.2% [44.1%, 53.4%] | 64.5% [60.1%, 68.1%] | 69.3% [65.3%, 72.4%] | 71.5% [67.9%, 74.4%] | 65.0% [61.1%, 68.3%] | 64.3% [60.1%, 67.8%] | 65.1% [61.0%, 68.4%] |
| bm25_adjacent | 55.3% [50.3%, 59.9%] | 61.6% [57.5%, 65.5%] | 63.1% [59.3%, 66.9%] | 63.6% [59.9%, 67.2%] | 45.1% [40.0%, 49.5%] | 57.3% [52.7%, 61.4%] | 60.9% [56.4%, 65.0%] | 62.0% [57.9%, 65.8%] | 58.6% [54.2%, 62.6%] | 57.7% [53.1%, 61.7%] | 58.1% [53.6%, 62.2%] |

A true positive requires a labeled result in six rows. Wrong-only output is a false negative. Any accepted row on an unsupported query is a false positive. Results JSON also gives conventional answerability matrices, where any accepted result on a supported query counts as positive.

| Rule | TP | FN | FP | TN | Precision | Recall | Specificity | F1 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| unfiltered | 6699 | 1679 | 18873 | 3482 | 26.2% [25.4%, 26.9%] | 80.0% [76.8%, 82.5%] | 15.6% [15.1%, 16.0%] | 39.5% [38.2%, 40.5%] |
| bm25 | 5932 | 2446 | 1154 | 21201 | 83.7% [82.7%, 84.6%] | 70.8% [67.2%, 73.6%] | 94.8% [94.5%, 95.1%] | 76.7% [74.2%, 78.6%] |
| matchedTerms | 5542 | 2836 | 752 | 21603 | 88.1% [87.1%, 88.8%] | 66.1% [63.1%, 68.5%] | 96.6% [96.4%, 96.8%] | 75.5% [73.4%, 77.3%] |
| margin | 4771 | 3607 | 1196 | 21159 | 80.0% [78.4%, 81.3%] | 56.9% [52.6%, 61.0%] | 94.6% [94.4%, 94.9%] | 66.5% [63.1%, 69.7%] |
| combined | 6071 | 2307 | 1185 | 21170 | 83.7% [82.6%, 84.6%] | 72.5% [69.1%, 75.2%] | 94.7% [94.4%, 95.0%] | 77.7% [75.3%, 79.5%] |
| bm25_adjacent | 5288 | 3090 | 702 | 21653 | 88.3% [87.3%, 89.1%] | 63.1% [59.3%, 66.9%] | 96.9% [96.6%, 97.0%] | 73.6% [70.7%, 76.2%] |

ROC and PR use query answerability as the label and the positive form of the top SQLite BM25 score as confidence. Tied scores are kept together. Empty outputs have zero confidence. The ROC-at-95%-specificity statistic is descriptive on holdout; the deployed cutoff experiment below uses calibration data only.

| Statistic | Holdout [95% CI] |
| --- | --- |
| rocAUC | 0.940 [0.933, 0.946] |
| prAUC | 0.872 [0.857, 0.884] |
| AP | 0.872 [0.857, 0.884] |
| rocRecallAt95Specificity | 0.767 [0.737, 0.791] |

### By style and source

| Style | Rows | Base hit@6 | Base nDCG@6 | Base wrong-only | Cut hit@6 | Cut nDCG@6 | Cut wrong-only |
| --- | --- | --- | --- | --- | --- | --- | --- |
| agent | 830 | 75.1% [66.7%, 82.9%] | 62.1% [53.4%, 70.0%] | 24.9% [17.1%, 33.3%] | 72.2% [63.5%, 80.2%] | 60.6% [52.0%, 68.9%] | 18.2% [12.5%, 24.7%] |
| howto | 830 | 100.0% [100.0%, 100.0%] | 94.1% [91.1%, 96.8%] | 0.0% [0.0%, 0.0%] | 96.6% [93.0%, 100.0%] | 91.4% [86.5%, 95.7%] | 0.0% [0.0%, 0.0%] |
| multi_intent | 830 | 100.0% [100.0%, 100.0%] | 89.6% [86.5%, 92.3%] | 0.0% [0.0%, 0.0%] | 100.0% [100.0%, 100.0%] | 89.6% [86.5%, 92.3%] | 0.0% [0.0%, 0.0%] |
| no_overlap | 830 | 20.2% [12.4%, 28.3%] | 11.2% [6.0%, 16.5%] | 79.8% [71.7%, 87.6%] | 3.7% [0.8%, 7.5%] | 2.2% [0.3%, 5.4%] | 16.7% [9.8%, 23.7%] |
| rambling | 830 | 94.3% [89.3%, 98.3%] | 82.8% [76.7%, 88.0%] | 5.7% [1.7%, 10.7%] | 94.3% [89.3%, 98.3%] | 82.8% [76.7%, 88.0%] | 5.7% [1.7%, 10.7%] |
| symptom | 830 | 77.3% [68.9%, 85.2%] | 63.8% [55.6%, 71.7%] | 22.7% [14.8%, 31.1%] | 74.2% [65.4%, 82.2%] | 62.3% [53.8%, 70.5%] | 16.6% [10.6%, 23.5%] |
| synonym | 830 | 58.1% [48.0%, 67.6%] | 45.5% [35.9%, 54.0%] | 41.9% [32.4%, 52.0%] | 28.9% [19.6%, 37.5%] | 26.0% [17.2%, 34.1%] | 2.7% [1.0%, 5.5%] |
| trace_extra | 33 | 100.0% [100.0%, 100.0%] | 87.4% [72.5%, 96.3%] | 0.0% [0.0%, 0.0%] | 96.2% [86.7%, 100.0%] | 86.9% [70.1%, 96.3%] | 0.0% [0.0%, 0.0%] |
| trace_truncated | 33 | 100.0% [100.0%, 100.0%] | 87.9% [74.1%, 96.1%] | 0.0% [0.0%, 0.0%] | 84.6% [64.3%, 97.0%] | 79.8% [59.6%, 92.8%] | 0.0% [0.0%, 0.0%] |
| trace_typo | 33 | 100.0% [100.0%, 100.0%] | 88.3% [73.5%, 96.5%] | 0.0% [0.0%, 0.0%] | 84.6% [64.3%, 97.0%] | 81.0% [60.0%, 94.7%] | 0.0% [0.0%, 0.0%] |
| truncated | 830 | 98.2% [96.4%, 99.5%] | 90.5% [87.1%, 93.8%] | 1.8% [0.5%, 3.6%] | 87.7% [82.6%, 92.4%] | 82.3% [76.0%, 87.5%] | 0.2% [0.0%, 0.6%] |
| typo | 830 | 92.4% [86.1%, 97.5%] | 82.9% [75.3%, 88.9%] | 7.6% [2.5%, 13.9%] | 84.5% [76.9%, 91.2%] | 77.7% [69.6%, 85.0%] | 1.7% [0.1%, 4.3%] |
| vague | 830 | 82.0% [73.3%, 89.3%] | 69.0% [60.3%, 76.8%] | 18.0% [10.7%, 26.7%] | 64.2% [53.7%, 72.5%] | 57.7% [47.6%, 66.2%] | 1.4% [0.0%, 4.1%] |

| Negative source | Rows | Base specificity | BM25 specificity | Adjacent-fit BM25 specificity |
| --- | --- | --- | --- | --- |
| authored_adjacent | 69 | 0.0% [0.0%, 0.0%] | 71.0% [60.8%, 81.2%] | 95.7% [91.3%, 100.0%] |
| msmarco_dev | 3336 | 38.4% [36.7%, 40.0%] | 99.4% [99.1%, 99.6%] | 99.7% [99.5%, 99.9%] |
| nq_open_dev | 1492 | 14.8% [13.1%, 16.6%] | 95.8% [94.8%, 96.7%] | 96.8% [96.0%, 97.7%] |
| nq_open_train | 11483 | 14.8% [14.1%, 15.5%] | 95.0% [94.5%, 95.3%] | 95.9% [95.6%, 96.2%] |
| stackoverflow_stc2 | 5954 | 4.7% [4.2%, 5.2%] | 92.2% [91.5%, 92.8%] | 97.2% [96.7%, 97.5%] |

| Trace-derived replay condition | Rows | Positives | Unfiltered hit@6 | Unfiltered specificity | Cut hit@6 | Cut specificity |
| --- | --- | --- | --- | --- | --- | --- |
| build16_shipped_prompt_only | 3 | 3 | 100.0% [100.0%, 100.0%] | — | 100.0% [100.0%, 100.0%] | — |
| codex_diagnostic_improved | 6 | 6 | 100.0% [100.0%, 100.0%] | — | 100.0% [100.0%, 100.0%] | — |
| codex_diagnostic_shipped | 6 | 6 | 100.0% [100.0%, 100.0%] | — | 100.0% [100.0%, 100.0%] | — |
| historical_antigravity_query_only | 15 | 15 | 100.0% [100.0%, 100.0%] | — | 40.0% [14.2%, 77.8%] | — |
| improved_prompt_only | 30 | 21 | 100.0% [100.0%, 100.0%] | 0.0% [0.0%, 0.0%] | 100.0% [100.0%, 100.0%] | 66.7% [0.0%, 100.0%] |
| shipped_prompt_only | 39 | 27 | 100.0% [100.0%, 100.0%] | 0.0% [0.0%, 0.0%] | 100.0% [100.0%, 100.0%] | 58.3% [0.0%, 83.3%] |

## D. Cutoff prototype

The eval-only copy of knowledge.js exposes top BM25, the number of exact FTS literals matched in the first row, and the top score's margin over the first six scores' median. Each cutoff takes the 95th percentile of calibration negatives and accepts scores strictly greater than that value. For the combined rule, one to four required literals were tried on calibration. The adjacent-fit row uses only adjacent calibration negatives. Its holdout column is pooled; adjacent holdout is shown separately above. Accepted rankings keep their order.

| Rule | Cut | Combined min literals | Calibration specificity | Holdout specificity |
| --- | --- | --- | --- | --- |
| bm25 | 9.663 | — | 95.0% | 94.8% |
| matchedTerms | 5.000 | — | 96.6% | 96.6% |
| margin | 5.152 | — | 95.0% | 94.6% |
| bm25_adjacent | 12.021 | — | 95.1% | 96.9% |
| combined | 8.545 | 4 | 95.0% | 94.7% |

The keep-Catalyst prototype preserves “catalyst” only if no other searchable literal remains. Five bare-name queries that previously returned nothing then ranked the framework introduction first. These isolated probes are outside pooled metrics. Retaining the term changed 0 requests in the replay pool. This behavior does not override the prototype cutoff.

| Query | Shipped first row | Keep-Catalyst first row |
| --- | --- | --- |
| Catalyst | ∅ | 0 Catalyst Framework Philosophy |
| catalyst? | ∅ | 0 Catalyst Framework Philosophy |
| help with Catalyst | ∅ | 0 Catalyst Framework Philosophy |
| tell me about Catalyst | ∅ | 0 Catalyst Framework Philosophy |
| what is Catalyst | ∅ | 0 Catalyst Framework Philosophy |
| Catalyst framework | 0 Catalyst Framework Philosophy | 0 Catalyst Framework Philosophy |

## Twenty high-confidence misses

Highest BM25 with no labeled hit in the first six, one query per source entry.

| ID | Query | Expected | New top two | BM25 | Passes cutoff |
| --- | --- | --- | --- | --- | --- |
| p099-symptom-0 | I’m starting with a newly generated project. Signed release refuses the URL that worked for a debug build. Where would you look? | 99 NATIVE-001 release points at a local or private host (1.2.0); 15 Catalyst Native Release Flow (1.2.0+) | 16 Generated iOS Project Signing and Persistence; 14 iOS Build Pipeline | 33.736 | True |
| p024-no_overlap-7 | Recommend a suitable approach Why is compromise detection suppressed developer variants of the binary | 24 Security Checks Run Release-Only | 26 Security Compromise Detection; 17 Cross-Platform Directory Copying | 29.350 | True |
| p062-multi_intent-3 | How do I request camera permission, notification permission, or haptics outside React hooks? Also, what does useDataProtection return and how do I call its named actions? Assume the starter defaults unless a setting has to change. | 62 Imperative APIs (non-hook); 80 useDataProtection — return shape; 18 useDataProtection Hook | 77 Native Hooks — Full List and Standard Interface; 57 useNotification — return shape | 28.170 | True |
| p111-symptom-0 | I’m starting with a newly generated project. We moved from 1.1 and need the new package scripts for signing and releasing. Where would you look? | 111 Upgrading catalyst-core 1.1.x to 1.2.0 | 16 Generated iOS Project Signing and Persistence; 14 iOS Build Pipeline | 26.552 | True |
| p032-symptom-9 | I want to check the framework behavior first. The native asset cache behaves differently from the browser storage panel. Where would you look? | 32 Custom Cache Implementation | 21 clearWebData Behavior; 66 Route Offline Snapshots - Online Recovery Behavior | 24.541 | True |
| p011-rambling-0 | I tried a few things before opening this ticket. I’m picking up a ticket in an app I didn’t set up. How are iOS messages validated and serialized safely across the Swift bridge? I’d like enough detail to tell whether I need to change the app or its configuration. I’m starting with a newly generated project. I need steps I can check in the app. | 11 iOS Bridge Security | 14 iOS Build Pipeline; 4 Tri-Transport System | 21.848 | True |
| p055-agent-0 | I’m starting with a newly generated project. Find the relevant Catalyst entry: The sign-in action finished and I need to find the identity token. | 55 useGoogleSignIn — return shape | 16 Generated iOS Project Signing and Persistence; 14 iOS Build Pipeline | 21.496 | True |
| p070-agent-5 | I want to verify this locally before releasing it. Find the relevant Catalyst entry: I need to find out whether the app data hook runs before page fetchers. | 70 SSR pipeline — full request flow | 129 setMetaData tags come out empty; 121 useCurrentRouteData — return shape and refetch | 21.157 | True |
| p029-symptom-0 | I’m starting with a newly generated project. The instrumentation check takes several seconds after launch. Is that expected. Where would you look? | 29 Frida Detection Port Scan | 14 iOS Build Pipeline; 16 Generated iOS Project Signing and Persistence | 20.748 | True |
| p120-agent-0 | I’m starting with a newly generated project. Find the relevant Catalyst entry: I want first-load HTML plus refetches on browser navigation using the same data model. | 120 Loading data for a page — fetchers, split() and useCurrentRouteData; 45 Migration: useEffect → serverFetcher | 44 clientFetcher — load page data on client navigation; 16 Generated iOS Project Signing and Persistence | 20.652 | True |
| p006-agent-0 | I’m starting with a newly generated project. Find the relevant Catalyst entry: My app needs to transfer a file larger than the direct native command can carry. | 6 Intent Size Limits; 5 Operation Type Selection | 16 Generated iOS Project Signing and Persistence; 14 iOS Build Pipeline | 20.650 | True |
| p010-rambling-0 | I tried a few things before opening this ticket. I’m wiring up a page and have been jumping between examples. How should Android bridge callbacks serialize data safely? I’m trying to leave a note for the next person who has to maintain it. I’m starting with a newly generated project. I need steps I can check in the app. | 10 Android Bridge Security | 4 Tri-Transport System; 14 iOS Build Pipeline | 20.329 | True |
| p003-symptom-0 | I’m starting with a newly generated project. The first app launch is slower than a comparable native app. Where would you look? | 3 Known Performance Gap: WebView Cold Start | 14 iOS Build Pipeline; 16 Generated iOS Project Signing and Persistence | 19.648 | True |
| p064-agent-0 | I’m starting with a newly generated project. Find the relevant Catalyst entry: The generated Apple constants show a blank app label. | 64 appInfo Key — Build Identifier String | 16 Generated iOS Project Signing and Persistence; 14 iOS Build Pipeline | 19.427 | True |
| p009-agent-0 | I’m starting with a newly generated project. Find the relevant Catalyst entry: A request leaves the page but I cannot find the Apple-side handler. | 9 iOS Bridge Flow | 16 Generated iOS Project Signing and Persistence; 14 iOS Build Pipeline | 19.427 | True |
| p022-agent-0 | I’m starting with a newly generated project. Find the relevant Catalyst entry: An Apple cleanup completion handler runs on the wrong queue. | 22 iOS clearWebData Implementation | 16 Generated iOS Project Signing and Persistence; 14 iOS Build Pipeline | 19.427 | True |
| p023-agent-0 | I’m starting with a newly generated project. Find the relevant Catalyst entry: The Apple screenshot protection command receives a string rather than an object. | 23 iOS setScreenSecure JSON Parsing | 16 Generated iOS Project Signing and Persistence; 14 iOS Build Pipeline | 19.427 | True |
| p014-howto-0 | How does npm run ios choose a target and build an app in a new starter? | 14 iOS Build Pipeline | 124 Project structure — current starter; 102 Debug build no longer installs on the connected phone (1.2.0) | 19.342 | True |
| p126-symptom-1 | I need to change one page in a project we already ship. Our old app depends on @tata1mg/router and @loadable/component and needs a current setup. Where would you look? | 126 Upgrading from catalyst-core 0.2.x (webpack) to the current runtime | 92 React and react-router versions; 124 Project structure — current starter | 19.205 | True |
| p090-rambling-0 | I tried a few things before opening this ticket. I’m wiring up a page and have been jumping between examples. Which router APIs are imported from catalyst-core and which from react-router? I’m trying to leave a note for the next person who has to maintain it. I’m starting with a newly generated project. I need steps I can check in the app. | 90 Router imports — catalyst-core and react-router | 4 Tri-Transport System; 124 Project structure — current starter | 18.870 | True |

## Twenty false positives

Rows passing the calibrated cutoff come first, then adjacent queries before open-domain prompts, then the highest BM25 scores.

| ID | Query | Source | New top two | BM25 | Passes cutoff |
| --- | --- | --- | --- | --- | --- |
| adjacent:adj-092 | Which Catalyst bridge method controls desktop window snapping on Windows? | authored_adjacent | 72 Migrating from custom webviewkit bridge to catalyst hooks; 68 WebBridge — imperative methods and init() | 16.825 | True |
| adjacent:adj-085 | Can I set a per-profile WebRTC TURN credential rotation schedule in Catalyst? | authored_adjacent | 16 Generated iOS Project Signing and Persistence; 15 Catalyst Native Release Flow (1.2.0+) | 14.425 | True |
| adjacent:adj-064 | Can I use a Catalyst hook to start a Live Text OCR session on camera preview frames? | authored_adjacent | 51 useCamera — return shape; 72 Migrating from custom webviewkit bridge to catalyst hooks | 13.141 | True |
| adjacent:adj-037 | How can a Catalyst service enforce persisted-query allowlisting by operation hash? | authored_adjacent | 41 accessControl Config; 16 Generated iOS Project Signing and Persistence | 12.815 | True |
| adjacent:adj-100 | How does the Catalyst auth plugin perform OAuth device authorization for a smart TV? | authored_adjacent | 106 On-Device AI — Architecture & Security; 3 Known Performance Gap: WebView Cold Start | 12.286 | True |
| adjacent:adj-109 | Where does Catalyst register an iOS Share Extension with its own bundled UI? | authored_adjacent | 16 Generated iOS Project Signing and Persistence; 117 Camera, Microphone and File Inputs in Web Content (1.3.3+) | 12.021 | True |
| adjacent:adj-033 | Where does Catalyst generate TypeScript types for stored GraphQL operations? | authored_adjacent | 5 Operation Type Selection; 113 CSP Nonce — CSP_NONCE_ENABLE (1.3.0+) | 11.327 | True |
| adjacent:adj-060 | Which Catalyst hook uses an Apple Watch app's paired connectivity session? | authored_adjacent | 72 Migrating from custom webviewkit bridge to catalyst hooks; 102 Debug build no longer installs on the connected phone (1.2.0) | 10.838 | True |
| adjacent:adj-081 | Does Catalyst include a generic SIP client for audio calls from native apps? | authored_adjacent | 117 Camera, Microphone and File Inputs in Web Content (1.3.3+); 86 Catalyst Runtime Generations | 10.742 | True |
| adjacent:adj-041 | In React Native, how do I configure a Metro transformer for SVG asset imports? | authored_adjacent | 1 Not React Native; 0 Catalyst Framework Philosophy | 10.545 | True |
| adjacent:adj-001 | Which Catalyst hook scans advertisements from nearby Bluetooth Low Energy heart-rate sensors? | authored_adjacent | 72 Migrating from custom webviewkit bridge to catalyst hooks; 115 OpenTelemetry Error Sampling — errorSampling (1.3.0+) | 10.526 | True |
| adjacent:adj-021 | Which Catalyst hook prompts for Face ID using Apple's LocalAuthentication API? | authored_adjacent | 72 Migrating from custom webviewkit bridge to catalyst hooks; 104 On-Device AI (catalyst-ai) — Setup & Engines | 10.526 | True |
| adjacent:adj-051 | Which Catalyst hook reads a transit card's NFC NDEF message? | authored_adjacent | 72 Migrating from custom webviewkit bridge to catalyst hooks; 81 useNativeTransition — return shape | 10.526 | True |
| adjacent:adj-065 | Which Catalyst hook requests ARKit world tracking for an augmented-reality view? | authored_adjacent | 72 Migrating from custom webviewkit bridge to catalyst hooks; 52 useCameraPermission — return shape | 10.526 | True |
| adjacent:adj-083 | Which Catalyst hook provisions an eSIM subscription via the platform APIs? | authored_adjacent | 72 Migrating from custom webviewkit bridge to catalyst hooks; 16 Generated iOS Project Signing and Persistence | 10.526 | True |
| adjacent:adj-099 | Does the Catalyst starter include SAML 2.0 service-provider metadata generation? | authored_adjacent | 95 Offline Route Falls Back During catalyst start; 86 Catalyst Runtime Generations | 10.307 | True |
| adjacent:adj-106 | Can a Catalyst app render a MIDI score into a digital audio workstation? | authored_adjacent | 117 Camera, Microphone and File Inputs in Web Content (1.3.3+); 124 Project structure — current starter | 10.278 | True |
| adjacent:adj-097 | How do I configure Play Integrity's classic API verdict verification as a built-in Catalyst plugin? | authored_adjacent | 89 Custom Vite plugins — buildConfig.js; 114 Script Integrity (SRI) — SCRIPT_INTEGRITY_ENABLE (1.3.1+) | 9.944 | True |
| adjacent:adj-096 | Can a Catalyst iOS app enroll in Apple DeviceCheck token attestation through a hook? | authored_adjacent | 104 On-Device AI (catalyst-ai) — Setup & Engines; 106 On-Device AI — Architecture & Security | 9.894 | True |
| adjacent:adj-011 | Which Catalyst package verifies Google Play Billing purchase tokens? | authored_adjacent | 15 Catalyst Native Release Flow (1.2.0+); 100 NATIVE-010 iOS bundle id with an underscore (1.2.0) | 9.842 | True |

## Reproduce

Run generate.py, make-prototype.py, replay.cjs, score.py and report.py in that order. Use Node v22.23.2 with SQLite FTS5 and Python with NumPy. The frozen public shard manifests contain source line ranges and Git blob IDs. Raw queries, rankings, all style/condition metrics, confidence intervals and paired cutoff deltas are included. No repository code was edited.
