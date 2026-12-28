import { StringDecoder } from 'node:string_decoder'
import { RewritingStream } from 'parse5-html-rewriting-stream'

function rewriteHtml(res, nonce) {
    const decoder = new StringDecoder('utf8')
    const parser = new RewritingStream()
    let output = []
    let ended = false

    // Collect the parser's synchronous output for this write. Forward a single
    // write per input so the renderer gets the downstream backpressure signal.
    // Parse5 carries any incomplete token across writes.
    parser.emitRaw = (html) => output.push(html)
    parser.on('startTag', ({ tagName, attrs }, html) => {
        const structuredData = tagName === 'script' &&
            attrs.some(({ name, value }) => name === 'type' && value.trim().toLowerCase() === 'application/ld+json') &&
            !attrs.some(({ name }) => name === 'src')
        const needsNonce = (tagName === 'style' || structuredData) &&
            !attrs.some(({ name }) => name === 'nonce')
        parser.emitRaw(needsNonce
            ? html.replace(/^<(?:style|script)/i, (tag) => `${tag} nonce="${nonce}"`)
            : html)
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
        return writeHead.apply(this, args)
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

    const setHeader = res.setHeader
    // Installed after docs' own static handlers. Wait until the renderer sets
    // the type: core's compression middleware has already wrapped write/end,
    // so our rewriter receives HTML and forwards it to compression.
    res.setHeader = function (name, value) {
        const result = setHeader.call(this, name, value)
        if (name.toLowerCase() === 'content-type' && /^text\/html\b/i.test(String(value))) {
            this.setHeader = setHeader
            rewriteHtml(this, nonce)
        }
        return result
    }
    next()
}
