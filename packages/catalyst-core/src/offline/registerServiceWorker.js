let registered = false

function isNativeWebView() {
    if (typeof window === "undefined") return false
    return !!(window.NativeBridge || window.webkit?.messageHandlers?.NativeBridge)
}

// Browsers that registered the worker under an earlier build keep it until it
// is unregistered. An app's own worker at the same scope is left alone.
function removeCatalystServiceWorker() {
    navigator.serviceWorker
        .getRegistration("/")
        .then(async (registration) => {
            const worker = registration?.active || registration?.waiting || registration?.installing
            if (!worker || new URL(worker.scriptURL).pathname !== "/catalyst-sw.js") return

            await registration.unregister()
            const cacheNames = await caches.keys()
            await Promise.all(
                cacheNames
                    .filter((name) => name.startsWith("catalyst-offline"))
                    .map((name) => caches.delete(name))
            )
        })
        .catch(() => {})
}

export function registerCatalystServiceWorker() {
    if (registered) return
    if (typeof window === "undefined" || typeof navigator === "undefined") return
    if (process.env.NODE_ENV !== "production") return
    if (isNativeWebView()) return
    if (!("serviceWorker" in navigator)) return

    registered = true

    // Replaced at build time (see getClientEnvVariables): false when config.json
    // turns snapshots off or no route is flagged `offline: true`.
    if (process.env.OFFLINE_SNAPSHOTS_ENABLE === false) {
        removeCatalystServiceWorker()
        return
    }

    const register = () => {
        navigator.serviceWorker
            .register("/catalyst-sw.js", {
                scope: "/",
                updateViaCache: "none",
            })
            .catch(() => {
                registered = false
            })
    }

    if (document.readyState === "complete") {
        register()
    } else {
        window.addEventListener("load", register, { once: true })
    }
}
