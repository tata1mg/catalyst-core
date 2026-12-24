import PluginBridge from "catalyst-core/PluginBridge"
import { ERROR_CODES, createError } from "catalyst-core/errors"

const PLUGIN_ID = "io.catalyst.contacts"

export function isNativeApp() {
    return PluginBridge.hasAndroidBridge() || PluginBridge.hasIOSBridge()
}

export function hasNativeCommand(command) {
    return PluginBridge.hasCommand({ pluginId: PLUGIN_ID, command })
}

function toError(payload) {
    const code =
        payload?.code === "PERMISSION_DENIED"
            ? ERROR_CODES.RUNTIME_NATIVE_PERMISSION_DENIED
            : ERROR_CODES.RUNTIME_NATIVE_INTERNAL_ERROR
    return createError(code, { message: payload?.message, cause: payload })
}

/**
 * Runs "pick" or "readAll". The contacts arrive in pages, `onPage` for each one and then `onSuccess`,
 * so that no single bridge message carries the whole address book.
 *
 * Resolves with { contacts, permission }, or null when the person closed the picker.
 */
export function requestContacts(command) {
    return new Promise((resolve, reject) => {
        PluginBridge.init()

        let requestId = null
        const contacts = []
        const removers = []
        const finish = (settle, value) => {
            removers.forEach((remove) => remove())
            settle(value)
        }
        const on = (eventName, handler, pluginId = PLUGIN_ID) => {
            removers.push(
                PluginBridge.register({
                    pluginId,
                    eventName,
                    command,
                    handler: (payload, meta) => {
                        if (meta.requestId === requestId) handler(payload)
                    },
                })
            )
        }

        on("onPage", (page) => contacts.push(...page.contacts))
        on("onSuccess", ({ total, permission }) => {
            if (contacts.length !== total) {
                const message = `Received ${contacts.length} of ${total} contacts`
                finish(reject, toError({ message }))
                return
            }
            finish(resolve, { contacts, permission })
        })
        on("onCancel", () => finish(resolve, null))
        on("onError", (payload) => finish(reject, toError(payload)))
        on("PLUGIN_BRIDGE_ERROR", (payload) => finish(reject, toError(payload)), "__bridge__")

        try {
            requestId = PluginBridge.emit({ pluginId: PLUGIN_ID, command })
        } catch (error) {
            finish(reject, toError({ message: error.message }))
        }
    })
}
