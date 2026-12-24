import { createElement } from "react"
import { renderToString } from "react-dom/server"
import { act, cleanup, renderHook, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useContacts } from "../src/index.js"

const PLUGIN_ID = "io.catalyst.contacts"
const COMMANDS = { [PLUGIN_ID]: ["pick", "readAll"] }

interface Request {
    pluginId: string
    command: string
    requestId: string
}

const win = window as any
let requests: Request[]

/** The two shells differ in how a message goes out and in how a callback comes back. */
const shells = {
    ios: {
        install(plugins: object | undefined = COMMANDS) {
            win.webkit = {
                messageHandlers: { PluginBridge: { postMessage: (m: Request) => requests.push(m) } },
            }
            win.CatalystPlugins = plugins
        },
        reply({ requestId, command }: Request, eventName: string, payload: unknown, pluginId = PLUGIN_ID) {
            win.PluginBridgeWeb.dispatch(JSON.stringify({ pluginId, eventName, payload, requestId, command }))
        },
    },
    android: {
        install(plugins: object | undefined = COMMANDS) {
            win.PluginBridge = {
                emit: (message: string) => requests.push(JSON.parse(message)),
                getPlugins: () => JSON.stringify(plugins),
            }
        },
        reply({ requestId, command }: Request, eventName: string, payload: unknown, pluginId = PLUGIN_ID) {
            win.PluginBridgeWeb.callback(pluginId, eventName, payload, requestId, command)
        },
    },
}

const contacts = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `c${i}` }))

beforeEach(() => {
    requests = []
})

afterEach(() => {
    cleanup()
    delete win.webkit
    delete win.CatalystPlugins
    delete win.PluginBridge
    delete (navigator as any).contacts
})

describe.each(["ios", "android"] as const)("useContacts in the %s app", (platform) => {
    const shell = shells[platform]

    function start(command: "pick" | "readAll") {
        shell.install()
        const { result } = renderHook(() => useContacts())
        act(() => result.current[command]())
        return {
            result,
            reply: (...args: [string, unknown, string?]) =>
                act(async () => shell.reply(requests[0], ...args)),
        }
    }

    it("reports what the build supports", () => {
        shell.install()
        const { result } = renderHook(() => useContacts())
        expect(result.current).toMatchObject({
            data: null,
            loading: false,
            error: null,
            permission: null,
            isNative: true,
            isWeb: false,
            canPick: true,
            canReadAll: true,
        })
    })

    it("sends the command and joins the pages in order", async () => {
        const { result, reply } = start("readAll")
        expect(requests).toEqual([
            { pluginId: PLUGIN_ID, command: "readAll", data: null, requestId: expect.any(String) },
        ])
        expect(result.current.loading).toBe(true)

        const all = contacts(250)
        await reply("onPage", { contacts: all.slice(0, 100) })
        await reply("onPage", { contacts: all.slice(100, 200) })
        await reply("onPage", { contacts: all.slice(200) })
        expect(result.current.data).toBeNull()
        await reply("onSuccess", { total: 250, permission: "granted" })

        expect(result.current).toMatchObject({
            data: all,
            loading: false,
            error: null,
            permission: "granted",
        })
    })

    it("fails when the shell refuses the message", async () => {
        shell.install()
        const refuse = () => {
            throw new Error("bridge is gone")
        }
        if (platform === "ios") win.webkit.messageHandlers.PluginBridge.postMessage = refuse
        else win.PluginBridge.emit = refuse

        const { result } = renderHook(() => useContacts())
        await act(async () => result.current.pick())
        expect(result.current.loading).toBe(false)
        expect(result.current.error).not.toBeNull()
    })

    it("fails when a page went missing", async () => {
        const { result, reply } = start("readAll")
        await reply("onPage", { contacts: contacts(100) })
        await reply("onSuccess", { total: 200, permission: "granted" })
        expect(result.current.data).toBeNull()
        expect(result.current.error?.message).toBe("Received 100 of 200 contacts")
    })

    it("tells limited access apart, also with no contacts shared", async () => {
        const { result, reply } = start("readAll")
        await reply("onSuccess", { total: 0, permission: "limited" })
        expect(result.current).toMatchObject({ data: [], permission: "limited", error: null })
    })

    it.each(["denied", "blocked"])("reports a refusal as %s", async (permission) => {
        const { result, reply } = start("readAll")
        await reply("onError", {
            code: "PERMISSION_DENIED",
            message: "Contacts permission denied",
            permission,
        })
        expect(result.current).toMatchObject({ data: null, loading: false, permission })
        expect(result.current.error?.code).toBe("RUNTIME-NATIVE-001")
        act(() => result.current.clearError())
        expect(result.current.error).toBeNull()
    })

    it("keeps the earlier contacts when the picker is closed or left empty", async () => {
        const { result, reply } = start("pick")
        await reply("onPage", { contacts: contacts(2) })
        await reply("onSuccess", { total: 2, permission: null })
        expect(result.current).toMatchObject({ data: contacts(2), permission: null })

        act(() => result.current.pick())
        await act(async () => shell.reply(requests[1], "onCancel", null))
        expect(result.current).toMatchObject({ data: contacts(2), loading: false, error: null })

        act(() => result.current.pick())
        await act(async () => shell.reply(requests[2], "onSuccess", { total: 0, permission: null }))
        expect(result.current.data).toEqual(contacts(2))

        act(() => result.current.clear())
        expect(result.current.data).toBeNull()
    })

    it("ignores a call while another is running", () => {
        const { result } = start("pick")
        act(() => result.current.pick())
        act(() => result.current.readAll())
        expect(requests).toHaveLength(1)
    })

    it("gives each component the answer to its own request", async () => {
        shell.install()
        const first = renderHook(() => useContacts()).result
        const second = renderHook(() => useContacts()).result
        act(() => first.current.readAll())
        act(() => second.current.readAll())
        await act(async () => {
            shell.reply(requests[1], "onPage", { contacts: contacts(1) })
            shell.reply(requests[1], "onSuccess", { total: 1, permission: "granted" })
        })
        expect(second.current.data).toEqual(contacts(1))
        expect(first.current).toMatchObject({ data: null, loading: true })
    })

    it("surfaces an error from the bridge itself", async () => {
        const { result, reply } = start("readAll")
        await reply(
            "PLUGIN_BRIDGE_ERROR",
            { code: "PLUGIN_EXECUTION_FAILED", message: "Plugin execution failed" },
            "__bridge__"
        )
        expect(result.current.loading).toBe(false)
        expect(result.current.error?.message).toBe("Plugin execution failed")
    })

    it("is unsupported in a build without the plugin, even where the browser has a picker", () => {
        shell.install({})
        ;(navigator as any).contacts = { select: vi.fn() }
        const { result } = renderHook(() => useContacts())
        expect(result.current).toMatchObject({ isNative: true, canPick: false, canReadAll: false })
        act(() => result.current.readAll())
        expect(requests).toEqual([])
        expect(result.current.error?.code).toBe("RUNTIME-NATIVE-014")
        expect(result.current.error?.details).toContain("WEBVIEW_CONFIG.plugins.contacts")
    })
})

it("is unsupported in an Android app built before the shell reported its plugins", () => {
    win.PluginBridge = { emit: vi.fn() }
    const { result } = renderHook(() => useContacts())
    expect(result.current).toMatchObject({ isNative: true, canPick: false, canReadAll: false })
})

describe("useContacts in a browser", () => {
    it("is unsupported without the Contact Picker API", () => {
        const { result } = renderHook(() => useContacts())
        expect(result.current).toMatchObject({
            isNative: false,
            isWeb: true,
            canPick: false,
            canReadAll: false,
        })
        act(() => result.current.pick())
        expect(result.current).toMatchObject({ loading: false, error: { code: "RUNTIME-NATIVE-014" } })
    })

    it("picks with the Contact Picker API and returns the same shape", async () => {
        const select = vi.fn().mockResolvedValue([
            {
                name: ["Asha Example"],
                email: ["asha@example.com"],
                tel: ["+91 98765 43210"],
                address: [
                    {
                        addressLine: ["1 Test Street", "Flat 2"],
                        city: "Pune",
                        region: "",
                        postalCode: "411001",
                        country: "IN",
                    },
                ],
            },
        ])
        ;(navigator as any).contacts = {
            select,
            getProperties: async () => ["name", "email", "tel", "address", "icon"],
        }
        const { result } = renderHook(() => useContacts())
        expect(result.current).toMatchObject({ canPick: true, canReadAll: false })

        act(() => result.current.pick())
        await waitFor(() => expect(result.current.loading).toBe(false))

        expect(select).toHaveBeenCalledWith(["name", "email", "tel", "address"], { multiple: true })
        expect(result.current.data).toEqual([
            {
                id: null,
                displayName: "Asha Example",
                namePrefix: null,
                givenName: null,
                middleName: null,
                familyName: null,
                nameSuffix: null,
                nickname: null,
                organization: null,
                jobTitle: null,
                birthday: null,
                emails: [{ label: null, value: "asha@example.com" }],
                phones: [{ label: null, value: "+91 98765 43210" }],
                relations: [],
                addresses: [
                    {
                        label: null,
                        street: "1 Test Street\nFlat 2",
                        city: "Pune",
                        region: null,
                        postalCode: "411001",
                        country: "IN",
                    },
                ],
            },
        ])
    })

    it("reports a picker that could not open", async () => {
        ;(navigator as any).contacts = {
            getProperties: async () => ["name"],
            select: async () => {
                throw new DOMException("Unable to open a contact selector", "InvalidStateError")
            },
        }
        const { result } = renderHook(() => useContacts())
        act(() => result.current.pick())
        await waitFor(() => expect(result.current.error?.message).toBe("Unable to open a contact selector"))
    })
})

it("renders on the server as unsupported", () => {
    shells.ios.install()
    const Probe = () => {
        const { canPick, canReadAll, isNative } = useContacts()
        return createElement("p", null, JSON.stringify([canPick, canReadAll, isNative]))
    }
    expect(renderToString(createElement(Probe))).toBe("<p>[false,false,false]</p>")
})
