# How to call query_knowledge (the search is keyword-based, not semantic)

The knowledge base is searched by words (full-text search, stemmed: "params" matches "param").
It does NOT understand meaning, so "know if offline" will not find "useNetworkStatus".
You are the one who knows the meaning. Write the call so the right words are in it.

1. `query`: the user's question in one plain sentence (for display).
2. `keywords`: 4-8 terms, mixed:
   - the likely Catalyst API / hook / file / config names (useCamera, serverFetcher, setMetaData, config.json ...)
   - the user's own nouns and verbs
   - synonyms and the technical word for the same idea (offline -> network, connectivity; vibrate -> haptic; photo -> camera;
     before server starts -> preServerInit, lifecycle)
3. Use one idea per call. Ask again with different keywords if the answer looks unrelated; do not stop at the first hit.
4. If the answer is about something else (a different feature, an old version), treat it as a miss. Do not build on it.
5. Never invent API names you are not fairly sure exist; prefer descriptive words over guessed names.
