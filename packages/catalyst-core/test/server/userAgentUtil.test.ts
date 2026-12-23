import { describe, expect, it } from "vitest"
import {
    getUserAgentDetails,
    isBotUserAgent,
    STATUS_CAKE_USER_AGENT_MOBILE,
} from "../../src/server/utils/userAgentUtil.js"

// Bot detection consumed by handler.jsx's _renderMarkUp to decide the
// no-JS SSR path (#348 coverage).

describe("getUserAgentDetails", () => {
    it("flags Googlebot", () => {
        const d: any = getUserAgentDetails(
            "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"
        )
        expect(d.googleBot).toBe("Googlebot")
        expect(d.aiBot).toBeNull()
        expect(d.statusCakeBot).toBeNull()
    })

    it("flags an AI crawler (ClaudeBot)", () => {
        const d: any = getUserAgentDetails("Mozilla/5.0 (compatible; ClaudeBot/1.0)")
        expect(d.aiBot).toBe("ClaudeBot")
        expect(d.googleBot).toBeNull()
    })

    it("flags the StatusCake mobile pagespeed monitor via the exported constant", () => {
        const d: any = getUserAgentDetails(`something ${STATUS_CAKE_USER_AGENT_MOBILE} else`)
        expect(d.statusCakeBot).toBe("StatusCake Pagespeed Mobile")
    })

    it("returns null bot fields and parsed UA details for a normal browser", () => {
        const d: any = getUserAgentDetails(
            "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15"
        )
        expect(d.googleBot).toBeNull()
        expect(d.aiBot).toBeNull()
        expect(d.statusCakeBot).toBeNull()
        // ua-parser-js fields are merged in
        expect(d.browser).toBeDefined()
        expect(d.os).toBeDefined()
    })

    it("does not throw on an empty user-agent string", () => {
        expect(() => getUserAgentDetails("")).not.toThrow()
        const d: any = getUserAgentDetails("")
        expect(d.googleBot).toBeNull()
    })

    it("isBotUserAgent matches getUserAgentDetails bot flags across UAs and empty strings", () => {
        const samples = [
            "",
            "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15",
            "Mozilla/5.0 (Linux; Android 10; K) Chrome/120.0.0.0 Mobile Safari/537.36",
            "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
            "Mediapartners-Google",
            "AdsBot-Google-Mobile",
            "Mozilla/5.0 (compatible; ClaudeBot/1.0)",
            "GPTBot/1.0",
            "PerplexityBot/1.0",
            "bingbot/2.0",
            "meta-externalagent/1.1",
            `something ${STATUS_CAKE_USER_AGENT_MOBILE} else`,
            "StatusCake",
        ]
        for (const ua of samples) {
            const d: any = getUserAgentDetails(ua)
            expect(isBotUserAgent(ua)).toBe(Boolean(d.googleBot || d.aiBot || d.statusCakeBot))
        }
    })

    it("returns independent shallow copies so mutating a cached result does not leak", () => {
        const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0"
        const first: any = getUserAgentDetails(ua)
        first.googleBot = "MUTATED"
        const second: any = getUserAgentDetails(ua)
        expect(second.googleBot).toBeNull()
    })
})
