import React from "react"
import zlib from "node:zlib"
import { renderToStaticMarkup } from "react-dom/server"
import { Head } from "./document/Head.jsx"
import { Body } from "./document/Body.jsx"
import {
    readCssFromDisk,
    generateModulePreloadLinkStrings,
    generateScriptStrings,
} from "./extract.js"

const ESC_ATTR_RE = /[&<>"']/
const escapeAttr = (value: string): string => {
    if (!ESC_ATTR_RE.test(value)) return value
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#x27;")
}

const NO_TRANSFORM_RE = /(?:^|,)\s*?no-transform\s*?(?:,|$)/i
const GZIP_Q0_RE = /\bgzip\s*;\s*q\s*=\s*0(?:\.0+)?(?:\s|,|$)/i
const BR_Q0_RE = /\bbr\s*;\s*q\s*=\s*0(?:\.0+)?(?:\s|,|$)/i
const GZIP_TOKEN_RE = /\bgzip\b/i
const BR_TOKEN_RE = /\bbr\b/i

const MIN_COMPRESS_BYTES = 1024
// Offload gzip for large HTML payloads (>= 32 KB) to libuv's C++ worker pool so
// concurrent requests compress in parallel across cores without stalling the JS thread.
const ASYNC_GZIP_THRESHOLD = 32 * 1024

export const DEFAULT_SAFE_AREA_JSON = '{"top":0,"right":0,"bottom":0,"left":0}'

/**
 * Inspect `Accept-Encoding`, `HEAD`, `Content-Encoding`, and `Cache-Control: no-transform`
 * to check whether the response may be compressed with gzip.
 */
export function acceptsGzip(req: any, res: any): boolean {
    if (req.method === "HEAD" || res.headersSent) return false
    if (typeof res.setHeader !== "function") return false
    const ae = req.headers?.["accept-encoding"]
    if (typeof ae !== "string" || !GZIP_TOKEN_RE.test(ae) || GZIP_Q0_RE.test(ae)) return false
    const ce = res.getHeader?.("content-encoding")
    if (ce && ce !== "identity") return false
    const cc = res.getHeader?.("cache-control")
    if (typeof cc === "string" && NO_TRANSFORM_RE.test(cc)) return false
    return true
}

/**
 * Check whether the response may be compressed with brotli.
 */
export function acceptsBrotli(req: any, res: any): boolean {
    if (req.method === "HEAD" || res.headersSent) return false
    if (typeof res.setHeader !== "function") return false
    const ae = req.headers?.["accept-encoding"]
    if (typeof ae !== "string" || !BR_TOKEN_RE.test(ae) || BR_Q0_RE.test(ae)) return false
    const ce = res.getHeader?.("content-encoding")
    if (ce && ce !== "identity") return false
    const cc = res.getHeader?.("cache-control")
    if (typeof cc === "string" && NO_TRANSFORM_RE.test(cc)) return false
    return true
}

/**
 * Append `Accept-Encoding` to `Vary` header without duplicating it.
 */
export function appendVaryAcceptEncoding(res: any): void {
    const existing = res.getHeader?.("vary")
    if (!existing) {
        res.setHeader("vary", "Accept-Encoding")
        return
    }
    const str = Array.isArray(existing) ? existing.join(", ") : String(existing)
    if (!/\baccept-encoding\b/i.test(str) && str.trim() !== "*") {
        res.setHeader("vary", `${str}, Accept-Encoding`)
    }
}

export interface FastDocumentMatch {
    htmlOpenTag: string
    headChildren: any
    bodyChildren: any
    nativeWebView: boolean
}

function buildHtmlOpenTag(props: any): string | null {
    if (!props) return "<html>"
    let tag = "<html"
    for (const key in props) {
        if (key === "children") continue
        const value = props[key]
        if (value == null || value === false) continue
        if (typeof value === "object" || typeof value === "function") return null
        const attr = key === "className" ? "class" : key
        if (value === true) {
            tag += ` ${attr}=""`
        } else {
            tag += ` ${attr}="${escapeAttr(String(value))}"`
        }
    }
    return tag + ">"
}

function isBuiltInHeadCompatible(headEl: any, finalProps: any): boolean {
    if (!headEl || headEl.type !== Head) return false
    const p = headEl.props
    if (!p) return false
    return (
        p.inlineCss === finalProps.inlineCss &&
        p.deferredRouteInlineCss === finalProps.deferredRouteInlineCss &&
        p.jsScripts === finalProps.jsScripts &&
        p.criticalPreloadLinks === finalProps.criticalPreloadLinks &&
        p.deferredPreloadLinks === finalProps.deferredPreloadLinks &&
        p.metaTags === finalProps.metaTags &&
        p.isBot === finalProps.isBot &&
        p.publicAssetPath === finalProps.publicAssetPath &&
        p.nonce === finalProps.nonce
    )
}

function isBuiltInBodyCompatible(bodyEl: any, finalProps: any): boolean {
    if (!bodyEl || bodyEl.type !== Body) return false
    const p = bodyEl.props
    if (!p || p.pprShell) return false
    return (
        p.initialState === finalProps.initialState &&
        p.jsx === finalProps.jsx &&
        p.statusCode === finalProps.statusCode &&
        p.fetcherData === finalProps.fetcherData &&
        p.safeArea === finalProps.safeArea &&
        p.nonce === finalProps.nonce
    )
}

/**
 * Inspect an already-rendered `CustomDocument(finalProps)` element to check whether it
 * fits the fast synchronous HTML shell template:
 * `<html ...><Head {...props} /><Body {...props} /></html>` with pure static extra children.
 *
 * Documents containing custom components/hooks in `<Head>`/`<Body>` children return `null`
 * so Fast Path B renders them with full React 19 `renderToString` and `<head>` hoisting parity.
 */
export function inspectFastDocumentElement(doc: any, finalProps: any): FastDocumentMatch | null {
    if (!doc || doc.type !== "html" || !doc.props) return null
    const children = doc.props.children
    if (!Array.isArray(children) || children.length !== 2) return null
    const [headEl, bodyEl] = children
    if (!isBuiltInHeadCompatible(headEl, finalProps) || !isBuiltInBodyCompatible(bodyEl, finalProps)) {
        return null
    }
    const headChildren = headEl.props.children || null
    const bodyChildren = bodyEl.props.children || null
    if (!isPureStaticElement(headChildren) || !isPureStaticElement(bodyChildren)) {
        return null
    }
    const htmlOpenTag = buildHtmlOpenTag(doc.props)
    if (!htmlOpenTag) return null
    return {
        htmlOpenTag,
        headChildren,
        bodyChildren,
        nativeWebView: Boolean(bodyEl.props.nativeWebView),
    }
}

/**
 * Inspect whether `CustomDocument(finalProps)` (or the built-in Document) fits the
 * fast synchronous HTML shell template: `<html ...><Head {...props} /><Body {...props} /></html>`.
 */
export function inspectFastDocument(CustomDocument: any, finalProps: any): FastDocumentMatch | null {
    if (!CustomDocument) {
        return {
            htmlOpenTag: finalProps.lang ? `<html lang="${escapeAttr(String(finalProps.lang))}">` : "<html>",
            headChildren: null,
            bodyChildren: null,
            nativeWebView: false,
        }
    }
    return inspectFastDocumentElement(CustomDocument(finalProps), finalProps)
}

export interface HeadShellCacheEntry {
    staticHeadStr: string
    headBuf: Buffer
    // When hasNonce is true, the static head stops right before <style> (leaving
    // preloads + scripts to be emitted with the per-request nonce in dynamicTail).
}

const HEAD_SHELL_CACHE_MAX = 512
const headShellCache = new Map<string, HeadShellCacheEntry>()
let headShellCssOwner: Record<string, string> | null = null
let headShellManifestOwner: any = null
let headShellAssetManifestOwner: any = null
let headShellIntegrityOwner: any = null

function syncCacheOwners(manifest: any, assetManifest: any, integrityManifest: any) {
    const cssOwner = process.cssFileCache || null
    if (
        headShellCssOwner !== cssOwner ||
        headShellManifestOwner !== manifest ||
        headShellAssetManifestOwner !== assetManifest ||
        headShellIntegrityOwner !== integrityManifest
    ) {
        headShellCache.clear()
        headShellCssOwner = cssOwner
        headShellManifestOwner = manifest
        headShellAssetManifestOwner = assetManifest
        headShellIntegrityOwner = integrityManifest
    }
}

/**
 * Retrieve or build the cached pre-rendered `<head>` prefix for a route.
 *
 * For non-nonce requests, the prefix contains:
 *   `<!DOCTYPE html><html...><head><meta charSet="utf-8"/><meta name="viewport".../>`
 *   + preconnect/dns-prefetch + modulepreloads + `<style>` (critical + deferred) + critical `<script>` tags.
 *
 * For nonce requests, the prefix STILL contains the entire `<style>` block (since `<style>`
 * never carries a nonce), and only the small per-request nonced `<link>`/`<script>` tags are emitted in `dynamicTail`.
 */
export function getOrBuildHeadShell({
    routeKey,
    deferredVersion,
    isBot,
    hasNonce,
    htmlOpenTag,
    publicAssetPath,
    criticalCss,
    deferredCssPaths,
    criticalScripts,
    criticalJs,
    deferredPreloadUrls,
    buildDir,
    manifest,
    assetManifest,
    integrityManifest,
}: {
    routeKey: string
    deferredVersion: number
    isBot: boolean
    hasNonce: boolean
    htmlOpenTag: string
    publicAssetPath: string
    criticalCss: string[]
    deferredCssPaths: string[]
    criticalScripts: string[]
    criticalJs: string[]
    deferredPreloadUrls: string[]
    buildDir: string
    manifest: any
    assetManifest: any
    integrityManifest: any
}): HeadShellCacheEntry {
    syncCacheOwners(manifest, assetManifest, integrityManifest)

    const cacheKey = `${routeKey}\0${deferredVersion}\0${isBot ? 1 : 0}\0${hasNonce ? 1 : 0}\0${htmlOpenTag}\0${publicAssetPath}`
    const cached = headShellCache.get(cacheKey)
    if (cached !== undefined) {
        headShellCache.delete(cacheKey)
        headShellCache.set(cacheKey, cached)
        return cached
    }

    let head = `<!DOCTYPE html>${htmlOpenTag}<head><meta charSet="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/>`
    if (publicAssetPath) {
        const escapedPub = escapeAttr(publicAssetPath)
        head += `<link rel="preconnect" href="${escapedPub}"/><link rel="dns-prefetch" href="${escapedPub}"/>`
    }

    if (!isBot && !hasNonce) {
        head += generateModulePreloadLinkStrings(criticalJs, undefined, integrityManifest)
        head += generateModulePreloadLinkStrings(deferredPreloadUrls, undefined, integrityManifest)
    }

    const inlineCss = readCssFromDisk(criticalCss, buildDir)
    if (inlineCss) {
        head += `<style>${inlineCss}</style>`
    }
    const deferredInlineCss = readCssFromDisk(deferredCssPaths, buildDir)
    if (deferredInlineCss) {
        head += `<style>${deferredInlineCss}</style>`
    }

    if (!isBot && !hasNonce) {
        // React 19 hoists `<script type="module" src="...">` after `<style>` in <head>
        head += generateScriptStrings(criticalScripts, undefined, integrityManifest)
    }

    const headBuf = Buffer.from(head, "utf8")
    const entry: HeadShellCacheEntry = { staticHeadStr: head, headBuf }

    if (headShellCache.size >= HEAD_SHELL_CACHE_MAX) {
        headShellCache.delete(headShellCache.keys().next().value as string)
    }
    headShellCache.set(cacheKey, entry)
    return entry
}

/**
 * Render `<title>` elements from `metaTags` as HTML matching React 19 SSR output.
 */
export function renderTitleTags(metaTags: any[]): string {
    if (!Array.isArray(metaTags) || metaTags.length === 0) return ""
    let out = ""
    for (let i = 0; i < metaTags.length; i++) {
        const tag = metaTags[i]
        if (!tag || tag.type !== "title") continue
        out += renderToStaticMarkup(tag)
    }
    return out
}

const staticChildrenCache = new WeakMap<object, string>()

/**
 * Render static extra children passed to `<Head>` / `<Body>` by a CustomDocument.
 */
export function renderExtraChildren(children: any): string {
    if (children == null || children === false) return ""
    if (typeof children === "string") return escapeAttr(children)
    if (typeof children === "object") {
        const cached = staticChildrenCache.get(children)
        if (cached !== undefined) return cached
        const rendered = renderToStaticMarkup(children)
        // Only cache pure intrinsic elements with primitive props (no dynamic components)
        if (isPureStaticElement(children)) {
            staticChildrenCache.set(children, rendered)
        }
        return rendered
    }
    return renderToStaticMarkup(children)
}

function isPureStaticElement(node: any): boolean {
    if (node == null || typeof node === "boolean" || typeof node === "string" || typeof node === "number") {
        return true
    }
    if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++) {
            if (!isPureStaticElement(node[i])) return false
        }
        return true
    }
    if (typeof node.type !== "string") return false
    const props = node.props
    if (!props) return true
    for (const k in props) {
        if (k === "children") {
            if (!isPureStaticElement(props.children)) return false
        } else {
            const v = props[k]
            if (v != null && typeof v === "object") return false
        }
    }
    return true
}

function writeGzipResponse(res: any, payload: Buffer): Promise<void> | void {
    const finish = (out: Buffer) => {
        appendVaryAcceptEncoding(res)
        res.setHeader("content-type", "text/html; charset=utf-8")
        res.setHeader("content-encoding", "gzip")
        res.setHeader("content-length", out.length)
        res.end(out)
    }
    if (payload.length < ASYNC_GZIP_THRESHOLD) {
        finish(zlib.gzipSync(payload, { level: 1 }))
        return
    }
    return new Promise<void>((resolve) => {
        zlib.gzip(payload, { level: 1 }, (err, out) => {
            if (res.writableEnded || res.destroyed) return resolve()
            if (err) {
                res.setHeader("content-type", "text/html; charset=utf-8")
                if (typeof res.setHeader === "function" && !res.headersSent) {
                    res.setHeader("content-length", payload.length)
                }
                res.end(payload)
                return resolve()
            }
            finish(out)
            resolve()
        })
    })
}

/**
 * Emit a complete HTML response from a cached `<head>` Buffer and dynamic tail string.
 *
 * Uses a SINGLE RFC 1952 gzip member (level 1) — never concatenated multi-member gzip,
 * because Chromium's `GzipSourceStream` stops at the first `Z_STREAM_END` and silently drops
 * trailing members (resulting in an empty `<body>`).
 * Small payloads (< 32 KB) compress synchronously; larger payloads offload to libuv's pool.
 */
export function sendHeadAndTail(
    req: any,
    res: any,
    headBuf: Buffer,
    dynamicTail: string
): Promise<void> | void {
    const dynBuf = Buffer.from(dynamicTail, "utf8")
    if (acceptsGzip(req, res) && headBuf.length + dynBuf.length >= MIN_COMPRESS_BYTES) {
        return writeGzipResponse(res, Buffer.concat([headBuf, dynBuf]))
    }
    res.setHeader("content-type", "text/html; charset=utf-8")
    if (typeof res.setHeader === "function" && !res.headersSent) {
        res.setHeader("content-length", headBuf.length + dynBuf.length)
    }
    res.write(headBuf)
    res.end(dynBuf)
}

/**
 * Emit a complete HTML string using gzip L1 when accepted and above threshold.
 * Small payloads (< 32 KB) compress synchronously; larger payloads offload to libuv's pool.
 */
export function sendFastHtml(req: any, res: any, html: string): Promise<void> | void {
    const payload = Buffer.from(html, "utf8")
    if (acceptsGzip(req, res) && payload.length >= MIN_COMPRESS_BYTES) {
        return writeGzipResponse(res, payload)
    }
    res.setHeader("content-type", "text/html; charset=utf-8")
    res.end(payload)
}

export interface PrecompressedBuffers {
    buffer: Buffer
    gzipBuffer: Buffer | null
    brBuffer: Buffer | null
}

/**
 * Pre-compress a static page buffer once at cache-write time so every cache hit
 * serves pre-compressed bytes with 0 µs of compression CPU.
 */
export function precompressStaticBuffer(buffer: Buffer): PrecompressedBuffers {
    if (buffer.byteLength < MIN_COMPRESS_BYTES) {
        return { buffer, gzipBuffer: null, brBuffer: null }
    }
    return {
        buffer,
        gzipBuffer: zlib.gzipSync(buffer, { level: 9 }),
        brBuffer: zlib.brotliCompressSync(buffer, {
            params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6 },
        }),
    }
}

/**
 * Replay a cached static page using pre-compressed brotli / gzip / identity buffers.
 */
export function sendStaticCachedPage(req: any, res: any, cached: PrecompressedBuffers): void {
    res.setHeader("content-type", "text/html; charset=utf-8")
    if (cached.brBuffer && acceptsBrotli(req, res)) {
        appendVaryAcceptEncoding(res)
        res.setHeader("content-encoding", "br")
        res.setHeader("content-length", cached.brBuffer.length)
        res.end(cached.brBuffer)
        return
    }
    if (cached.gzipBuffer && acceptsGzip(req, res)) {
        appendVaryAcceptEncoding(res)
        res.setHeader("content-encoding", "gzip")
        res.setHeader("content-length", cached.gzipBuffer.length)
        res.end(cached.gzipBuffer)
        return
    }
    res.end(cached.buffer)
}
