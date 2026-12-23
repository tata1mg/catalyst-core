// describe/it/expect come from vitest's `globals: true` config (see vitest.config.mjs).
const { classifyIntent }: typeof import("../lib/intent.js") = require("../lib/intent.js")

describe("classifyIntent()", () => {
    // #275: a bare "issue" used to classify as feedback and start the GitHub issue flow.
    it.each([
        "I have an issue with routing not working",
        "there is an issue with my clientFetcher",
        "why does this issue happen after hydration?",
    ])("treats %j as a debug question, not feedback", (query) => {
        const result = classifyIntent(query)
        expect(result.intents).not.toContain("feedback")
        expect(result.primary).toBe("debug")
    })

    it.each([
        "create an issue on GitHub",
        "create a GitHub issue for this",
        "please open an issue",
        "raise an issue about the router",
        "file an issue for this bug",
        "open a pull request with the fix",
        "I want to submit a bug report",
    ])("treats %j as feedback", (query) => {
        expect(classifyIntent(query).primary).toBe("feedback")
    })
})
