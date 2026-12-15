// @vitest-environment node
//
// Server-side Split coverage (#347/#348-style split). The jsdom
// Split.test.jsx cannot reach these branches -- Split checks
// `typeof window === "undefined"` and jsdom always defines window. Routed
// to the "node" project by the *.server.test.* include/exclude split in
// vitest.config.ts.

import React from "react"
import { Writable } from "node:stream"
import { renderToPipeableStream, renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import Split, { split } from "./Split.jsx"

afterEach(() => {
    delete global.__CHUNK_EXTRACTOR__
    vi.restoreAllMocks()
})

describe("Split (server)", () => {
    it("with ssr enabled: registers the component with the chunk extractor and renders children in Suspense", () => {
        const addComponent = vi.fn()
        global.__CHUNK_EXTRACTOR__ = { addComponent }

        const html = renderToStaticMarkup(
            <Split ssr cacheKey="pages/Widget" fallback={<span>fallback</span>}>
                <p>real child</p>
            </Split>,
        )

        expect(addComponent).toHaveBeenCalledWith("pages/Widget")
        expect(html).toContain("real child")
    })

    it("with ssr enabled and no chunk extractor present: still renders children (no throw)", () => {
        const html = renderToStaticMarkup(
            <Split ssr cacheKey="pages/NoExtractor">
                <p>child ok</p>
            </Split>,
        )
        expect(html).toContain("child ok")
    })

    it("with ssr disabled: renders the fallback wrapped in a <div> to match the client hydration shape", () => {
        const html = renderToStaticMarkup(
            <Split ssr={false} cacheKey="pages/Deferred" fallback={<span>loading…</span>}>
                <p>should not appear</p>
            </Split>,
        )
        expect(html).toBe("<div><span>loading…</span></div>")
        expect(html).not.toContain("should not appear")
    })
})

// Streams a full document the way the server renderer does (pipe on shell ready) and
// resolves with the complete HTML once the stream ends.
const renderDocument = (element) =>
    new Promise((resolve, reject) => {
        let html = ""
        const sink = new Writable({
            write(chunk, _encoding, callback) {
                html += chunk
                callback()
            },
            final(callback) {
                callback()
                resolve(html)
            },
        })
        const { pipe } = renderToPipeableStream(
            <html>
                <head />
                <body>{element}</body>
            </html>,
            { onShellReady: () => pipe(sink), onError: reject }
        )
    })

describe("split() route (server, first render)", () => {
    it("renders in the shell once load() has resolved, so the page's head tags reach <head>", async () => {
        const Page = () => (
            <>
                <meta name="description" content="page description" />
                <p>page content</p>
            </>
        )
        const Route = split(() => Promise.resolve({ default: Page }), { ssr: true })

        // serverDataFetcher awaits load() for every matched route before rendering.
        await Route.load()
        const html = await renderDocument(<Route />)

        const head = html.slice(0, html.indexOf("</head>"))
        expect(head).toContain('<meta name="description" content="page description"/>')
        // No suspended boundary: the page was not streamed after the shell.
        expect(html).not.toContain('<template id="B:')
        expect(html).toContain("<p>page content</p>")
    })

    it("preserves setMetaData attached to the split() wrapper after load() when the module defines none", async () => {
        const Page = () => <p>page content</p>
        const Route = split(() => Promise.resolve({ default: Page }), { ssr: true })
        const setMetaData = () => [<title key="title">From wrapper</title>]
        Route.setMetaData = setMetaData

        await Route.load()
        expect(Route.setMetaData).toBe(setMetaData)
    })
})
