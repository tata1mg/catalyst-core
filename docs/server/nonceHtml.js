import { StringDecoder } from 'node:string_decoder'
import { RewritingStream } from 'parse5-html-rewriting-stream'

const isHtmlType = (value) => {
    const raw = Array.isArray(value) ? value[0] : value
    return typeof raw === 'string' && /^text\/html\b/i.test(raw.trim())
}

function getWriteHeadHeadersIndex(args) {
    if (args.length >= 3 && typeof args[1] === 'string') return 2
    if (args.length >= 2 && args[1] && typeof args[1] === 'object') return 1
    return -1
}

function getWriteHeadContentType(args) {
    const idx = getWriteHeadHeadersIndex(args)
    if (idx === -1) return undefined
    const headers = args[idx]
    if (Array.isArray(headers)) {
        for (let i = 0; i + 1 < headers.length; i += 2) {
            if (String(headers[i]).toLowerCase() === 'content-type') return headers[i + 1]
        }
        return undefined
    }
    for (const [key, value] of Object.entries(headers)) {
        if (key.toLowerCase() === 'content-type') return value
    }
    return undefined
}

function stripStaleWriteHeadHeaders(args) {
    const idx = getWriteHeadHeadersIndex(args)
    if (idx === -1) return args
    const headers = args[idx]
    const nextArgs = [...args]
    if (Array.isArray(headers)) {
        const cleaned = []
        for (let i = 0; i + 1 < headers.length; i += 2) {
            const lower = String(headers[i]).toLowerCase()
            if (lower !== 'content-length' && lower !== 'etag') cleaned.push(headers[i], headers[i + 1])
        }
        nextArgs[idx] = cleaned
    } else {
        const cleaned = {}
        for (const [key, value] of Object.entries(headers)) {
            const lower = key.toLowerCase()
            if (lower !== 'content-length' && lower !== 'etag') cleaned[key] = value
        }
        nextArgs[idx] = cleaned
    }
    return nextArgs
}

const escapeAttr = (value) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
const serializeStartTag = ({ tagName, attrs, selfClosing }) => {
    const rendered = attrs.map(({ name, value }) =>
        value === '' ? name : `${name}="${escapeAttr(value)}"`
    )
    return `<${tagName}${rendered.length ? ` ${rendered.join(' ')}` : ''}${selfClosing ? '/' : ''}>`
}

function rewriteHtml(res, nonce) {
    const decoder = new StringDecoder('utf8')
    const parser = new RewritingStream()
    let output = []
    let ended = false

    // Collect the parser's synchronous output for this write. Forward a single
    // write per input so the renderer gets the downstream backpressure signal.
    // Parse5 carries any incomplete token across writes.
    parser.emitRaw = (html) => output.push(html)
    parser.on('startTag', (startTag, html) => {
        const { tagName, attrs } = startTag
        const structuredData = tagName === 'script' &&
            attrs.some(({ name, value }) => name === 'type' && value.trim().toLowerCase() === 'application/ld+json') &&
            !attrs.some(({ name }) => name === 'src')
        if (tagName !== 'style' && !structuredData) {
            parser.emitRaw(html)
            return
        }
        if (attrs.some(({ name }) => name === 'nonce')) {
            parser.emitRaw(serializeStartTag({
                ...startTag,
                attrs: [{ name: 'nonce', value: nonce }, ...attrs.filter(({ name }) => name !== 'nonce')],
            }))
            return
        }
        parser.emitRaw(html.replace(/^<(?:style|script)/i, (tag) => `${tag} nonce="${nonce}"`))
    })
    parser.on('error', (error) => res.destroy(error))
    res.once('close', () => parser.destroy())

    const decode = (chunk, encoding) =>
        chunk == null ? '' : decoder.write(typeof chunk === 'string' ? Buffer.from(chunk, encoding) : chunk)
    const takeOutput = () => {
        const html = output.join('')
        output = []
        return html
    }

    const write = res.write
    const end = res.end
    const writeHead = res.writeHead
    res.writeHead = function (...args) {
        this.removeHeader('Content-Length')
        // An ETag computed for the original bytes cannot validate the rewritten body.
        this.removeHeader('ETag')
        return writeHead.apply(this, stripStaleWriteHeadHeaders(args))
    }
    res.write = function (chunk, encoding, callback) {
        if (typeof encoding === 'function') [callback, encoding] = [encoding, undefined]
        if (ended) return false
        parser.write(decode(chunk, encoding))
        const html = takeOutput()
        if (html) return write.call(this, html, 'utf8', callback)
        if (callback) queueMicrotask(callback)
        return true
    }
    res.end = function (chunk, encoding, callback) {
        if (typeof chunk === 'function') [callback, chunk] = [chunk, undefined]
        if (typeof encoding === 'function') [callback, encoding] = [encoding, undefined]
        if (ended) return this
        ended = true
        if (callback) this.once('finish', callback)
        parser.end(decode(chunk, encoding) + decoder.end(), () => {
            if (!this.destroyed) end.call(this, takeOutput(), 'utf8')
        })
        return this
    }
}

export function nonceHtml(req, res, next) {
    const nonce = res.locals.cspNonce
    if (req.method === 'HEAD' || typeof nonce !== 'string' || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(nonce)) {
        return next()
    }

    let attached = false
    const origSetHeader = res.setHeader
    const origWriteHead = res.writeHead
    const restoreHooks = () => {
        if (res.setHeader === hookedSetHeader) res.setHeader = origSetHeader
        if (res.writeHead === hookedWriteHead) res.writeHead = origWriteHead
    }
    const attach = () => {
        if (attached) return
        attached = true
        restoreHooks()
        rewriteHtml(res, nonce)
    }

    function hookedSetHeader(name, value) {
        const result = origSetHeader.call(this, name, value)
        if (name.toLowerCase() === 'content-type' && isHtmlType(value)) attach()
        return result
    }

    function hookedWriteHead(...args) {
        if (attached) {
            this.removeHeader('Content-Length')
            this.removeHeader('ETag')
            return origWriteHead.apply(this, stripStaleWriteHeadHeaders(args))
        }
        const contentType = getWriteHeadContentType(args) ?? this.getHeader('content-type')
        if (isHtmlType(contentType)) {
            attach()
            this.removeHeader('Content-Length')
            this.removeHeader('ETag')
            return origWriteHead.apply(this, stripStaleWriteHeadHeaders(args))
        }
        restoreHooks()
        return origWriteHead.apply(this, args)
    }

    // If Content-Type was already set to text/html before this middleware ran,
    // wait for any downstream wrapper (such as compression) to install its own
    // res.end, or attach lazily on first write/end if none wraps it.
    if (isHtmlType(res.getHeader('content-type'))) {
        const origWrite = res.write
        const origEnd = res.end
        let lazyWrite
        const unwrapLazy = () => {
            delete res.end
            res.end = origEnd
            if (res.write === lazyWrite) res.write = origWrite
        }
        lazyWrite = function (...args) {
            if (attached) return origWrite.apply(this, args)
            unwrapLazy()
            if (isHtmlType(this.getHeader('content-type'))) attach()
            else restoreHooks()
            return this.write(...args)
        }
        const lazyEnd = function (...args) {
            if (attached) return origEnd.apply(this, args)
            unwrapLazy()
            if (isHtmlType(this.getHeader('content-type'))) attach()
            else restoreHooks()
            return this.end(...args)
        }
        res.write = lazyWrite
        Object.defineProperty(res, 'end', {
            configurable: true,
            enumerable: true,
            get() { return lazyEnd },
            set(fn) {
                delete res.end
                res.end = fn
                if (res.write === lazyWrite) res.write = origWrite
                if (isHtmlType(res.getHeader('content-type'))) attach()
            },
        })
        res.writeHead = hookedWriteHead
        return next()
    }

    // Installed after docs' own static handlers. Wait until the renderer sets
    // the type (via setHeader or writeHead): core's compression middleware has
    // already wrapped write/end, so our rewriter receives HTML and forwards it
    // to compression.
    res.setHeader = hookedSetHeader
    res.writeHead = hookedWriteHead
    next()
}
