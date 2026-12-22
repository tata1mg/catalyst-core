// Cloud route end to end with media (task 1.4): real router, stubbed provider fetch. Covers the validation ladder for
// media (refusals happen before any provider call) and the exact request each provider receives.
const router: typeof import("../src/route.js") = require("../src/route.js")

const PNG = "data:image/png;base64,iVBORw0KGgo="
const WAV = "data:audio/wav;base64,UklGRiQAAABXQVZF"

function makeReq(body: unknown, provider: string, kind: "generate" | "stream") {
    return { method: "POST", url: `/${provider}/${kind}`, params: { provider }, body, headers: {}, on() {} }
}
function makeRes(onDone: () => void) {
    const writes: string[] = []
    const res: any = {
        statusCode: 200, jsonBody: undefined, writes, headers: {} as Record<string, string>, writableEnded: false,
        setHeader(k: string, v: string) { this.headers[k] = v },
        flushHeaders() {},
        write(c: string) { writes.push(c); return true },
        end() { this.writableEnded = true; onDone() },
        status(c: number) { this.statusCode = c; return this },
        json(b: unknown) { this.jsonBody = b; onDone() },
        on() {},
    }
    return res
}
const invoke = (req: any) => new Promise<any>((resolve, reject) => { const res = makeRes(() => resolve(res)); router.handle(req, res, (e: any) => e && reject(e)) })
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })

describe("cloud route with media", () => {
    const ORIGINAL = process.env.AI_CONFIG
    beforeEach(() => {
        process.env.AI_CONFIG = JSON.stringify({
            enabled: true,
            providers: {
                openai: { apiKey: "sk", defaultModel: "gpt-4o-mini" },
                gemini: { apiKey: "gm", defaultModel: "gemini-3.5-flash" },
                anthropic: { apiKey: "sk-ant", defaultModel: "claude-opus-4-6" },
            },
        })
    })
    afterEach(() => {
        if (ORIGINAL === undefined) delete process.env.AI_CONFIG
        else process.env.AI_CONFIG = ORIGINAL
        vi.unstubAllGlobals()
    })

    const withImage = [{ role: "user", content: [{ type: "text", text: "what is this?" }, { type: "image", data: PNG }] }]
    const withAudio = [{ role: "user", content: [{ type: "audio", data: WAV }, { type: "text", text: "transcribe" }] }]

    it("openai chat: sends image_url to the provider", async () => {
        const fetchMock = vi.fn().mockResolvedValue(ok({ choices: [{ message: { content: "a cat" } }], usage: { prompt_tokens: 5, completion_tokens: 2 } }))
        vi.stubGlobal("fetch", fetchMock)
        const res = await invoke(makeReq({ messages: withImage }, "openai", "generate"))
        expect(res.statusCode).toBe(200)
        const sent = JSON.parse(fetchMock.mock.calls[0][1].body)
        expect(sent.messages[0].content[1]).toEqual({ type: "image_url", image_url: { url: PNG } })
    })

    it("openai chat with an audio model: sends input_audio", async () => {
        const fetchMock = vi.fn().mockResolvedValue(ok({ choices: [{ message: { content: "hello" } }] }))
        vi.stubGlobal("fetch", fetchMock)
        await invoke(makeReq({ messages: withAudio, model: "gpt-audio-1.5" }, "openai", "generate"))
        const sent = JSON.parse(fetchMock.mock.calls[0][1].body)
        expect(sent.messages[0].content[0]).toEqual({ type: "input_audio", input_audio: { data: "UklGRiQAAABXQVZF", format: "wav" } })
    })

    it("gemini generateContent: sends inlineData for image and audio", async () => {
        const fetchMock = vi.fn().mockResolvedValue(ok({ candidates: [{ content: { parts: [{ text: "ok" }] } }] }))
        vi.stubGlobal("fetch", fetchMock)
        await invoke(makeReq({ messages: [{ role: "user", content: [{ type: "image", data: PNG }, { type: "audio", data: WAV }] }] }, "gemini", "generate"))
        const sent = JSON.parse(fetchMock.mock.calls[0][1].body)
        expect(sent.contents[0].parts).toEqual([
            { inlineData: { mimeType: "image/png", data: "iVBORw0KGgo=" } },
            { inlineData: { mimeType: "audio/wav", data: "UklGRiQAAABXQVZF" } },
        ])
    })

    it("gemini stateful interactions: sends typed blocks as input", async () => {
        const fetchMock = vi.fn().mockResolvedValue(ok({ id: "i1", steps: [{ type: "model_output", content: [{ text: "ok" }] }] }))
        vi.stubGlobal("fetch", fetchMock)
        await invoke(makeReq({ messages: withImage, conversationId: null }, "gemini", "generate"))
        const sent = JSON.parse(fetchMock.mock.calls[0][1].body)
        expect(sent.input).toEqual([{ type: "text", text: "what is this?" }, { type: "image", mime_type: "image/png", data: "iVBORw0KGgo=" }])
    })

    it("openai stateful responses: sends input_image", async () => {
        const fetchMock = vi.fn().mockResolvedValue(ok({ id: "r1", output: [{ type: "message", content: [{ type: "output_text", text: "ok" }] }] }))
        vi.stubGlobal("fetch", fetchMock)
        await invoke(makeReq({ messages: withImage, conversationId: null }, "openai", "generate"))
        const sent = JSON.parse(fetchMock.mock.calls[0][1].body)
        expect(sent.input[0].content[1]).toEqual({ type: "input_image", image_url: PNG })
    })

    it("refuses unsupported combinations with 400 before any provider call", async () => {
        const fetchMock = vi.fn()
        vi.stubGlobal("fetch", fetchMock)
        // gpt-4o-mini has no audio
        let res = await invoke(makeReq({ messages: withAudio }, "openai", "generate"))
        expect(res.statusCode).toBe(400)
        expect(JSON.stringify(res.jsonBody)).toMatch(/unsupported-modality/)
        // stateful gemini audio is unconfirmed
        res = await invoke(makeReq({ messages: withAudio, conversationId: null }, "gemini", "generate"))
        expect(res.statusCode).toBe(400)
        expect(fetchMock).not.toHaveBeenCalled()
    })

    it("refuses malformed parts with 400 and never echoes the media back", async () => {
        const fetchMock = vi.fn()
        vi.stubGlobal("fetch", fetchMock)
        const res = await invoke(makeReq({ messages: [{ role: "user", content: [{ type: "image", data: "http://evil/x.png" }] }] }, "gemini", "generate"))
        expect(res.statusCode).toBe(400)
        expect(JSON.stringify(res.jsonBody)).not.toContain("evil")
        expect(fetchMock).not.toHaveBeenCalled()
    })

    it("stream path validates too", async () => {
        const fetchMock = vi.fn()
        vi.stubGlobal("fetch", fetchMock)
        const res = await invoke(makeReq({ messages: withAudio }, "openai", "stream"))
        expect(res.statusCode).toBe(400)
        expect(fetchMock).not.toHaveBeenCalled()
    })

    it("item 4: maps developer role and image_url parts end-to-end across OpenAI, Gemini, and Anthropic", async () => {
        const remote = "https://example.com/chart.png"
        const devAndDataImage = [
            { role: "developer", content: "Return concise JSON." },
            { role: "user", content: [{ type: "text", text: "analyse" }, { type: "image_url", image_url: { url: PNG } }] },
        ]
        const devAndRemoteImage = [
            { role: "developer", content: "Return concise JSON." },
            { role: "user", content: [{ type: "text", text: "analyse" }, { type: "image_url", image_url: { url: remote, detail: "high" } }] },
        ]

        // 1. OpenAI Chat (stateless): keeps developer role and image_url
        let fetchMock = vi.fn().mockResolvedValue(ok({ choices: [{ message: { content: "ok" } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }))
        vi.stubGlobal("fetch", fetchMock)
        let res = await invoke(makeReq({ messages: devAndRemoteImage }, "openai", "generate"))
        expect(res.statusCode).toBe(200)
        let sent = JSON.parse(fetchMock.mock.calls[0][1].body)
        expect(sent.messages).toEqual(devAndRemoteImage)

        // 2. OpenAI Responses (stateful): keeps developer role and maps image_url -> input_image
        fetchMock = vi.fn().mockResolvedValue(ok({ id: "r_dev", output: [{ type: "message", content: [{ type: "output_text", text: "ok" }] }] }))
        vi.stubGlobal("fetch", fetchMock)
        res = await invoke(makeReq({ messages: devAndRemoteImage, conversationId: null }, "openai", "generate"))
        expect(res.statusCode).toBe(200)
        sent = JSON.parse(fetchMock.mock.calls[0][1].body)
        expect(sent.input[0]).toEqual({ role: "developer", content: "Return concise JSON." })
        expect(sent.input[1].content).toEqual([
            { type: "input_text", text: "analyse" },
            { type: "input_image", image_url: remote },
        ])

        // 3. Gemini stateless (generateContent): developer -> system_instruction, data image_url -> inlineData; remote http(s) -> 400 before fetch
        fetchMock = vi.fn().mockResolvedValue(ok({ candidates: [{ content: { parts: [{ text: "ok" }] } }] }))
        vi.stubGlobal("fetch", fetchMock)
        res = await invoke(makeReq({ messages: devAndDataImage }, "gemini", "generate"))
        expect(res.statusCode).toBe(200)
        sent = JSON.parse(fetchMock.mock.calls[0][1].body)
        expect(sent.system_instruction).toEqual({ parts: [{ text: "Return concise JSON." }] })
        expect(sent.contents).toEqual([{ role: "user", parts: [{ text: "analyse" }, { inlineData: { mimeType: "image/png", data: "iVBORw0KGgo=" } }] }])

        fetchMock.mockClear()
        res = await invoke(makeReq({ messages: devAndRemoteImage }, "gemini", "generate"))
        expect(res.statusCode).toBe(400)
        expect(fetchMock).not.toHaveBeenCalled()

        // 4. Gemini stateful (Interactions): developer -> string system_instruction, data image_url -> typed image block
        fetchMock = vi.fn().mockResolvedValue(ok({ id: "i_dev", steps: [{ type: "model_output", content: [{ text: "ok" }] }] }))
        vi.stubGlobal("fetch", fetchMock)
        res = await invoke(makeReq({ messages: devAndDataImage, conversationId: null }, "gemini", "generate"))
        expect(res.statusCode).toBe(200)
        sent = JSON.parse(fetchMock.mock.calls[0][1].body)
        expect(sent.system_instruction).toBe("Return concise JSON.")
        expect(sent.input).toEqual([
            { type: "text", text: "analyse" },
            { type: "image", mime_type: "image/png", data: "iVBORw0KGgo=" },
        ])

        // 5. Anthropic Messages: developer -> top-level system, image_url (both data and url) -> base64/url source before text
        fetchMock = vi.fn().mockResolvedValue(ok({ content: [{ type: "text", text: "ok" }], usage: { input_tokens: 1, output_tokens: 1 } }))
        vi.stubGlobal("fetch", fetchMock)
        res = await invoke(makeReq({ messages: devAndRemoteImage }, "anthropic", "generate"))
        expect(res.statusCode).toBe(200)
        sent = JSON.parse(fetchMock.mock.calls[0][1].body)
        expect(sent.system).toBe("Return concise JSON.")
        expect(sent.messages).toEqual([
            {
                role: "user",
                content: [
                    { type: "image", source: { type: "url", url: remote } },
                    { type: "text", text: "analyse" },
                ],
            },
        ])
    })

    it("handles 8 concurrent developer + image_url requests across providers cleanly", async () => {
        const fetchMock = vi.fn(async (url: string) => {
            if (new URL(url).hostname === "api.anthropic.com") return ok({ content: [{ type: "text", text: "ant" }], usage: {} })
            if (new URL(url).hostname === "generativelanguage.googleapis.com") return ok({ candidates: [{ content: { parts: [{ text: "gem" }] } }] })
            return ok({ choices: [{ message: { content: "oai" } }], usage: {} })
        })
        vi.stubGlobal("fetch", fetchMock)
        const payload = [
            { role: "developer", content: "Concurrent check." },
            { role: "user", content: [{ type: "text", text: "ping" }, { type: "image_url", image_url: { url: PNG } }] },
        ]
        const providers = ["openai", "gemini", "anthropic", "openai", "gemini", "anthropic", "openai", "anthropic"]
        const results = await Promise.all(providers.map((p) => invoke(makeReq({ messages: payload }, p, "generate"))))
        expect(results.every((r) => r.statusCode === 200)).toBe(true)
        expect(fetchMock).toHaveBeenCalledTimes(8)
    })
})
