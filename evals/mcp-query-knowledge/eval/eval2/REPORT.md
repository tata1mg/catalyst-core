# Catalyst MCP retrieval eval 2

Evaluated 1,358 questions against both unmodified `query_knowledge` handlers with the same 131-entry PR688 knowledge base. The four fully crossed conditions use the same question text. The plain condition omits `keywords`. The agent condition supplies the frozen keyword arrays in `questions.jsonl`.

- **Plain input.** Main hit@6 0.1%; specificity 100.0% (0/310 negatives returned entries). PR688 hit@6 78.5%; specificity 8.7% (283/310 negatives returned entries).
- **Agent keywords.** Main hit@6 42.8%; specificity 83.5% (51/310 negatives returned entries). PR688 hit@6 78.8%; specificity 8.7% (283/310 negatives returned entries).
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

| Style | Run | Recall@1 | Recall@3 | Recall@6 | Hit@6 | MRR | nDCG@6 | Empty | Wrong only |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| overall | old_plain | 0.0 [0.0, 0.1] | 0.0 [0.0, 0.1] | 0.0 [0.0, 0.1] | 0.1 [0.0, 0.3] | 0.1 [0.0, 0.3] | 0.1 [0.0, 0.2] | 99.9 [99.7, 100.0] | 0.0 [0.0, 0.0] |
| overall | old_agent | 27.7 [24.1, 31.3] | 36.5 [32.6, 40.1] | 40.0 [36.3, 43.6] | 42.8 [39.1, 46.3] | 36.9 [33.0, 40.4] | 36.4 [32.8, 39.8] | 46.4 [42.7, 50.0] | 10.8 [8.5, 13.3] |
| overall | new_plain | 51.9 [47.4, 56.2] | 67.1 [63.3, 70.6] | 74.0 [70.7, 76.9] | 78.5 [75.6, 81.3] | 67.7 [64.3, 70.9] | 67.1 [63.8, 70.0] | 0.1 [0.0, 0.3] | 21.4 [18.5, 24.3] |
| overall | new_agent | 51.2 [46.9, 55.7] | 67.9 [64.2, 71.4] | 74.3 [71.2, 77.3] | 78.8 [76.0, 81.5] | 67.5 [64.2, 70.7] | 67.1 [63.9, 70.2] | 0.1 [0.0, 0.3] | 21.1 [18.4, 24.0] |
| howto | old_plain | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 100.0 [100.0, 100.0] | 0.0 [0.0, 0.0] |
| howto | old_agent | 59.4 [51.8, 66.9] | 77.2 [70.2, 83.6] | 83.6 [77.4, 89.1] | 87.0 [80.9, 92.4] | 76.8 [70.2, 82.8] | 76.5 [70.1, 82.0] | 7.6 [3.8, 12.2] | 5.3 [2.3, 9.9] |
| howto | new_plain | 79.6 [74.2, 84.7] | 92.1 [87.9, 95.5] | 96.2 [93.1, 98.9] | 97.7 [94.7, 100.0] | 95.2 [91.7, 98.1] | 93.6 [90.3, 96.5] | 0.0 [0.0, 0.0] | 2.3 [0.0, 5.3] |
| howto | new_agent | 78.1 [72.4, 83.7] | 92.9 [88.9, 96.2] | 96.2 [92.7, 98.9] | 97.7 [94.7, 100.0] | 94.3 [90.8, 97.3] | 93.1 [89.6, 96.0] | 0.0 [0.0, 0.0] | 2.3 [0.0, 5.3] |
| no_overlap | old_plain | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 100.0 [100.0, 100.0] | 0.0 [0.0, 0.0] |
| no_overlap | old_agent | 0.4 [0.0, 1.1] | 0.4 [0.0, 1.1] | 0.4 [0.0, 1.1] | 0.8 [0.0, 2.3] | 0.8 [0.0, 2.3] | 0.5 [0.0, 1.4] | 87.8 [81.7, 93.1] | 11.5 [6.1, 17.6] |
| no_overlap | new_plain | 4.6 [1.5, 8.4] | 8.4 [3.8, 13.4] | 15.6 [9.9, 21.8] | 19.1 [12.2, 26.7] | 9.3 [5.3, 13.7] | 10.2 [6.3, 14.6] | 0.8 [0.0, 2.3] | 80.2 [73.3, 87.0] |
| no_overlap | new_agent | 5.0 [1.9, 8.8] | 8.8 [4.6, 13.7] | 15.6 [9.9, 21.8] | 19.1 [12.2, 26.7] | 9.9 [5.8, 14.8] | 10.5 [6.5, 15.0] | 0.8 [0.0, 2.3] | 80.2 [73.3, 87.0] |
| synonym | old_plain | 0.4 [0.0, 1.1] | 0.4 [0.0, 1.1] | 0.4 [0.0, 1.1] | 0.8 [0.0, 2.3] | 0.8 [0.0, 2.3] | 0.5 [0.0, 1.4] | 99.2 [97.7, 100.0] | 0.0 [0.0, 0.0] |
| synonym | old_agent | 9.4 [5.0, 14.4] | 12.0 [6.9, 17.7] | 13.9 [8.4, 19.8] | 15.3 [9.2, 22.1] | 12.7 [7.5, 18.6] | 12.4 [7.5, 18.1] | 76.3 [68.7, 83.2] | 8.4 [3.8, 13.7] |
| synonym | new_plain | 36.3 [28.9, 43.5] | 54.7 [46.8, 62.5] | 63.7 [56.4, 71.2] | 69.5 [61.8, 77.1] | 52.8 [45.5, 59.8] | 53.2 [46.4, 60.1] | 0.0 [0.0, 0.0] | 30.5 [22.9, 38.2] |
| synonym | new_agent | 36.6 [29.5, 43.9] | 55.5 [47.3, 63.4] | 63.4 [56.1, 71.0] | 68.7 [61.1, 76.3] | 53.2 [45.8, 60.5] | 53.4 [46.7, 60.3] | 0.0 [0.0, 0.0] | 31.3 [23.7, 38.9] |
| symptom | old_plain | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 100.0 [100.0, 100.0] | 0.0 [0.0, 0.0] |
| symptom | old_agent | 24.4 [17.7, 30.9] | 35.2 [27.1, 43.1] | 37.9 [29.8, 45.8] | 42.0 [33.6, 50.4] | 34.7 [26.9, 42.1] | 33.9 [26.4, 41.2] | 42.0 [33.6, 50.4] | 16.0 [9.9, 22.1] |
| symptom | new_plain | 51.0 [43.4, 58.8] | 70.9 [63.6, 77.6] | 78.4 [72.0, 84.5] | 84.7 [78.6, 90.1] | 70.3 [63.6, 76.9] | 69.7 [63.2, 75.8] | 0.0 [0.0, 0.0] | 15.3 [9.9, 21.4] |
| symptom | new_agent | 48.5 [40.8, 56.1] | 70.7 [63.5, 77.5] | 77.9 [71.4, 83.8] | 85.5 [79.4, 90.8] | 68.9 [62.3, 75.3] | 68.5 [61.8, 74.5] | 0.0 [0.0, 0.0] | 14.5 [9.2, 20.6] |
| vague | old_plain | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 100.0 [100.0, 100.0] | 0.0 [0.0, 0.0] |
| vague | old_agent | 19.3 [13.1, 26.2] | 23.4 [16.4, 30.8] | 23.8 [16.8, 31.3] | 26.0 [18.3, 34.4] | 23.7 [16.7, 31.2] | 23.0 [16.2, 30.5] | 64.9 [56.5, 73.3] | 9.2 [4.6, 13.7] |
| vague | new_plain | 57.5 [50.1, 65.0] | 75.2 [68.4, 81.6] | 82.6 [76.7, 88.2] | 88.5 [83.2, 93.9] | 75.9 [69.7, 82.1] | 74.6 [68.7, 80.1] | 0.0 [0.0, 0.0] | 11.5 [6.1, 16.8] |
| vague | new_agent | 57.5 [50.4, 65.0] | 75.4 [69.0, 81.8] | 81.8 [75.8, 87.5] | 87.8 [82.4, 93.1] | 75.4 [69.1, 81.2] | 74.2 [68.2, 79.7] | 0.0 [0.0, 0.0] | 12.2 [6.9, 17.6] |
| rambling | old_plain | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 100.0 [100.0, 100.0] | 0.0 [0.0, 0.0] |
| rambling | old_agent | 51.8 [43.4, 59.4] | 65.9 [57.8, 73.2] | 75.6 [68.2, 82.2] | 78.6 [71.0, 85.5] | 67.3 [59.7, 74.2] | 67.8 [60.6, 74.4] | 13.7 [8.4, 19.8] | 7.6 [3.8, 13.0] |
| rambling | new_plain | 67.6 [60.3, 74.4] | 85.4 [80.3, 90.2] | 91.9 [87.9, 95.4] | 96.2 [92.4, 99.2] | 86.1 [80.9, 90.6] | 85.0 [80.4, 89.0] | 0.0 [0.0, 0.0] | 3.8 [0.8, 7.6] |
| rambling | new_agent | 69.1 [61.8, 75.8] | 86.5 [81.4, 91.1] | 93.4 [89.6, 96.7] | 96.9 [93.9, 99.2] | 87.0 [82.0, 91.2] | 86.5 [82.1, 90.5] | 0.0 [0.0, 0.0] | 3.1 [0.8, 6.1] |
| typo | old_plain | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 100.0 [100.0, 100.0] | 0.0 [0.0, 0.0] |
| typo | old_agent | 33.1 [25.6, 40.8] | 44.5 [36.4, 52.7] | 48.6 [40.3, 56.6] | 52.7 [43.5, 61.1] | 45.6 [37.6, 53.7] | 44.4 [36.6, 52.1] | 35.1 [26.7, 43.5] | 12.2 [6.9, 18.3] |
| typo | new_plain | 70.9 [64.1, 77.4] | 82.2 [76.0, 87.7] | 90.1 [85.1, 94.3] | 93.1 [88.5, 96.9] | 87.2 [81.8, 92.0] | 85.3 [80.2, 89.8] | 0.0 [0.0, 0.0] | 6.9 [3.1, 11.5] |
| typo | new_agent | 68.2 [61.3, 75.1] | 83.7 [77.9, 88.7] | 90.5 [85.9, 94.7] | 93.1 [88.5, 96.9] | 85.7 [80.3, 90.4] | 84.7 [79.6, 89.4] | 0.0 [0.0, 0.0] | 6.9 [3.1, 11.5] |
| agent | old_plain | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] | 100.0 [100.0, 100.0] | 0.0 [0.0, 0.0] |
| agent | old_agent | 24.0 [17.3, 30.5] | 33.3 [25.4, 41.0] | 36.4 [28.6, 44.0] | 40.5 [32.1, 48.1] | 33.5 [25.9, 40.8] | 32.8 [25.5, 40.0] | 43.5 [35.1, 51.9] | 16.0 [9.9, 22.9] |
| agent | new_plain | 47.6 [39.7, 55.2] | 68.1 [60.4, 75.3] | 73.4 [66.2, 80.3] | 79.4 [72.5, 86.3] | 65.3 [57.9, 72.3] | 65.1 [57.7, 71.6] | 0.0 [0.0, 0.0] | 20.6 [13.7, 27.5] |
| agent | new_agent | 46.9 [38.9, 54.6] | 69.3 [61.8, 76.5] | 75.7 [69.1, 82.4] | 81.7 [74.8, 88.5] | 66.0 [59.0, 72.4] | 66.4 [59.7, 72.6] | 0.0 [0.0, 0.0] | 18.3 [11.5, 25.2] |

## Confusion matrices

Counts are exact. Rates are percentages with 95% intervals.

| Style / cohort | Run | TP | FN | FP | TN | Precision | Recall | Specificity | Empty |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| overall | old_plain | 1 | 1047 | 0 | 310 | 100.0 [100.0, 100.0] | 0.1 [0.0, 0.3] | 100.0 [100.0, 100.0] | 99.9 [99.8, 100.0] |
| overall | old_agent | 449 | 599 | 51 | 259 | 89.8 [87.6, 92.0] | 42.8 [39.1, 46.3] | 83.5 [79.7, 87.1] | 54.9 [52.1, 57.8] |
| overall | new_plain | 823 | 225 | 283 | 27 | 74.4 [73.4, 75.3] | 78.5 [75.6, 81.3] | 8.7 [5.8, 11.9] | 2.1 [1.4, 2.8] |
| overall | new_agent | 826 | 222 | 283 | 27 | 74.5 [73.5, 75.4] | 78.8 [76.0, 81.5] | 8.7 [5.8, 11.9] | 2.1 [1.4, 2.8] |
| howto | old_plain | 0 | 131 | 0 | 310 | — | 0.0 [0.0, 0.0] | 100.0 [100.0, 100.0] | 100.0 [100.0, 100.0] |
| howto | old_agent | 114 | 17 | 51 | 259 | 69.1 [64.2, 74.2] | 87.0 [80.9, 92.4] | 83.5 [79.7, 87.1] | 61.0 [58.0, 63.9] |
| howto | new_plain | 128 | 3 | 283 | 27 | 31.1 [30.2, 32.0] | 97.7 [94.7, 100.0] | 8.7 [5.8, 11.9] | 6.1 [4.1, 8.4] |
| howto | new_agent | 128 | 3 | 283 | 27 | 31.1 [30.2, 32.0] | 97.7 [94.7, 100.0] | 8.7 [5.8, 11.9] | 6.1 [4.1, 8.4] |
| no_overlap | old_plain | 0 | 131 | 0 | 310 | — | 0.0 [0.0, 0.0] | 100.0 [100.0, 100.0] | 100.0 [100.0, 100.0] |
| no_overlap | old_agent | 1 | 130 | 51 | 259 | 1.9 [0.0, 6.5] | 0.8 [0.0, 2.3] | 83.5 [79.7, 87.1] | 84.8 [81.6, 88.0] |
| no_overlap | new_plain | 25 | 106 | 283 | 27 | 8.1 [5.5, 10.9] | 19.1 [12.2, 26.7] | 8.7 [5.8, 11.9] | 6.3 [4.3, 8.6] |
| no_overlap | new_agent | 25 | 106 | 283 | 27 | 8.1 [5.5, 10.9] | 19.1 [12.2, 26.7] | 8.7 [5.8, 11.9] | 6.3 [4.3, 8.6] |
| synonym | old_plain | 1 | 130 | 0 | 310 | 100.0 [100.0, 100.0] | 0.8 [0.0, 2.3] | 100.0 [100.0, 100.0] | 99.8 [99.3, 100.0] |
| synonym | old_agent | 20 | 111 | 51 | 259 | 28.2 [19.0, 38.2] | 15.3 [9.2, 22.1] | 83.5 [79.7, 87.1] | 81.4 [78.0, 84.8] |
| synonym | new_plain | 91 | 40 | 283 | 27 | 24.3 [22.2, 26.4] | 69.5 [61.8, 77.1] | 8.7 [5.8, 11.9] | 6.1 [4.1, 8.4] |
| synonym | new_agent | 90 | 41 | 283 | 27 | 24.1 [22.0, 26.3] | 68.7 [61.1, 76.3] | 8.7 [5.8, 11.9] | 6.1 [4.1, 8.4] |
| symptom | old_plain | 0 | 131 | 0 | 310 | — | 0.0 [0.0, 0.0] | 100.0 [100.0, 100.0] | 100.0 [100.0, 100.0] |
| symptom | old_agent | 55 | 76 | 51 | 259 | 51.9 [44.6, 59.8] | 42.0 [33.6, 50.4] | 83.5 [79.7, 87.1] | 71.2 [67.6, 74.8] |
| symptom | new_plain | 111 | 20 | 283 | 27 | 28.2 [26.6, 29.7] | 84.7 [78.6, 90.1] | 8.7 [5.8, 11.9] | 6.1 [4.1, 8.4] |
| symptom | new_agent | 112 | 19 | 283 | 27 | 28.4 [26.8, 29.8] | 85.5 [79.4, 90.8] | 8.7 [5.8, 11.9] | 6.1 [4.1, 8.4] |
| vague | old_plain | 0 | 131 | 0 | 310 | — | 0.0 [0.0, 0.0] | 100.0 [100.0, 100.0] | 100.0 [100.0, 100.0] |
| vague | old_agent | 34 | 97 | 51 | 259 | 40.0 [31.2, 48.9] | 26.0 [18.3, 34.4] | 83.5 [79.7, 87.1] | 78.0 [74.4, 81.6] |
| vague | new_plain | 116 | 15 | 283 | 27 | 29.1 [27.6, 30.4] | 88.5 [83.2, 93.9] | 8.7 [5.8, 11.9] | 6.1 [4.1, 8.4] |
| vague | new_agent | 115 | 16 | 283 | 27 | 28.9 [27.4, 30.3] | 87.8 [82.4, 93.1] | 8.7 [5.8, 11.9] | 6.1 [4.1, 8.4] |
| rambling | old_plain | 0 | 131 | 0 | 310 | — | 0.0 [0.0, 0.0] | 100.0 [100.0, 100.0] | 100.0 [100.0, 100.0] |
| rambling | old_agent | 103 | 28 | 51 | 259 | 66.9 [61.7, 72.4] | 78.6 [71.0, 85.5] | 83.5 [79.7, 87.1] | 62.8 [59.6, 66.0] |
| rambling | new_plain | 126 | 5 | 283 | 27 | 30.8 [29.8, 31.8] | 96.2 [92.4, 99.2] | 8.7 [5.8, 11.9] | 6.1 [4.1, 8.4] |
| rambling | new_agent | 127 | 4 | 283 | 27 | 31.0 [30.0, 31.9] | 96.9 [93.9, 99.2] | 8.7 [5.8, 11.9] | 6.1 [4.1, 8.4] |
| typo | old_plain | 0 | 131 | 0 | 310 | — | 0.0 [0.0, 0.0] | 100.0 [100.0, 100.0] | 100.0 [100.0, 100.0] |
| typo | old_agent | 69 | 62 | 51 | 259 | 57.5 [50.9, 64.3] | 52.7 [43.5, 61.1] | 83.5 [79.7, 87.1] | 69.2 [65.5, 72.8] |
| typo | new_plain | 122 | 9 | 283 | 27 | 30.1 [28.8, 31.2] | 93.1 [88.5, 96.9] | 8.7 [5.8, 11.9] | 6.1 [4.1, 8.4] |
| typo | new_agent | 122 | 9 | 283 | 27 | 30.1 [28.9, 31.3] | 93.1 [88.5, 96.9] | 8.7 [5.8, 11.9] | 6.1 [4.1, 8.4] |
| agent | old_plain | 0 | 131 | 0 | 310 | — | 0.0 [0.0, 0.0] | 100.0 [100.0, 100.0] | 100.0 [100.0, 100.0] |
| agent | old_agent | 53 | 78 | 51 | 259 | 51.0 [43.7, 58.9] | 40.5 [32.1, 48.1] | 83.5 [79.7, 87.1] | 71.7 [68.0, 75.3] |
| agent | new_plain | 104 | 27 | 283 | 27 | 26.9 [25.0, 28.6] | 79.4 [72.5, 86.3] | 8.7 [5.8, 11.9] | 6.1 [4.1, 8.4] |
| agent | new_agent | 107 | 24 | 283 | 27 | 27.4 [25.7, 29.1] | 81.7 [74.8, 88.5] | 8.7 [5.8, 11.9] | 6.1 [4.1, 8.4] |
| off_topic | old_plain | 0 | 0 | 0 | 200 | — | — | 100.0 [100.0, 100.0] | 100.0 [100.0, 100.0] |
| off_topic | old_agent | 0 | 0 | 11 | 189 | 0.0 [0.0, 0.0] | — | 94.5 [91.0, 97.5] | 94.5 [91.0, 97.5] |
| off_topic | new_plain | 0 | 0 | 173 | 27 | 0.0 [0.0, 0.0] | — | 13.5 [9.0, 18.5] | 13.5 [9.0, 18.5] |
| off_topic | new_agent | 0 | 0 | 173 | 27 | 0.0 [0.0, 0.0] | — | 13.5 [9.0, 18.5] | 13.5 [9.0, 18.5] |
| adjacent | old_plain | 0 | 0 | 0 | 110 | — | — | 100.0 [100.0, 100.0] | 100.0 [100.0, 100.0] |
| adjacent | old_agent | 0 | 0 | 40 | 70 | 0.0 [0.0, 0.0] | — | 63.6 [54.5, 72.7] | 63.6 [54.5, 72.7] |
| adjacent | new_plain | 0 | 0 | 110 | 0 | 0.0 [0.0, 0.0] | — | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] |
| adjacent | new_agent | 0 | 0 | 110 | 0 | 0.0 [0.0, 0.0] | — | 0.0 [0.0, 0.0] | 0.0 [0.0, 0.0] |

Paired PR688 minus main across all queries, in percentage points:

| Input | Δ hit@1 | Δ hit@3 | Δ hit@6 | Δ MRR | Δ nDCG@6 | Δ wrong only | Δ specificity |
| --- | --- | --- | --- | --- | --- | --- | --- |
| plain | 61.1 [57.0, 64.8] | 73.0 [69.8, 76.1] | 78.4 [75.5, 81.2] | 67.7 [64.2, 70.8] | 67.0 [63.7, 70.0] | 21.4 [18.5, 24.3] | -91.3 [-94.2, -88.1] |
| agent | 27.0 [22.7, 31.6] | 34.3 [30.3, 38.4] | 36.0 [32.0, 40.0] | 30.7 [27.0, 34.5] | 30.7 [27.1, 34.4] | 10.3 [6.6, 13.8] | -74.8 [-79.4, -70.3] |

## External sanity check

Ran the same PR688 FTS OR expression and Porter/Unicode61 tokenizer on the complete BEIR SciFact test set (5,183 abstracts, 300 judged test queries, 339 relevance judgments). The corpus, query and qrel Git blob hashes match the fetched mirror. No Catalyst migration filtering or tags apply in SciFact. We kept the PR688 title weight and ran equal weights as a sensitivity check. [BEIR dataset](https://huggingface.co/datasets/BeIR/scifact) · [Data mirror](https://github.com/Jonas-Gustafsson/retrieval-evaluation-thesis/tree/main/data/raw/scifact) · [Published reference, Table 3](https://ehsk.github.io/assets/pdf/SIGIR_2024__BEIR_Resource.pdf)

| Method | nDCG@10 | 95% CI |
| --- | --- | --- |
| PR688 query builder + SQLite FTS5, title weight 8 | 0.692 | 0.646–0.735 |
| Same SQLite retriever, title weight 1 | 0.688 | 0.643–0.731 |
| Published Lucene BM25 multifield reference | 0.665 | — |

The weighted result is about 0.027 above the reference, which is inside the query-bootstrap interval. This is a sanity check, with different tokenization, BM25 internals and scoring from the published Lucene setup. SciFact ranking tests top-k relevance; it does not validate Catalyst abstention or prove relevance labels are complete.

## Twenty highest-priority PR688 misses

Ranked by loss of a previously relevant result, then by nonempty misses with more returned context. One query per source entry. Old rank is on the same input condition. Inspect raw results for omitted matches.

| ID | Input | Query | Expected | Old rank | New returned | New top two |
| --- | --- | --- | --- | --- | --- | --- |
| p060-rambling | agent | I’m wiring up a page and have been jumping between examples. How do I use useSafeArea to pad around the notch in edge-to-edge mode? I’m trying to leave a note for the next person who has to maintain it. | 60 useSafeArea — return shape | 1 | 6 | 37 Real WEBVIEW_CONFIG Example; 77 Native Hooks — Full List and Standard Interface |
| p119-typo | agent | what should i verify when uprgading catalyst-core 1.2.x to 1.3.3 pls | 119 Upgrading catalyst-core 1.2.x to 1.3.0 through 1.3.3 | 1 | 6 | 117 Camera, Microphone and File Inputs in Web Content (1.3.3+); 19 FLAG_SECURE Android Behavior |
| p126-symptom | agent | Our old app depends on @tata1mg/router and @loadable/component and needs a current setup. | 126 Upgrading from catalyst-core 0.2.x (webpack) to the current runtime | 1 | 6 | 92 React and react-router versions; 90 Router imports — catalyst-core and react-router |
| p099-agent | agent | Find the relevant framework guidance. Signed release refuses the URL that worked for a debug build. | 99 NATIVE-001 release points at a local or private host (1.2.0); 15 Catalyst Native Release Flow (1.2.0+) | 4 | 6 | 98 NATIVE-003 release refuses a placeholder app id (1.2.0); 39 WEBVIEW_CONFIG Required Fields |
| p100-agent | agent | Find the relevant framework guidance. The same app identity works on Android but fails before the iOS build. | 100 NATIVE-010 iOS bundle id with an underscore (1.2.0); 39 WEBVIEW_CONFIG Required Fields | 4 | 6 | 86 Catalyst Runtime Generations; 0 Catalyst Framework Philosophy |
| p111-symptom | agent | We moved from 1.1 and need the new package scripts for signing and releasing. | 111 Upgrading catalyst-core 1.1.x to 1.2.0 | 5 | 6 | 16 Generated iOS Project Signing and Persistence; 86 Catalyst Runtime Generations |
| p014-howto | agent | How does npm run ios choose a target and build an app? | 14 iOS Build Pipeline | 6 | 6 | 102 Debug build no longer installs on the connected phone (1.2.0); 124 Project structure — current starter |
| p000-no_overlap | agent | Identical frontend packaged across handset ecosystems plus desktop browsing | 0 Catalyst Framework Philosophy | — | 6 | 67 Mono-repository apps and the MCP server; 2 Catalyst Competitive Advantage |
| p002-no_overlap | agent | Which workloads benefit from matching interface layouts and remote publication of visual changes | 2 Catalyst Competitive Advantage | — | 6 | 124 Project structure — current starter; 50 Native Hooks — Overview & Common Interface |
| p003-no_overlap | agent | Why does initial embedded browser boot lag and could warming it help | 3 Known Performance Gap: WebView Cold Start | — | 6 | 70 SSR pipeline — full request flow; 25 Security Check Flow |
| p004-no_overlap | agent | What ladder links calls loopback transfers substitutes | 4 Tri-Transport System | — | 6 | 106 On-Device AI — Architecture & Security; 54 useIntent — return shape |
| p005-synonym | agent | native dispatch categories | 5 Operation Type Selection | — | 6 | 6 Intent Size Limits; 33 Silent Intent Failure on Size Exceeded |
| p007-no_overlap | agent | Where does an unapproved destination launch when tapped inside the embedded page | 7 External Domain Handling; 41 accessControl Config | — | 6 | 70 SSR pipeline — full request flow; 25 Security Check Flow |
| p008-no_overlap | agent | Trace browser invocation through handset annotation to webpage | 8 Android Bridge Flow | — | 6 | 75 OpenTelemetry Setup in Catalyst; 115 OpenTelemetry Error Sampling — errorSampling (1.3.0+) |
| p009-no_overlap | agent | Trace embedded webpage command through Apple handset and back to its caller | 9 iOS Bridge Flow | — | 6 | 75 OpenTelemetry Setup in Catalyst; 8 Android Bridge Flow |
| p010-howto | plain | How should Android bridge callbacks serialize data safely? | 10 Android Bridge Security | — | 6 | 8 Android Bridge Flow; 9 iOS Bridge Flow |
| p011-no_overlap | agent | Which checks reject malformed envelopes before wiring Apple handset replies | 11 iOS Bridge Security | — | 6 | 106 On-Device AI — Architecture & Security; 104 On-Device AI (catalyst-ai) — Setup & Engines |
| p012-howto | agent | Where is WEBVIEW_CONFIG defined and what does it contain? | 12 WEBVIEW_CONFIG Location and Schema; 39 WEBVIEW_CONFIG Required Fields | — | 6 | 63 moduleAliases — Required Path Aliases in package.json; 41 accessControl Config |
| p013-no_overlap | agent | Walk through handset toolchain provisioning choosing simulator versus attached hardware | 13 Android Build Pipeline | — | 6 | 117 Camera, Microphone and File Inputs in Web Content (1.3.3+); 16 Generated iOS Project Signing and Persistence |
| p016-no_overlap | agent | Where should certificates choices live across workspace rebuilds | 16 Generated iOS Project Signing and Persistence | — | 6 | 5 Operation Type Selection; 102 Debug build no longer installs on the connected phone (1.2.0) |

## Twenty highest-priority PR688 false positives

Negative questions with a result that main did not return are first, then larger result sets and adjacent topics. There is no comparable calibrated confidence score. One row per question.

| ID | Input | Cohort | Query | Old returned | New returned | New top two |
| --- | --- | --- | --- | --- | --- | --- |
| adj-001 | agent | adjacent | Which Catalyst hook scans advertisements from nearby Bluetooth Low Energy heart-rate sensors? | 0 | 6 | 72 Migrating from custom webviewkit bridge to catalyst hooks; 115 OpenTelemetry Error Sampling — errorSampling (1.3.0+) |
| adj-002 | agent | adjacent | How does Catalyst ask for Android's Bluetooth scan and connect permissions separately? | 0 | 6 | 29 Frida Detection Port Scan; 102 Debug build no longer installs on the connected phone (1.2.0) |
| adj-003 | agent | adjacent | Where does a Catalyst page subscribe to BLE GATT characteristic notifications? | 0 | 6 | 83 notifications Config — Required to Enable Android Permission; 84 Notification Sound File — Required Asset for Android Build |
| adj-004 | plain | adjacent | Can I advertise a custom BLE service from the iPhone wrapper with a Catalyst hook? | 0 | 6 | 72 Migrating from custom webviewkit bridge to catalyst hooks; 104 On-Device AI (catalyst-ai) — Setup & Engines |
| adj-005 | agent | adjacent | How do I keep a paired BLE thermometer connected after the Catalyst app is suspended? | 0 | 6 | 16 Generated iOS Project Signing and Persistence; 118 iOS Device Family — WEBVIEW_CONFIG.ios.deviceFamily (1.3.2+) |
| adj-006 | agent | adjacent | What Catalyst configuration discovers Bluetooth Classic barcode scanners? | 0 | 6 | 20 allowBackup Configuration; 32 Custom Cache Implementation |
| adj-007 | plain | adjacent | How does a Catalyst app negotiate the BLE MTU before sending a large packet? | 0 | 6 | 113 CSP Nonce — CSP_NONCE_ENABLE (1.3.0+); 4 Tri-Transport System |
| adj-008 | plain | adjacent | Which native bridge API writes a byte array to a BLE characteristic with acknowledgment? | 0 | 6 | 57 useNotification — return shape; 62 Imperative APIs (non-hook) |
| adj-010 | agent | adjacent | Is there a built-in Catalyst queue for pending Bluetooth writes during reconnect? | 0 | 6 | 95 Offline Route Falls Back During catalyst start; 66 Route Offline Snapshots - Online Recovery Behavior |
| adj-011 | plain | adjacent | Which Catalyst package verifies Google Play Billing purchase tokens? | 0 | 6 | 15 Catalyst Native Release Flow (1.2.0+); 19 FLAG_SECURE Android Behavior |
| adj-012 | plain | adjacent | How do I restore StoreKit 2 in-app purchases from a Catalyst screen? | 0 | 6 | 65 Offline Fallback — public/offline.html; 107 HTML Splash Screen (1.0.2) |
| adj-013 | plain | adjacent | Can a Catalyst app present the Apple Pay payment sheet using a built-in hook? | 0 | 6 | 106 On-Device AI — Architecture & Security; 105 On-Device AI — Choosing Gemma 4 E2B or Apple Foundation Models |
| adj-014 | agent | adjacent | How do I configure Google Pay merchant credentials in Catalyst? | 0 | 6 | 20 allowBackup Configuration; 15 Catalyst Native Release Flow (1.2.0+) |
| adj-015 | plain | adjacent | What Catalyst API returns a subscription's introductory offer eligibility? | 0 | 6 | 66 Route Offline Snapshots - Online Recovery Behavior; 14 iOS Build Pipeline |
| adj-016 | agent | adjacent | How can I reconcile a refund webhook against Catalyst's payment transaction model? | 0 | 6 | 105 On-Device AI — Choosing Gemma 4 E2B or Apple Foundation Models; 104 On-Device AI (catalyst-ai) — Setup & Engines |
| adj-017 | plain | adjacent | Which Catalyst API supports deferred Play Billing purchases while a payment is pending? | 0 | 6 | 69 renderToPipeableStream in catalyst — how and why; 100 NATIVE-010 iOS bundle id with an underscore (1.2.0) |
| adj-018 | agent | adjacent | How do I start a Razorpay checkout from a Catalyst-native payment module? | 0 | 6 | 63 moduleAliases — Required Path Aliases in package.json; 124 Project structure — current starter |
| adj-019 | plain | adjacent | Where does Catalyst expose App Store transaction history to a page? | 0 | 6 | 108 WebMCP (experimental, 1.0.2) — Setup; 109 WebMCP — Authoring Tools (route tool, useTool, errors) |
| adj-020 | agent | adjacent | Does Catalyst have a hook for contactless tap-to-pay on a supported handset? | 0 | 6 | 97 ERR_REQUIRE_ESM importing catalyst-core/hooks on Node 20; 77 Native Hooks — Full List and Standard Interface |
| adj-021 | plain | adjacent | Which Catalyst hook prompts for Face ID using Apple's LocalAuthentication API? | 0 | 6 | 104 On-Device AI (catalyst-ai) — Setup & Engines; 57 useNotification — return shape |

## Reproduce

From this directory, with Node 22.16 or newer:

```sh
python3 dataset.py
node run-eval.cjs
python3 report.py
```

The main handler comes from the original harness’s frozen `../old/` copy. Both variants use the PR688 schema and seeder against separate in-memory databases. GitHub fallback is disabled so it cannot mask a retrieval miss. During this run, 80 attempts were blocked.

- Node v22.23.2, SQLite 3.51.3.
- KB SHA-256 `cb164416a218a0b60bf3745d2e4629a6fb5212f4c2d79f6345737b2b31fb6a34`
- Questions SHA-256 `02d6fbc8e6fa6b2aff448b80997543e757783da41cbd619b29d432c5d03dd10e`
- Main handler SHA-256 `9688685d67287895507f8f9c93b1443ed197bfabdec080f82999f2725a890cda`
- PR688 handler SHA-256 `3bc5c0400c571e6ba6d5804c5ca40948ad312ba57a0a9ae648cf82d5653f33e4`
