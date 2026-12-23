import parser from "ua-parser-js"

const googleBots = {
    "APIs-Google": "APIs-Google",
    AdSense: "Mediapartners-Google",
    "AdsBot Mobile Web Android": "AdsBot-Google-Mobile",
    "AdsBot Mobile Web": "AdsBot-Google-Mobile",
    AdsBot: "AdsBot-Google",
    "Mobile AdSense": "Mediapartners-Google",
    "Mobile Apps Android": "AdsBot-Google-Mobile-Apps",
    Feedfetcher: "FeedFetcher-Google",
    "Google Read Aloud": "Google-Read-Aloud",
    "Duplex on the Web": "DuplexWeb-Google",
    "Google Favicon": "Google Favicon",
    "Web Light": "googleweblight",
    "Amp crawler": "Google-AMPHTM",
    Googlebot: "Googlebot",
    "Google Inspection Tool": "Google-InspectionTool",
    "Google Agent": "Google-Agent",
}

// AI Crawler bots - for improved SEO with AI search engines
const aiCrawlerBots = {
    // OpenAI/ChatGPT bots
    GPTBot: "GPTBot",
    "ChatGPT-User": "ChatGPT-User",
    "OAI-SearchBot": "OAI-SearchBot",

    // Anthropic/Claude bots
    ClaudeBot: "ClaudeBot",
    "Claude-User": "Claude-User",
    "Claude-SearchBot": "Claude-SearchBot",

    // Perplexity bots
    PerplexityBot: "PerplexityBot",
    "Perplexity-User": "Perplexity-User",

    // Microsoft Bing bot (also powers Bing Chat/Copilot)
    Bingbot: "bingbot",

    // Meta Crawler bot
    MetaBot: "meta-externalagent",
}

// StatusCake synthetic monitoring user agents.
// STATUS_CAKE_USER_AGENT_MOBILE matches the mobile pagespeed monitor — kept as a
// named export so apps that compare UAs directly (mweb's document.js, App/index.js)
// can import the same constant catalyst uses for its bot detection.
export const STATUS_CAKE_USER_AGENT_MOBILE = "StatusCake_Pagespeed_Indev"
const statusCakeBots = {
    "StatusCake Pagespeed Mobile": STATUS_CAKE_USER_AGENT_MOBILE,
    StatusCake: "StatusCake",
}

const escapeRegExp = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

const allBotTokens = [
    ...Object.values(googleBots),
    ...Object.values(aiCrawlerBots),
    ...Object.values(statusCakeBots),
]
const ANY_BOT_RE = new RegExp(allBotTokens.map(escapeRegExp).join("|"))

// Bounded LRU cache for ua-parser-js results (callers receive a shallow copy).
const UA_CACHE_MAX = 1024
const uaParseCache = new Map()

function parseUserAgentCached(ua) {
    const cached = uaParseCache.get(ua)
    if (cached !== undefined) {
        uaParseCache.delete(ua)
        uaParseCache.set(ua, cached)
        return cached
    }
    const parsed = parser(ua)
    if (uaParseCache.size >= UA_CACHE_MAX) {
        uaParseCache.delete(uaParseCache.keys().next().value)
    }
    uaParseCache.set(ua, parsed)
    return parsed
}

/**
 * Fast bot check using a single pre-compiled RegExp without invoking ua-parser-js.
 * @param {string} ua - user agent
 * @return {boolean}
 */
export const isBotUserAgent = (ua) => Boolean(ua && ANY_BOT_RE.test(ua))

/**
 * check if user agent contains bot data
 * @param {string} ua - user agent
 * @return {string|null}
 */
const getGoogleBot = (ua) => {
    for (let key in googleBots) {
        if (ua.includes(googleBots[key])) return key
    }
    return null
}

const getAICrawlerBot = (ua) => {
    for (let key in aiCrawlerBots) {
        if (ua.includes(aiCrawlerBots[key])) return key
    }
    return null
}

const getStatusCakeBot = (ua) => {
    for (let key in statusCakeBots) {
        if (ua.includes(statusCakeBots[key])) return key
    }
    return null
}

/**
 * returns object which contains google bot and user-agent info
 * @param {string} ua - user agent
 * @return {object} - returns user agent
 */
export const getUserAgentDetails = (ua) => {
    const safeUa = ua || ""
    const agentDetails = parseUserAgentCached(safeUa)
    if (!ANY_BOT_RE.test(safeUa)) {
        return { ...agentDetails, googleBot: null, aiBot: null, statusCakeBot: null }
    }
    const googleBot = getGoogleBot(safeUa)
    const aiBot = getAICrawlerBot(safeUa)
    const statusCakeBot = getStatusCakeBot(safeUa)

    return { ...agentDetails, googleBot, aiBot, statusCakeBot }
}
