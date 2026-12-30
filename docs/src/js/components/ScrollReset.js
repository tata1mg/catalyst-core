import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router'

/**
 * Resets the window scroll position on route change. Without this, switching
 * bottom-nav tabs keeps the previous screen's scroll offset — and because
 * document height differs per tab, the browser clamps the offset and the
 * viewport lurches.
 *
 * The reset runs after the route swaps, underneath useNativeTransition's
 * snapshot/overlay, so it is never visible. When the target URL carries a
 * #hash, scrolls that element into view after paint instead of resetting to top.
 * On the very first render of a page load, the browser's own restoration owns
 * the scroll: lastKey starts at the initial pathname + hash, so the mount run
 * is a no-op.
 */
const ScrollReset = () => {
    const location = useLocation()
    const lastKey = useRef(`${location.pathname}${location.hash}`)
    const lastPathname = useRef(location.pathname)

    useEffect(() => {
        const key = `${location.pathname}${location.hash}`
        if (key === lastKey.current) {
            return
        }
        const pathnameChanged = location.pathname !== lastPathname.current
        lastKey.current = key
        lastPathname.current = location.pathname
        if (location.hash) {
            const raw = location.hash.slice(1)
            let id = raw
            try {
                id = decodeURIComponent(raw)
            } catch {
                id = raw
            }
            const frame = window.requestAnimationFrame(() => {
                document.getElementById(id)?.scrollIntoView()
            })
            return () => window.cancelAnimationFrame(frame)
        }
        if (pathnameChanged) {
            window.scrollTo(0, 0)
        }
    }, [location.pathname, location.hash])

    return null
}

export default ScrollReset
