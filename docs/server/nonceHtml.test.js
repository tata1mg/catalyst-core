import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { unzipSync, brotliDecompressSync } from 'node:zlib'
import express from 'express'
import compression from 'compression'
import { nonceHtml } from './nonceHtml.js'

const writeFixture = (res) => {
    const head = Buffer.from('<!doctype html><title>🚦</title><!-- <style>a</style> --><HEAD><STYle data-v=">">a</style></HEAD>')
    // Split both an opening tag and the UTF-8 code point across writes.
    res.write(head.subarray(0, 24))
    res.write(head.subarray(24, head.indexOf('data-v')))
    res.write(head.subarray(head.indexOf('data-v')))
    res.write('<body><div title="<style>">x</div><script>window.data = "<style>css</style>"</script>')
    res.write('<style nonce="already">b</style><textarea><style>c</style></textarea>')
    res.write('<script type="application/ld+')
    res.write('json">{"x":"<style>"}</script></body></html><sty')
    res.end(Buffer.from('le>late</style>'))
}

const expected = '<!doctype html><title>🚦</title><!-- <style>a</style> --><HEAD>' +
    '<STYle nonce="request-one" data-v=">">a</style></HEAD>' +
    '<body><div title="<style>">x</div><script>window.data = "<style>css</style>"</script>' +
    '<style nonce="request-one">b</style><textarea><style>c</style></textarea>' +
    '<script nonce="request-one" type="application/ld+json">{"x":"<style>"}</script></body></html>' +
    '<style nonce="request-one">late</style>'

async function serve(t, handler) {
    const app = express()
    app.use((req, res, next) => {
        res.locals.cspNonce = 'request-one'
        next()
    })
    app.use(nonceHtml)
    app.use(compression({ threshold: 0 }))
    app.use(handler)
    const server = app.listen(0, '127.0.0.1')
    await new Promise((resolve) => server.once('listening', resolve))
    t.after(() => server.close())
    return server.address().port
}

function request(port, encoding = 'identity', method = 'GET') {
    return new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port, method, headers: { 'Accept-Encoding': encoding } }, (res) => {
            const chunks = []
            res.on('data', (chunk) => chunks.push(chunk))
            res.on('end', () => resolve({ headers: res.headers, body: Buffer.concat(chunks) }))
            res.on('error', reject)
        })
        req.on('error', reject)
        req.end()
    })
}

test('rewrites only style and inline JSON-LD opening tags before compression', async (t) => {
    const port = await serve(t, (req, res) => {
        res.type('html')
        writeFixture(res)
    })
    for (const encoding of ['identity', 'gzip', 'br']) {
        const { body, headers } = await request(port, encoding)
        assert.equal(headers['content-encoding'], encoding === 'identity' ? undefined : encoding)
        const html = encoding === 'br' ? brotliDecompressSync(body) : encoding === 'gzip' ? unzipSync(body) : body
        assert.equal(html.toString(), expected)
    }
})

test('keeps the head flush ahead of the resumed body and rewrites both', async (t) => {
    let resume
    const wait = new Promise((resolve) => { resume = resolve })
    const port = await serve(t, async (req, res) => {
        res.type('html')
        res.write('<!doctype html><head><style>shell</style></head>')
        res.flush()
        await wait
        res.end('<body>resume</body><style>late</style>')
    })
    await new Promise((resolve, reject) => {
        let html = ''
        const req = http.get({ host: '127.0.0.1', port }, (res) => {
            res.on('data', (chunk) => {
                html += chunk
                if (html.includes('</head>')) resume()
            })
            res.on('end', () => {
                try {
                    assert.equal(html, '<!doctype html><head><style nonce="request-one">shell</style></head>' +
                        '<body>resume</body><style nonce="request-one">late</style>')
                    resolve()
                } catch (error) { reject(error) }
            })
        })
        req.setTimeout(3000, () => {
            resume()
            req.destroy(new Error('The head did not flush before the body resumed'))
        })
        req.on('error', reject)
    })
})

test('removes a stale length and ETag on end(chunk) and leaves HEAD alone', async (t) => {
    const original = '<style>b</style>'
    const port = await serve(t, (req, res) => {
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        res.setHeader('Content-Length', Buffer.byteLength(original))
        res.setHeader('ETag', '"original"')
        res.end(original)
    })
    const page = await request(port)
    assert.equal(page.body.toString(), '<style nonce="request-one">b</style>')
    assert.equal(page.headers['content-length'], undefined)
    assert.equal(page.headers.etag, undefined)
    const head = await request(port, 'identity', 'HEAD')
    assert.equal(head.body.length, 0)
    assert.equal(head.headers['content-length'], String(Buffer.byteLength(original)))
})

test('leaves non-HTML body and Content-Length unchanged', async (t) => {
    const text = '<style>b</style>'
    const port = await serve(t, (req, res) => {
        res.type('text/plain').setHeader('Content-Length', Buffer.byteLength(text))
        res.end(text)
    })
    const { body, headers } = await request(port)
    assert.equal(body.toString(), text)
    assert.equal(headers['content-length'], String(Buffer.byteLength(text)))
})

test('replaces stale or wrong nonces on style and inline JSON-LD tags', async (t) => {
    const port = await serve(t, (req, res) => {
        res.type('html')
        res.end(
            '<style nonce="old-nonce" data-id="1">a</style>' +
            '<style NONCE>b</style>' +
            '<script type="application/ld+json" nonce="stale">{"@type":"WebSite"}</script>' +
            '<script src="/app.js" nonce="keep-external"></script>'
        )
    })
    const { body } = await request(port)
    assert.equal(
        body.toString(),
        '<style nonce="request-one" data-id="1">a</style>' +
        '<style nonce="request-one">b</style>' +
        '<script nonce="request-one" type="application/ld+json">{"@type":"WebSite"}</script>' +
        '<script src="/app.js" nonce="keep-external"></script>'
    )
})

test('rewrites when Content-Type is set before nonceHtml (with and without compression)', async (t) => {
    for (const withCompression of [false, true]) {
        const app = express()
        app.use((req, res, next) => {
            res.locals.cspNonce = 'request-one'
            res.setHeader('Content-Type', 'text/html; charset=utf-8')
            next()
        })
        app.use(nonceHtml)
        if (withCompression) app.use(compression({ threshold: 0 }))
        app.use((req, res) => {
            res.end('<style nonce="old">a</style><script type="application/ld+json">{}</script>')
        })
        const server = app.listen(0, '127.0.0.1')
        await new Promise((resolve) => server.once('listening', resolve))
        t.after(() => server.close())
        const port = server.address().port
        const encoding = withCompression ? 'gzip' : 'identity'
        const { body, headers } = await request(port, encoding)
        const html = encoding === 'gzip' ? unzipSync(body) : body
        assert.equal(headers['content-encoding'], withCompression ? 'gzip' : undefined)
        assert.equal(
            html.toString(),
            '<style nonce="request-one">a</style><script nonce="request-one" type="application/ld+json">{}</script>'
        )
    }
})

test('rewrites when Content-Type is passed via res.writeHead and strips stale Content-Length/ETag', async (t) => {
    for (const withCompression of [false, true]) {
        const app = express()
        app.use((req, res, next) => {
            res.locals.cspNonce = 'request-one'
            next()
        })
        app.use(nonceHtml)
        if (withCompression) app.use(compression({ threshold: 0 }))
        app.use((req, res) => {
            const original = '<style>a</style><script type="application/ld+json" nonce="wrong">{}</script>'
            res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8',
                'Content-Length': String(Buffer.byteLength(original)),
                ETag: '"stale"',
            })
            res.end(original)
        })
        const server = app.listen(0, '127.0.0.1')
        await new Promise((resolve) => server.once('listening', resolve))
        t.after(() => server.close())
        const port = server.address().port
        const encoding = withCompression ? 'gzip' : 'identity'
        const { body, headers } = await request(port, encoding)
        const html = encoding === 'gzip' ? unzipSync(body) : body
        assert.equal(headers['content-encoding'], withCompression ? 'gzip' : undefined)
        assert.equal(headers['content-length'], undefined)
        assert.equal(headers.etag, undefined)
        assert.equal(
            html.toString(),
            '<style nonce="request-one">a</style><script nonce="request-one" type="application/ld+json">{}</script>'
        )
    }
})
