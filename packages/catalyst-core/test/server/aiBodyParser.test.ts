import { afterEach, describe, expect, it } from "vitest"
import express from "express"
import bodyParser from "body-parser"
import type { Server } from "node:http"
import { resolveAIBodyConfig, resolveAIBasePath, mountAIBodyParser } from "../../src/server/utils/aiBodyParser.js"

// Image/audio requests to the AI route are far larger than body-parser's 100 kb default. Only the AI path gets the
// larger limit; every other route keeps the default. These tests go through a real HTTP server because the original
// failure (413 before the router ran) cannot be seen by calling the router directly.

describe("resolveAIBodyConfig", () => {
    it("returns null when catalyst-ai is not installed and AI_CONFIG is empty", () => {
        expect(resolveAIBodyConfig({})).toBeNull()
    })

    it("defaults to /ai and 20 MB when catalyst-ai is installed", () => {
        expect(resolveAIBodyConfig({}, { installed: true })).toEqual({ basePath: "/ai", limit: "20mb" })
    })

    it("honours basePath and maxRequestMB when AI_CONFIG is set", () => {
        expect(resolveAIBodyConfig({ basePath: "/api/ai", maxRequestMB: 8 })).toEqual({ basePath: "/api/ai", limit: "8mb" })
    })

    it("ignores nonsense limits and falls back to the default", () => {
        for (const bad of [0, -3, "lots", NaN, null, 5000]) {
            expect(resolveAIBodyConfig({ maxRequestMB: bad as any }).limit).toBe("20mb")
        }
    })

    it("returns null when AI is disabled", () => {
        expect(resolveAIBodyConfig({ enabled: false })).toBeNull()
        expect(resolveAIBodyConfig({ enabled: false }, { installed: true })).toBeNull()
    })
})

describe("mountAIBodyParser (real HTTP)", () => {
    let server: Server | undefined
    afterEach(() => new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve())))

    async function start(aiConfig: object, options?: { installed?: boolean }) {
        const app = express()
        // Same order as expressServer.ts: AI parser first, then the global default parser.
        mountAIBodyParser(app, aiConfig, options)
        app.use(bodyParser.json())
        app.post("/ai/echo", (req, res) => res.json({ bytes: JSON.stringify(req.body).length }))
        app.post("/other", (req, res) => res.json({ bytes: JSON.stringify(req.body).length }))
        await new Promise<void>((resolve) => (server = app.listen(0, resolve)))
        const { port } = server!.address() as { port: number }
        return (path: string, megabytes: number) =>
            fetch(`http://127.0.0.1:${port}${path}`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ blob: "a".repeat(megabytes * 1024 * 1024) }),
            })
    }

    it("rejects large bodies on /ai when catalyst-ai is not installed and AI_CONFIG is unset", async () => {
        const post = await start({})
        expect((await post("/ai/echo", 1)).status).toBe(413)
    })

    it("accepts a 3 MB body on the AI path when catalyst-ai is installed", async () => {
        const post = await start({}, { installed: true })
        const res = await post("/ai/echo", 3)
        expect(res.status).toBe(200)
    })

    it("rejects a body over the AI limit with 413", async () => {
        const post = await start({ maxRequestMB: 2 })
        expect((await post("/ai/echo", 3)).status).toBe(413)
    })

    it("keeps the default 100 kb limit on other routes", async () => {
        const post = await start({}, { installed: true })
        expect((await post("/other", 1)).status).toBe(413)
    })

    it("does not touch other routes when the base path is customised", async () => {
        const post = await start({ basePath: "/ai" })
        expect((await post("/other", 1)).status).toBe(413)
    })

    it("accepts both 24s (~1.02 MB) and 30s (~1.28 MB) WAV base64 fixtures when AI is available", async () => {
        const post = await start({}, { installed: true })
        // 16 kHz mono 16-bit PCM WAV encoded as base64 data URL (4/3 inflation)
        const bytes24s = Math.ceil((24 * 32_000 * 4) / 3)
        const bytes30s = Math.ceil((30 * 32_000 * 4) / 3)
        const port = (server!.address() as { port: number }).port
        const sendBytes = (bytes: number) =>
            fetch(`http://127.0.0.1:${port}/ai/echo`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ audio: `data:audio/wav;base64,${"A".repeat(bytes)}` }),
            })
        expect((await sendBytes(bytes24s)).status).toBe(200)
        expect((await sendBytes(bytes30s)).status).toBe(200)
    })
})

describe("resolveAIBasePath", () => {
    it("keeps a plain path, without a trailing slash", () => {
        expect(resolveAIBasePath("/ai")).toBe("/ai")
        expect(resolveAIBasePath("/api/ai/")).toBe("/api/ai")
        expect(resolveAIBasePath(" /v1/ai ")).toBe("/v1/ai")
    })

    it("falls back to /ai for the root, which would put the big-body parser in front of every route", () => {
        expect(resolveAIBasePath("/")).toBe("/ai")
        expect(resolveAIBasePath("//")).toBe("/ai")
        expect(resolveAIBodyConfig({ basePath: "/" })?.basePath).toBe("/ai")
    })

    it("falls back to /ai for values that are not a plain path, which could make app.use() throw", () => {
        for (const bad of [undefined, null, 5, true, {}, [], "", "ai", "/a b", "/a*", "/(x)", "/../x", "/a//b", "http://x/y"]) {
            expect(resolveAIBasePath(bad)).toBe("/ai")
        }
        expect(resolveAIBodyConfig({ basePath: { not: "a path" } })?.basePath).toBe("/ai")
    })
})
