// Contract with React's streaming runtime. PPR's reveal-throttle switch (prepareReactScripts in
// src/server/renderer/ppr.ts) depends on two React 19.2 internals: the prelude ends with
// `<script id="_R_">` that sets `$RT`, and the reveal runtime ($RV) reads and writes `$RT`.
// If a React upgrade renames either, these tests fail before the override silently stops working.
import React, { Suspense } from "react"
import { PassThrough } from "node:stream"
import { describe, it, expect, afterEach } from "vitest"
import { prerenderToNodeStream } from "react-dom/static"
import * as ReactDOMServer from "react-dom/server"
import { prepareReactScripts } from "../../src/server/renderer/ppr.js"

// Synchronous at runtime (the handler uses it the same way); the published types say Promise.
const resumeToPipeableStream: any = (ReactDOMServer as any).resumeToPipeableStream

const h = React.createElement

const renderShellAndResume = async () => {
    let ready = false
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => (release = r))
    const Slow = () => {
        if (!ready) throw gate
        return h("p", null, "content")
    }
    const App = () =>
        h("html", null, h("body", null, h(Suspense, { fallback: h("p", null, "skeleton") }, h(Slow))))

    const controller = new AbortController()
    const pending = prerenderToNodeStream(h(App), { signal: controller.signal, onError: () => {} })
    setTimeout(() => controller.abort(), 20)
    const { prelude, postponed } = await pending
    let shell = ""
    for await (const chunk of prelude) shell += chunk

    ready = true
    release()
    const out = new PassThrough()
    let resumed = ""
    out.on("data", (c) => (resumed += c))
    const ended = new Promise((r) => out.on("end", r))
    const stream = resumeToPipeableStream(h(App), postponed as any, {
        onAllReady: () => stream.pipe(out),
        onError: () => {},
    })
    await ended
    return { shell, resumed }
}

describe("React streaming runtime contract used by PPR", () => {
    afterEach(() => {
        delete (process.env as any).PPR_REVEAL_THROTTLE
    })

    it("the prelude ends with React's <script id=\"_R_\"> that sets $RT, and resume reveals through $RT", async () => {
        const { shell, resumed } = await renderShellAndResume()
        expect(shell).toMatch(/<script id="_R_">[^<]*\$RT[^<]*<\/script>/)
        expect(resumed).toContain("$RT")
    })

    it("prepareReactScripts removes React's timer and pins $RT when the throttle is off", async () => {
        const { shell } = await renderShellAndResume()
        const out = prepareReactScripts(shell, null)
        expect(out).not.toContain('id="_R_"')
        expect(out).toContain('Object.defineProperty(window,"$RT"')
    })

    it("prepareReactScripts keeps React's timer, with the nonce placeholder, when the throttle is on", async () => {
        ;(process.env as any).PPR_REVEAL_THROTTLE = true
        const { shell } = await renderShellAndResume()
        expect(prepareReactScripts(shell, "PLACEHOLDER")).toContain('<script id="_R_" nonce="PLACEHOLDER">')
    })
})
