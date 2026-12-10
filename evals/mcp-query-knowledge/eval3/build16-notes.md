### Separate 16-pair build/fix tranche

Both arms used the shipped MCP registration and changed only the prompt guidance. The runner identified the model family as Gemini and did not expose the exact revision. The shipped arm made 29 total MCP calls, 26 of them query_knowledge. The improved arm made 33 total calls, 32 of them query_knowledge.

Both arms found a labeled entry on the first query for 14/15 supported tasks and eventually found one for 15/15. A labeled entry ranked first on the first call in 12/15 shipped tasks and 14/15 improved tasks. The improved arm used six more retrieval calls and covered the same supported tasks. On the one unsupported background-upload task, the shipped arm got titles on all three calls and the improved arm on all six. Both final answers said the wrapper lacked that capability.

The export contains 336 query_knowledge rows. One returned title could not be mapped to the frozen KB and was excluded from text judging. The other rows produced 322 unique judge items after deduplication. The log records a next action after each call and a text excerpt for each mapped result. The judges read the full frozen KB body. This measures retrieval and logged agent behavior; it does not verify scaffold patches or successful builds. Codex spot-checked 33 items (10.2%), with 11 judged relevant. Independent judge coverage and agreement are reported separately for this tranche.

Only two build/fix calls repeated the complete task verbatim, had a KB result, and qualified for the perturbation replay. Both came from the shipped arm. Those replays do not support an arm-to-arm comparison.
