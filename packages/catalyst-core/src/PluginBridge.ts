// By name, not `default`, for the reason given in WebBridge.ts.
import { PluginBridge } from "./native/plugin-bridge/PluginBridge.js"

/** What a handler learns about the callback it received. */
export interface PluginCallbackMeta {
    pluginId: string
    eventName: string
    command: string | null
    /** The id {@link PluginBridgeApi.emit} returned for the request this answers, or null. */
    requestId: string | null
}

export interface PluginCallbackRegistration {
    pluginId: string
    eventName: string
    /** Only callbacks that answer this command. Omit it for all of them. */
    command?: string
    handler: (payload: any, meta: PluginCallbackMeta) => void
}

/** The web side of the native plugins: sends a plugin commands and receives its callbacks. */
export interface PluginBridgeApi {
    /** Must run in the browser before `emit` and `register`. Safe to call again. */
    init: () => PluginBridgeApi
    /** Whether this native build contains the plugin and the command. False outside a native app. */
    hasCommand: (target: { pluginId: string; command: string }) => boolean
    hasAndroidBridge: () => boolean
    hasIOSBridge: () => boolean
    /** Sends a command and returns its request id. Throws outside a native app. */
    emit: (request: { pluginId: string; command: string; data?: object | null }) => string
    /** Returns a function that removes the handler. */
    register: (registration: PluginCallbackRegistration) => () => boolean
}

const api = PluginBridge as unknown as PluginBridgeApi

/** @docs export:catalyst-core/PluginBridge:default */
export default api
