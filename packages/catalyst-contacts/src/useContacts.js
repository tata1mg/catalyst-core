import { useCallback, useRef, useState, useSyncExternalStore } from "react"
import { ERROR_CODES, createError } from "catalyst-core/errors"
import { hasNativeCommand, isNativeApp, requestContacts } from "./nativeContacts.js"
import { hasWebPicker, pickWebContacts } from "./webContacts.js"

const canPickNow = () => hasNativeCommand("pick") || (!isNativeApp() && hasWebPicker())
const canReadAllNow = () => hasNativeCommand("readAll")

const neverChanges = () => () => {}
const onServer = () => false

/** False in the server's HTML and while hydrating, then the real answer, so the two always match. */
const useBrowserFact = (read) => useSyncExternalStore(neverChanges, read, onServer)

const runPick = () => (hasNativeCommand("pick") ? requestContacts("pick") : pickWebContacts())
const runReadAll = () => requestContacts("readAll")

export function useContacts() {
    const isNative = useBrowserFact(isNativeApp)
    const canPick = useBrowserFact(canPickNow)
    const canReadAll = useBrowserFact(canReadAllNow)

    const [data, setData] = useState(null)
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState(null)
    const [permission, setPermission] = useState(null)
    const running = useRef(false)

    const run = useCallback(async (name, isSupported, operation) => {
        if (running.current) return
        if (!isSupported()) {
            setError(
                createError(ERROR_CODES.RUNTIME_NATIVE_FEATURE_UNSUPPORTED, {
                    message: `Contacts: ${name} is not supported here`,
                    details: isNativeApp()
                        ? "This build of the app does not contain the contacts plugin. Set WEBVIEW_CONFIG.plugins.contacts to true and rebuild it."
                        : undefined,
                })
            )
            return
        }

        running.current = true
        setLoading(true)
        setError(null)
        try {
            const result = await operation()
            if (result?.permission) setPermission(result.permission)
            // Picking nobody is the same as closing the picker: what was there stays.
            if (result && (name !== "pick" || result.contacts.length > 0)) setData(result.contacts)
        } catch (failure) {
            if (failure.cause?.permission) setPermission(failure.cause.permission)
            setError(failure)
        } finally {
            running.current = false
            setLoading(false)
        }
    }, [])

    const pick = useCallback(() => {
        run("pick", canPickNow, runPick)
    }, [run])

    const readAll = useCallback(() => {
        run("readAll", canReadAllNow, runReadAll)
    }, [run])

    const clearError = useCallback(() => setError(null), [])

    const clear = useCallback(() => {
        setData(null)
        setError(null)
    }, [])

    return {
        data,
        loading,
        error,
        permission,
        isNative,
        isWeb: !isNative,
        canPick,
        canReadAll,
        pick,
        readAll,
        clear,
        clearError,
    }
}
