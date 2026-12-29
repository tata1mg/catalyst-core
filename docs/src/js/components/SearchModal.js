import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router'
import manifest from '../generated/docsManifest.json'
import versions from '../generated/versions.json'
import { loadSearchText } from '../search.js'

/**
 * In-browser docs search (same model as the docs site's local-search plugin):
 * the index is the build-time manifest; matching happens client-side. Older
 * versions stay out of the index so results never point at stale pages.
 */
const LATEST = versions.find((version) => version.latest)?.label
const index = manifest.filter((page) => page.version === LATEST)

const search = (query, texts) => {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
    if (!terms.length || !texts) return []

    return index
        .map((page) => {
            const title = page.title.toLowerCase()
            const body = (texts[page.url] || '').toLowerCase()
            let score = 0
            for (const term of terms) {
                if (title.includes(term)) score += 10
                else if (body.includes(term)) score += 1
                else return null
            }
            return { page, score }
        })
        .filter(Boolean)
        .sort((a, b) => b.score - a.score)
        .slice(0, 10)
        .map((entry) => entry.page)
}

const SearchModal = ({ open, onClose }) => {
    const [query, setQuery] = useState('')
    const [active, setActive] = useState(0)
    const inputRef = useRef(null)
    const [texts, setTexts] = useState(null)
    const [loadError, setLoadError] = useState(null)
    const [attempt, setAttempt] = useState(0)
    const results = useMemo(() => search(query, texts), [query, texts])

    // Search text is a separate chunk (#713): fetch it when the modal first
    // opens. A failed load is kept (not swallowed) so the modal can say so and
    // offer a retry; bumping `attempt` runs this effect again.
    useEffect(() => {
        if (!open || texts) return
        setLoadError(null)
        loadSearchText().then(setTexts, (error) => {
            console.error('Failed to load the docs search index', error)
            setLoadError(error)
        })
    }, [open, texts, attempt])

    useEffect(() => {
        if (open) {
            setQuery('')
            setActive(0)
            setTimeout(() => inputRef.current?.focus(), 0)
        }
    }, [open])

    useEffect(() => {
        if (!open) return undefined
        const onKey = (event) => {
            if (event.key === 'Escape') onClose()
            if (event.key === 'ArrowDown')
                setActive((current) =>
                    Math.max(0, Math.min(current + 1, results.length - 1))
                )
            if (event.key === 'ArrowUp')
                setActive((current) => Math.max(current - 1, 0))
            if (event.key === 'Enter' && results[active]) {
                onClose()
                window.location.assign(results[active].url)
            }
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [open, results, active, onClose])

    if (!open) return null

    // Portalled to <body> on purpose. The navbar that renders this sets
    // backdrop-filter, which makes it a containing block for fixed-position
    // descendants — inside it, `position: fixed; inset: 0` resolves against the
    // 60px navbar instead of the viewport, and no z-index escapes it.
    // Rendering nowhere during SSR is fine: the modal only ever opens from a
    // client-side click or ⌘K.
    if (typeof document === 'undefined') return null

    return createPortal(
        <div className="search-overlay" onClick={onClose} role="presentation">
            <div
                className="search-modal"
                onClick={(event) => event.stopPropagation()}
                role="dialog"
                aria-label="Search documentation"
            >
                <input
                    ref={inputRef}
                    className="search-input"
                    placeholder="Search documentation…"
                    value={query}
                    onChange={(event) => {
                        setQuery(event.target.value)
                        setActive(0)
                    }}
                />
                <ul className="search-results">
                    {results.map((page, index) => (
                        <li key={page.url}>
                            <Link
                                to={page.url}
                                className={`search-result ${index === active ? 'active' : ''}`}
                                onClick={onClose}
                            >
                                <span className="search-result-title">
                                    {page.title}
                                </span>
                                <span className="search-result-path">
                                    {[...page.categories, ''].join(' › ')}
                                </span>
                            </Link>
                        </li>
                    ))}
                    {query.trim() && loadError && (
                        <li className="search-empty" role="alert">
                            Search is unavailable right now.{' '}
                            <button
                                type="button"
                                className="search-retry"
                                onClick={() => setAttempt((n) => n + 1)}
                            >
                                Retry
                            </button>
                        </li>
                    )}
                    {query.trim() && !texts && !loadError && (
                        <li className="search-empty" role="status">
                            Searching {index.length} pages…
                        </li>
                    )}
                    {query && texts && !results.length && (
                        <li className="search-empty">
                            No results for “{query}”
                        </li>
                    )}
                </ul>
            </div>
        </div>,
        document.body
    )
}

export default SearchModal
