/**
 * Partial prerendering (PPR) helpers: shell cache, nonce placeholders, per-request
 * response guards and safe inline-script serialization.
 *
 * A PPR shell is built once per (pathname, app shell key) with prerenderToNodeStream and
 * replayed to every later request; the app itself is a postponed hole that resumes with
 * each request's data (see handler.tsx and web-router/components/PPR.tsx).
 */
import crypto from "node:crypto"

const toInt = (value: any, fallback: any) => {
    const n = Number(value)
    return Number.isFinite(n) && n > 0 ? n : fallback
}

// config.json → process.env. Off unless explicitly enabled: renderMode "ppr" routes take the
// classic path when PPR_ENABLE is not true, so it doubles as the production kill switch.
export const isPPREnabled = () =>
    (process.env.PPR_ENABLE as any) === true || process.env.PPR_ENABLE === "true"
export const PPR_SHELL_CACHE_MAX = () => toInt(process.env.PPR_SHELL_CACHE_MAX, 50)
// Shell prerenders allowed to run at the same time (each is a full React render).
// Static (full-page) cache: at most this many pages and this many bytes of HTML in memory.
// A page larger than the byte budget is not cached. Negative STATIC_PAGE_CACHE_MAX_BYTES means no
// byte budget.
export const STATIC_PAGE_CACHE_MAX = () => toInt(process.env.STATIC_PAGE_CACHE_MAX, 50)
export const STATIC_PAGE_CACHE_MAX_BYTES = () =>
    toInt(process.env.STATIC_PAGE_CACHE_MAX_BYTES, 64 * 1024 * 1024)
// A cached static page older than this is rendered again on its next request. Unset or 0 means
// pages stay until they are evicted or the server restarts.
export const STATIC_PAGE_CACHE_TTL_MS = () => toInt(process.env.STATIC_PAGE_CACHE_TTL_MS, 0)
export const PPR_SHELL_BUILDS_MAX = () => toInt(process.env.PPR_SHELL_BUILDS_MAX, 8)
// How long the prerender waits for the static parts before it is cut (the hole never settles).
export const PPR_PRERENDER_SETTLE_MS = () => toInt(process.env.PPR_PRERENDER_SETTLE_MS, 50)
// Upper bound for the resumed (dynamic) part; on timeout React hands the rest to the client.
export const PPR_RESUME_TIMEOUT_MS = () => toInt(process.env.PPR_RESUME_TIMEOUT_MS, 15000)
// React's progressiveChunkSize for the prerender (kept in the postponed state for the resume).
// Smaller values write large nested Suspense boundaries as their own segments, revealed one
// by one in tree order, instead of one hidden segment that shows only once it has fully
// arrived. Unset = React's default (12800 bytes).
export const PPR_PROGRESSIVE_CHUNK_SIZE = () => toInt(process.env.PPR_PROGRESSIVE_CHUNK_SIZE, undefined)

/** Bounded LRU of built shells. Keys come from the URL, so the bound also caps memory. */
type ShellCacheOptions = {
    maxEntries?: () => number
    /** Total size budget; negative means none. */
    maxBytes?: () => number
    sizeOf?: (value: any) => number
    /** Entries older than this many ms are dropped on read; 0 means no expiry. */
    maxAgeMs?: () => number
}

export class ShellCache {
    map: Map<string, any>
    inflight: Map<string, Promise<any>>
    epoch: number
    versions: Map<string, number>
    bytes: number
    maxEntries: () => number
    maxBytes: () => number
    sizeOf: (value: any) => number
    maxAgeMs: () => number
    storedAt: Map<string, number>

    constructor({
        maxEntries = PPR_SHELL_CACHE_MAX,
        maxBytes = () => -1,
        sizeOf = () => 0,
        maxAgeMs = () => 0,
    }: ShellCacheOptions = {}) {
        this.maxEntries = maxEntries
        this.maxBytes = maxBytes
        this.sizeOf = sizeOf
        this.maxAgeMs = maxAgeMs
        this.storedAt = new Map()
        this.bytes = 0
        this.map = new Map()
        this.inflight = new Map()
        // delete()/clear() bump these, so a build that started before them can't publish.
        this.epoch = 0
        this.versions = new Map()
    }
    token(key: string) {
        return `${this.epoch}:${this.versions.get(key) || 0}`
    }
    get(key: string) {
        const value = this.map.get(key)
        const maxAge = this.maxAgeMs()
        if (value && maxAge > 0 && Date.now() - (this.storedAt.get(key) ?? 0) >= maxAge) {
            this.remove(key)
            return undefined
        }
        if (value) {
            this.map.delete(key)
            this.map.set(key, value)
        }
        return value
    }
    remove(key: string) {
        if (!this.map.has(key)) return
        this.bytes -= this.sizeOf(this.map.get(key))
        this.map.delete(key)
        this.storedAt.delete(key)
    }
    set(key: string, value: any) {
        this.remove(key)
        const size = this.sizeOf(value)
        const maxBytes = this.maxBytes()
        if (maxBytes >= 0 && size > maxBytes) return
        this.map.set(key, value)
        this.storedAt.set(key, Date.now())
        this.bytes += size
        while (this.map.size > this.maxEntries() || (maxBytes >= 0 && this.bytes > maxBytes))
            this.remove(this.map.keys().next().value as string)
    }
    delete(key: string) {
        this.remove(key)
        this.inflight.delete(key)
        this.versions.set(key, (this.versions.get(key) || 0) + 1)
        if (this.versions.size > 10000) {
            // Bounded: start a new epoch (running builds then don't publish).
            this.versions.clear()
            this.epoch++
        }
    }
    clear() {
        this.map.clear()
        this.storedAt.clear()
        this.bytes = 0
        this.inflight.clear()
        this.versions.clear()
        this.epoch++
    }
    /** True when a new build for this key would exceed PPR_SHELL_BUILDS_MAX. */
    isSaturated(key: string, max = PPR_SHELL_BUILDS_MAX()) {
        return !this.inflight.has(key) && this.inflight.size >= max
    }
    /** One build per key at a time; concurrent requests for a missing shell share it. */
    async build(key: string, builder: () => Promise<any>) {
        if (this.inflight.has(key)) return this.inflight.get(key)
        const token = this.token(key)
        const pending: Promise<any> = (async () => {
            try {
                const shell = await builder()
                // Publish only if the key wasn't deleted/cleared while this build ran.
                if (shell && this.token(key) === token) this.set(key, shell)
                return shell
            } finally {
                if (this.inflight.get(key) === pending) this.inflight.delete(key)
            }
        })()
        this.inflight.set(key, pending)
        return pending
    }
    stats() {
        return {
            size: this.map.size,
            bytes: this.bytes,
            keys: Array.from(this.map.keys()),
            building: this.inflight.size,
        }
    }
}

export const shellCache = new ShellCache()
export const clearPPRShellCache = () => shellCache.clear()
export const getPPRShellCacheStats = () => shellCache.stats()

/** Stable signature of the deferred CSS a route had learned when its shell was built. */
export const cssSignature = (paths: string[] = []) => [...paths].sort().join("|")

/** Same shape as a real nonce, unguessable, and unique per shell. */
export const createNoncePlaceholder = () => crypto.randomBytes(16).toString("hex")

export const applyNonce = (html: string, placeholder: string | null, nonce?: string | null) =>
    placeholder ? html.split(placeholder).join(nonce || "") : html

// React 19.2 ends the prelude with `<script id="_R_">`, which records the first paint so that
// streamed Suspense content is revealed no sooner than 300 ms after it (reveal throttling).
// For a PPR shell that only delays the page replacing the skeleton, so by default the script
// is dropped and content is revealed on the next frame, as with React 19.0.
// PPR_REVEAL_THROTTLE=true keeps React's behaviour. React writes the script without the
// nonce option, so it gets the shell's nonce placeholder.
export const isRevealThrottleEnabled = () =>
    (process.env.PPR_REVEAL_THROTTLE as any) === true || process.env.PPR_REVEAL_THROTTLE === "true"
const REACT_REVEAL_TIMER = /<script id="_R_">[^<]*<\/script>/g
// Without the throttle React still holds each later reveal until 300 ms after the previous
// one ($RV records $RT); making $RT never a number reveals every segment on its next frame.
const NO_REVEAL_THROTTLE = (nonce: string | null) =>
    `<script${
        nonce ? ` nonce="${nonce}"` : ""
    }>Object.defineProperty(window,"$RT",{configurable:true,get:function(){},set:function(){}})</script>`
export const prepareReactScripts = (html: string, placeholder: string | null) => {
    if (!isRevealThrottleEnabled()) {
        const stripped = html.replace(REACT_REVEAL_TIMER, "")
        const at = stripped.indexOf("<body")
        const bodyOpenEnd = at === -1 ? -1 : stripped.indexOf(">", at) + 1
        return bodyOpenEnd > 0
            ? stripped.slice(0, bodyOpenEnd) + NO_REVEAL_THROTTLE(placeholder) + stripped.slice(bodyOpenEnd)
            : stripped
    }
    return placeholder
        ? html.split('<script id="_R_">').join(`<script id="_R_" nonce="${placeholder}">`)
        : html
}

/** JSON for an inline <script>: no `</script>` breakout, no U+2028/9 line terminators. */
export const serializeForScript = (value: unknown) =>
    JSON.stringify(value === undefined ? null : value)
        .replace(/</g, "\\u003c")
        .replace(/\u2028/g, "\\u2028")
        .replace(/\u2029/g, "\\u2029")

const serializeCookie = (name: string, value: any, options: any = {}) => {
    const v = typeof value === "object" ? "j:" + JSON.stringify(value) : String(value)
    let out = `${encodeURIComponent(name)}=${encodeURIComponent(v)}`
    const opts = { path: "/", ...options }
    if (opts.maxAge != null) {
        const ms = Number(opts.maxAge)
        out += `; Max-Age=${Math.floor(ms / 1000)}; Expires=${new Date(Date.now() + ms).toUTCString()}`
    } else if (opts.expires) {
        out += `; Expires=${new Date(opts.expires).toUTCString()}`
    }
    if (opts.domain) out += `; Domain=${opts.domain}`
    if (opts.path) out += `; Path=${opts.path}`
    if (opts.secure) out += "; Secure"
    if (opts.sameSite) out += `; SameSite=${opts.sameSite === true ? "Strict" : opts.sameSite}`
    return out
}

/**
 * On a PPR request the status line and headers go out with the shell, before route data
 * is fetched. serverFetcher code and app hooks written for the classic path may still call
 * res.cookie / res.redirect / res.setHeader afterwards, which would throw
 * ERR_HTTP_HEADERS_SENT and fail the data fetch. This guard keeps those calls working:
 * cookies set after the flush are replayed with document.cookie (httpOnly/signed ones
 * cannot be, so they are logged), and a late redirect becomes a client-side location.replace.
 * Returns { scripts(), restore() }.
 */
// A late redirect is replayed as location.replace(url), which runs a `javascript:` URL where a
// Location header would not. Only relative and http(s) URLs are replayed. The WHATWG parser
// strips tabs, newlines and leading control characters the same way browsers do.
export const isReplayableRedirect = (url: unknown): url is string => {
    if (typeof url !== "string" || url === "") return false
    try {
        const { protocol } = new URL(url, "http://localhost")
        return protocol === "http:" || protocol === "https:"
    } catch {
        return false
    }
}

export const guardLateResponseCalls = (res: any, logger: any = console) => {
    const names = ["cookie", "clearCookie", "redirect", "setHeader"]
    const original = Object.fromEntries(names.map((n) => [n, res[n]]))
    const ownBefore = new Set(names.filter((n) => Object.prototype.hasOwnProperty.call(res, n)))
    const cookies: string[] = []
    let redirectTo: string | null = null
    const warn = (message: string) => logger?.warn?.(`[PPR] ${message}`)

    res.cookie = function (this: any, name: string, value: any, options: any = {}) {
        if (!res.headersSent) return original.cookie.call(this, name, value, options)
        if (options.httpOnly || options.signed) {
            warn(`cookie "${name}" set after the shell was sent is httpOnly/signed and was dropped`)
        } else {
            cookies.push(serializeCookie(name, value, options))
        }
        return this
    }
    res.clearCookie = function (this: any, name: string, options: any = {}) {
        if (!res.headersSent) return original.clearCookie.call(this, name, options)
        cookies.push(serializeCookie(name, "", { ...options, expires: new Date(1), maxAge: undefined }))
        return this
    }
    res.redirect = function (this: any, ...args: any[]) {
        if (!res.headersSent) return original.redirect.apply(this, args)
        const [statusOrUrl, maybeUrl] = args
        const url = typeof statusOrUrl === "number" ? maybeUrl : statusOrUrl
        if (isReplayableRedirect(url)) redirectTo = url
        else
            warn(
                `redirect after the shell was sent to a non-http(s) URL was dropped: ${String(url).slice(0, 80)}`
            )
        return this
    }
    res.setHeader = function (this: any, name: string, value: any) {
        if (!res.headersSent) return original.setHeader.call(this, name, value)
        warn(`header "${name}" set after the shell was sent was ignored`)
        return this
    }

    return {
        get redirectTo() {
            return redirectTo
        },
        scripts(nonce?: string | null) {
            const nonceAttr = nonce ? ` nonce="${nonce}"` : ""
            let js = ""
            for (const c of cookies) js += `document.cookie=${serializeForScript(c)};`
            if (redirectTo) js += `window.location.replace(${serializeForScript(redirectTo)});`
            return js ? `<script${nonceAttr}>${js}</script>` : ""
        },
        restore() {
            for (const n of names) {
                if (ownBefore.has(n)) res[n] = original[n]
                else delete res[n]
            }
        },
    }
}

// ── Learned LCP image preloads ───────────────────────────────────────────
// On the classic path React hoists `<link rel="preload" as="image" fetchPriority="high">` for
// the page's priority images (the LCP banner) to the top of <head>, so the image starts
// downloading with the first bytes. A PPR shell is built before the data exists, so those
// preloads would only arrive with the resumed app, after the whole head. Each PPR response
// records the priority image preloads React wrote for the resumed app; later responses with
// the same preload key get them at the top of the head. PPR_LEARN_PRELOADS=false turns it off.
//
// A wrong preload is worse than none: it downloads an image the page never shows, on the
// connection the real LCP image needs. So:
// - the preload key is the shell key plus getPPRPreloadKey() from the app's server hooks,
//   which must cover every request property that changes image URLs (e.g. a device pixel
//   ratio or screen width read from a cookie); otherwise one visitor's image URLs would be
//   preloaded for the next visitors, who render different ones;
// - a preload is replayed only after the last two responses for that key both wrote it, so
//   per-user or rotating images are not preloaded for the next visitor.
export const isPreloadLearningEnabled = () =>
    !((process.env.PPR_LEARN_PRELOADS as any) === false || process.env.PPR_LEARN_PRELOADS === "false")
// React writes image preloads with two attribute orders: `rel as href` when it hoists the
// preload of an <img fetchPriority="high">, `rel href as` for ReactDOM.preload(). Match
// each <link> tag by its attributes, not by their order.
const LINK_TAG = /<link\b[^>]*>/gi
const isPriorityImagePreload = (tag: string) =>
    /\srel="preload"/i.test(tag) && /\sas="image"/i.test(tag) && /\sfetchPriority="high"/i.test(tag)
export const MAX_LEARNED_PRELOADS = 4

export class PreloadLearner {
    maxKeys: number
    entries: Map<string, { last: string[]; stable: string[] }>

    constructor(maxKeys = 1000) {
        this.maxKeys = maxKeys
        this.entries = new Map() // preload key → { last: string[], stable: string[] }
    }
    /** Preloads to write at the top of the head for this key. */
    get(key: string): string[] {
        return this.entries.get(key)?.stable || []
    }
    /** Records the priority preloads one resumed response wrote. */
    record(key: string, seen: string[]) {
        const prev = this.entries.get(key)
        const stable = prev ? seen.filter((p) => prev.last.includes(p)) : []
        if (!prev && this.entries.size >= this.maxKeys) this.entries.clear()
        this.entries.set(key, { last: seen, stable })
    }
}

export const extractPriorityImagePreloads = (html: string) => {
    const found: string[] = []
    for (const m of html.matchAll(LINK_TAG)) {
        if (!isPriorityImagePreload(m[0])) continue
        if (!found.includes(m[0])) found.push(m[0])
        if (found.length >= MAX_LEARNED_PRELOADS) break
    }
    return found
}

/** Where React would hoist preloads: before the first <link> in <head> (after charset/viewport). */
export const findHeadPreloadOffset = (html: string) => {
    const head = html.indexOf("<head")
    if (head === -1) return -1
    const headOpenEnd = html.indexOf(">", head) + 1
    const headEnd = html.indexOf("</head>", headOpenEnd)
    const firstLink = html.indexOf("<link", headOpenEnd)
    return firstLink !== -1 && (headEnd === -1 || firstLink < headEnd) ? firstLink : headOpenEnd
}

export const insertAt = (html: string, offset: number, text: string) =>
    offset > 0 && text ? html.slice(0, offset) + text + html.slice(offset) : html
