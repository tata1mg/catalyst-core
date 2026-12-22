import { describe, expect, it } from "vitest"
import { createElement } from "react"
import { renderToString } from "react-dom/server"
import * as hooks from "../../src/native/bridge/hooks"
import WebBridge from "../../src/native/bridge/WebBridge"

// The node test environment has no `window`: this is a server render. Loading
// the hooks must not try to attach the bridge there.
describe("bridge during server rendering", () => {
    it("is not attached when the hooks are loaded", () => {
        expect(typeof window).toBe("undefined")
        expect((globalThis as any).WebBridge).toBeUndefined()
        expect(WebBridge.ensureAttached()).toBeNull()
    })

    it("lets hooks render on the server", () => {
        const Probe = () => {
            const haptic = hooks.useHapticFeedback()
            hooks.useNotification()
            hooks.useNetworkStatus()
            return createElement("div", null, haptic.isNative ? "native" : "web")
        }

        expect(renderToString(createElement(Probe))).toContain("web")
        expect((globalThis as any).WebBridge).toBeUndefined()
    })
})
