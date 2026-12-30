/**
 * Partial prerendering (PPR) helpers: shell cache, nonce placeholders, per-request
 * response guards and safe inline-script serialization.
 *
 * A PPR shell is built once per (pathname, app shell key) with prerenderToNodeStream and
 * replayed to every later request; the app itself is a postponed hole that resumes with
 * each request's data (see handler.tsx and web-router/components/PPR.tsx).
 */
import crypto from "node:crypto";
const toInt = (value, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

// config.json → process.env. Off unless explicitly enabled: renderMode "ppr" routes take the
// classic path when PPR_ENABLE is not true, so it doubles as the production kill switch.
export const isPPREnabled = () => process.env.PPR_ENABLE === true || process.env.PPR_ENABLE === "true";
export const PPR_SHELL_CACHE_MAX = () => toInt(process.env.PPR_SHELL_CACHE_MAX, 50);
// Static (full-page) cache bounds. A page larger than the byte budget is not cached.
export const STATIC_PAGE_CACHE_MAX = () => toInt(process.env.STATIC_PAGE_CACHE_MAX, 50);
export const STATIC_PAGE_CACHE_MAX_BYTES = () => toInt(process.env.STATIC_PAGE_CACHE_MAX_BYTES, 64 * 1024 * 1024);
// 0 = no expiry
export const STATIC_PAGE_CACHE_TTL_MS = () => toInt(process.env.STATIC_PAGE_CACHE_TTL_MS, 0);
// Shell prerenders allowed to run at the same time (each is a full React render).
export const PPR_SHELL_BUILDS_MAX = () => toInt(process.env.PPR_SHELL_BUILDS_MAX, 8);
// How long the prerender waits for the static parts before it is cut (the hole never settles).
export const PPR_PRERENDER_SETTLE_MS = () => toInt(process.env.PPR_PRERENDER_SETTLE_MS, 50);
// Upper bound for the resumed (dynamic) part; on timeout React hands the rest to the client.
export const PPR_RESUME_TIMEOUT_MS = () => toInt(process.env.PPR_RESUME_TIMEOUT_MS, 15000);
// React's progressiveChunkSize for the prerender: smaller values reveal large nested Suspense
// boundaries one by one instead of all at once. Unset = React's default (12800 bytes).
export const PPR_PROGRESSIVE_CHUNK_SIZE = () => toInt(process.env.PPR_PROGRESSIVE_CHUNK_SIZE, undefined);

/** Bounded LRU of built shells. Keys come from the URL, so the bound also caps memory. */

export class ShellCache {
  constructor({
    maxEntries = PPR_SHELL_CACHE_MAX,
    maxBytes = () => -1,
    sizeOf = () => 0,
    maxAgeMs = () => 0
  } = {}) {
    this.maxEntries = maxEntries;
    this.maxBytes = maxBytes;
    this.sizeOf = sizeOf;
    this.maxAgeMs = maxAgeMs;
    this.storedAt = new Map();
    this.bytes = 0;
    this.map = new Map();
    this.inflight = new Map();
    // delete()/clear() bump these, so a build that started before them can't publish.
    this.epoch = 0;
    this.versions = new Map();
  }
  token(key) {
    return `${this.epoch}:${this.versions.get(key) || 0}`;
  }
  get(key) {
    const value = this.map.get(key);
    const maxAge = this.maxAgeMs();
    if (value && maxAge > 0 && Date.now() - (this.storedAt.get(key) ?? 0) >= maxAge) {
      this.remove(key);
      return undefined;
    }
    if (value) {
      this.map.delete(key);
      this.map.set(key, value);
    }
    return value;
  }
  remove(key) {
    if (!this.map.has(key)) return;
    this.bytes -= this.sizeOf(this.map.get(key));
    this.map.delete(key);
    this.storedAt.delete(key);
  }
  set(key, value) {
    this.remove(key);
    const size = this.sizeOf(value);
    const maxBytes = this.maxBytes();
    if (maxBytes >= 0 && size > maxBytes) return;
    this.map.set(key, value);
    this.storedAt.set(key, Date.now());
    this.bytes += size;
    while (this.map.size > this.maxEntries() || maxBytes >= 0 && this.bytes > maxBytes) this.remove(this.map.keys().next().value);
  }
  delete(key) {
    this.remove(key);
    this.inflight.delete(key);
    this.versions.set(key, (this.versions.get(key) || 0) + 1);
    if (this.versions.size > 10000) {
      // Bounded: start a new epoch (running builds then don't publish).
      this.versions.clear();
      this.epoch++;
    }
  }
  clear() {
    this.map.clear();
    this.storedAt.clear();
    this.bytes = 0;
    this.inflight.clear();
    this.versions.clear();
    this.epoch++;
  }
  /** True when a new build for this key would exceed PPR_SHELL_BUILDS_MAX. */
  isSaturated(key, max = PPR_SHELL_BUILDS_MAX()) {
    return !this.inflight.has(key) && this.inflight.size >= max;
  }
  /** One build per key at a time; concurrent requests for a missing shell share it. */
  async build(key, builder) {
    if (this.inflight.has(key)) return this.inflight.get(key);
    const token = this.token(key);
    const pending = (async () => {
      try {
        const shell = await builder();
        // Publish only if the key wasn't deleted/cleared while this build ran.
        if (shell && this.token(key) === token) this.set(key, shell);
        return shell;
      } finally {
        if (this.inflight.get(key) === pending) this.inflight.delete(key);
      }
    })();
    this.inflight.set(key, pending);
    return pending;
  }
  stats() {
    return {
      size: this.map.size,
      bytes: this.bytes,
      keys: Array.from(this.map.keys()),
      building: this.inflight.size
    };
  }
}
export const shellCache = new ShellCache();
export const clearPPRShellCache = () => shellCache.clear();
export const getPPRShellCacheStats = () => shellCache.stats();

/** Stable signature of the deferred CSS a route had learned when its shell was built. */
export const cssSignature = (paths = []) => [...paths].sort().join("|");

/** Same shape as a real nonce, unguessable, and unique per shell. */
export const createNoncePlaceholder = () => crypto.randomBytes(16).toString("hex");
export const applyNonce = (html, placeholder, nonce) => placeholder ? html.split(placeholder).join(nonce || "") : html;

// React 19.2's `<script id="_R_">` holds streamed content back 300 ms after the first paint, which
// only delays the page replacing the skeleton. By default it is dropped (PPR_REVEAL_THROTTLE=true
// keeps it; React writes it without the nonce, so it gets the placeholder).
export const isRevealThrottleEnabled = () => process.env.PPR_REVEAL_THROTTLE === true || process.env.PPR_REVEAL_THROTTLE === "true";
const REACT_REVEAL_TIMER = /<script id="_R_">[^<]*<\/script>/g;
// React also spaces later reveals 300 ms apart via $RT; keeping $RT undefined turns that off.
const NO_REVEAL_THROTTLE = nonce => `<script${nonce ? ` nonce="${nonce}"` : ""}>Object.defineProperty(window,"$RT",{configurable:true,get:function(){},set:function(){}})</script>`;
export const prepareReactScripts = (html, placeholder) => {
  if (!isRevealThrottleEnabled()) {
    const stripped = html.replace(REACT_REVEAL_TIMER, "");
    const at = stripped.indexOf("<body");
    const bodyOpenEnd = at === -1 ? -1 : stripped.indexOf(">", at) + 1;
    return bodyOpenEnd > 0 ? stripped.slice(0, bodyOpenEnd) + NO_REVEAL_THROTTLE(placeholder) + stripped.slice(bodyOpenEnd) : stripped;
  }
  return placeholder ? html.split('<script id="_R_">').join(`<script id="_R_" nonce="${placeholder}">`) : html;
};

/** JSON for an inline <script>: no `</script>` breakout, no U+2028/9 line terminators. */
export const serializeForScript = value => JSON.stringify(value === undefined ? null : value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
const serializeCookie = (name, value, options = {}) => {
  const v = typeof value === "object" ? "j:" + JSON.stringify(value) : String(value);
  let out = `${encodeURIComponent(name)}=${encodeURIComponent(v)}`;
  const opts = {
    path: "/",
    ...options
  };
  if (opts.maxAge != null) {
    const ms = Number(opts.maxAge);
    out += `; Max-Age=${Math.floor(ms / 1000)}; Expires=${new Date(Date.now() + ms).toUTCString()}`;
  } else if (opts.expires) {
    out += `; Expires=${new Date(opts.expires).toUTCString()}`;
  }
  if (opts.domain) out += `; Domain=${opts.domain}`;
  if (opts.path) out += `; Path=${opts.path}`;
  if (opts.secure) out += "; Secure";
  if (opts.sameSite) out += `; SameSite=${opts.sameSite === true ? "Strict" : opts.sameSite}`;
  return out;
};

// A late redirect is replayed with location.replace(), which would run a `javascript:` URL:
// only relative and http(s) URLs are replayed.
export const isReplayableRedirect = url => {
  if (typeof url !== "string" || url === "") return false;
  try {
    const {
      protocol
    } = new URL(url, "http://localhost");
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
};

/**
 * On a PPR request headers go out with the shell, so res.cookie / redirect / setHeader from
 * fetchers would throw ERR_HTTP_HEADERS_SENT. After the flush, cookies are replayed with
 * document.cookie (httpOnly/signed ones are dropped and logged) and a redirect with
 * location.replace. Returns { scripts(), restore() }.
 */
export const guardLateResponseCalls = (res, logger = console) => {
  const names = ["cookie", "clearCookie", "redirect", "setHeader"];
  const original = Object.fromEntries(names.map(n => [n, res[n]]));
  const ownBefore = new Set(names.filter(n => Object.prototype.hasOwnProperty.call(res, n)));
  const cookies = [];
  let redirectTo = null;
  const warn = message => logger?.warn?.(`[PPR] ${message}`);
  res.cookie = function (name, value, options = {}) {
    if (!res.headersSent) return original.cookie.call(this, name, value, options);
    if (options.httpOnly || options.signed) {
      warn(`cookie "${name}" set after the shell was sent is httpOnly/signed and was dropped`);
    } else {
      cookies.push(serializeCookie(name, value, options));
    }
    return this;
  };
  res.clearCookie = function (name, options = {}) {
    if (!res.headersSent) return original.clearCookie.call(this, name, options);
    cookies.push(serializeCookie(name, "", {
      ...options,
      expires: new Date(1),
      maxAge: undefined
    }));
    return this;
  };
  res.redirect = function (...args) {
    if (!res.headersSent) return original.redirect.apply(this, args);
    const [statusOrUrl, maybeUrl] = args;
    const url = typeof statusOrUrl === "number" ? maybeUrl : statusOrUrl;
    if (isReplayableRedirect(url)) redirectTo = url;else warn(`redirect after the shell was sent to a non-http(s) URL was dropped: ${String(url).slice(0, 80)}`);
    return this;
  };
  res.setHeader = function (name, value) {
    if (!res.headersSent) return original.setHeader.call(this, name, value);
    warn(`header "${name}" set after the shell was sent was ignored`);
    return this;
  };
  return {
    get redirectTo() {
      return redirectTo;
    },
    scripts(nonce) {
      const nonceAttr = nonce ? ` nonce="${nonce}"` : "";
      let js = "";
      for (const c of cookies) js += `document.cookie=${serializeForScript(c)};`;
      if (redirectTo) js += `window.location.replace(${serializeForScript(redirectTo)});`;
      return js ? `<script${nonceAttr}>${js}</script>` : "";
    },
    restore() {
      for (const n of names) {
        if (ownBefore.has(n)) res[n] = original[n];else delete res[n];
      }
    }
  };
};

// ── Learned LCP image preloads ───────────────────────────────────────────
// The shell is built before the data exists, so React's priority image preloads (the LCP image)
// would only arrive with the resumed app. On a route with `pprLearnPreloads = true`, each response
// records the ones React wrote; a preload that the last two responses for the same key (shell key +
// getPPRPreloadKey) both wrote is put at the top of later shells' heads. Two responses can come from
// one visitor, so only routes whose priority image is the same for every visitor opt in.
// PPR_LEARN_PRELOADS=false turns it off for every route.
export const isPreloadLearningEnabled = () => !(process.env.PPR_LEARN_PRELOADS === false || process.env.PPR_LEARN_PRELOADS === "false");
// React writes image preloads with two attribute orders: `rel as href` when it hoists the
// preload of an <img fetchPriority="high">, `rel href as` for ReactDOM.preload(). Match
// each <link> tag by its attributes, not by their order.
const LINK_TAG = /<link\b[^>]*>/gi;
const isPriorityImagePreload = tag => /\srel="preload"/i.test(tag) && /\sas="image"/i.test(tag) && /\sfetchPriority="high"/i.test(tag);
export const MAX_LEARNED_PRELOADS = 4;
export class PreloadLearner {
  constructor(maxKeys = 1000) {
    this.maxKeys = maxKeys;
    this.entries = new Map(); // preload key → { last: string[], stable: string[] }
  }
  /** Preloads to write at the top of the head for this key. */
  get(key) {
    return this.entries.get(key)?.stable || [];
  }
  /** Records the priority preloads one resumed response wrote. */
  record(key, seen) {
    const prev = this.entries.get(key);
    const stable = prev ? seen.filter(p => prev.last.includes(p)) : [];
    if (!prev && this.entries.size >= this.maxKeys) this.entries.clear();
    this.entries.set(key, {
      last: seen,
      stable
    });
  }
}
export const extractPriorityImagePreloads = html => {
  const found = [];
  for (const m of html.matchAll(LINK_TAG)) {
    if (!isPriorityImagePreload(m[0])) continue;
    if (!found.includes(m[0])) found.push(m[0]);
    if (found.length >= MAX_LEARNED_PRELOADS) break;
  }
  return found;
};

/** Where React would hoist preloads: before the first <link> in <head> (after charset/viewport). */
export const findHeadPreloadOffset = html => {
  const head = html.indexOf("<head");
  if (head === -1) return -1;
  const headOpenEnd = html.indexOf(">", head) + 1;
  const headEnd = html.indexOf("</head>", headOpenEnd);
  const firstLink = html.indexOf("<link", headOpenEnd);
  return firstLink !== -1 && (headEnd === -1 || firstLink < headEnd) ? firstLink : headOpenEnd;
};
export const insertAt = (html, offset, text) => offset > 0 && text ? html.slice(0, offset) + text + html.slice(offset) : html;
