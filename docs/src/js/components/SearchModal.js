import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate } from 'react-router'
import manifest from '../generated/docsManifest.json'
import versions from '../generated/versions.json'
import { loadSearchText } from '../search.js'
import { loadDocsFullText, searchPages } from '../docsFullText.js'
import { loadErrorsCatalog } from '../data/errorsCatalog'

/**
 * In-browser docs search: loads the full-text index lazily (falling back to
 * excerpt text if unavailable) and also searches the built-in error catalog.
 * Older versions stay out of the index so results never point at stale pages.
 */
const LATEST = versions.find((version) => version.latest)?.label
const index = manifest.filter((page) => page.version === LATEST)
const errorEntries = Object.entries(loadErrorsCatalog().data || {}).map(
    ([code, entry]) => ({
        code,
        category: entry.category,
        message: entry.message,
        details: entry.details || '',
        url: `/errors/${entry.category}/${code}`,
    })
)

const makeSnippet = (text, query) => {
    if (!text || !query.trim()) return ''
    const term = query.trim().toLowerCase().split(/\s+/)[0]
    const lower = text.toLowerCase()
    const pos = lower.indexOf(term)
    if (pos === -1) return ''
    const start = Math.max(0, pos - 40)
    const end = Math.min(text.length, pos + 90)
    const raw = text.slice(start, end).replace(/\s+/g, ' ').trim()
    return `${start > 0 ? '…' : ''}${raw}${end < text.length ? '…' : ''}`
}

const searchAll = (query, texts, fullTextByUrl) => {
    if (!query.trim() || (!texts && !fullTextByUrl)) return []
    const pages = index.map((page) => ({
        ...page,
        searchText: texts?.[page.url] || '',
    }))
    const docMatches = searchPages(pages, query, {
        limit: 8,
        fullTextByUrl: fullTextByUrl || undefined,
    }).map((page) => ({
        key: page.url,
        url: page.url,
        title: page.title,
        path: page.categories.join(' › ') || 'Docs',
        snippet:
            makeSnippet(
                fullTextByUrl?.[page.url]?.text || texts?.[page.url] || '',
                query
            ) || page.description,
    }))

    const needle = query.trim().toLowerCase()
    const errMatches = errorEntries
        .filter(
            (entry) =>
                entry.code.toLowerCase().includes(needle) ||
                entry.message.toLowerCase().includes(needle)
        )
        .slice(0, 4)
        .map((entry) => ({
            key: entry.url,
            url: entry.url,
            title: `${entry.code} — ${entry.message}`,
            path: `Error Reference › ${entry.category}`,
            snippet: entry.details.slice(0, 120),
        }))

    return [...docMatches, ...errMatches].slice(0, 10)
}

const SearchModal = ({ open, onClose }) => {
    const navigate = useNavigate()
    const [query, setQuery] = useState('')
    const [active, setActive] = useState(0)
    const inputRef = useRef(null)
    const activeItemRef = useRef(null)
    const [texts, setTexts] = useState(null)
    const [fullText, setFullText] = useState(null)
    const [loadError, setLoadError] = useState(null)
    const [attempt, setAttempt] = useState(0)
    const results = useMemo(
        () => searchAll(query, texts, fullText),
        [query, texts, fullText]
    )

    // Load full-text lazily when the modal opens, falling back to the smaller
    // excerpt chunk so search stays resilient even if full-text fetch fails.
    useEffect(() => {
        if (!open || fullText || texts) return
        setLoadError(null)
        loadDocsFullText()
            .then(setFullText)
            .catch(() =>
                loadSearchText().then(setTexts, (error) => {
                    console.error('Failed to load the docs search index', error)
                    setLoadError(error)
                })
            )
    }, [open, fullText, texts, attempt])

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
                setActive((current) => Math.max(0, current - 1))
            if (event.key === 'Enter' && results[active]) {
                event.preventDefault()
                const targetUrl = results[active].url
                onClose()
                navigate(targetUrl)
            }
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [open, results, active, onClose, navigate])

    useEffect(() => {
        if (open) {
            activeItemRef.current?.scrollIntoView({ block: 'nearest' })
        }
    }, [open, active, results])

    if (!open) return null

    if (typeof document === 'undefined') return null

    const ready = Boolean(fullText || texts)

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
                    placeholder="Search documentation or error codes…"
                    value={query}
                    onChange={(event) => {
                        setQuery(event.target.value)
                        setActive(0)
                    }}
                />
                <ul className="search-results">
                    {results.map((item, idx) => (
                        <li
                            key={item.key}
                            ref={idx === active ? activeItemRef : null}
                        >
                            <Link
                                to={item.url}
                                className={`search-result ${idx === active ? 'active' : ''}`}
                                onClick={onClose}
                            >
                                <span className="search-result-title">
                                    {item.title}
                                </span>
                                <span className="search-result-path">
                                    {item.path}
                                </span>
                                {item.snippet && (
                                    <span className="search-result-snippet">
                                        {item.snippet}
                                    </span>
                                )}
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
                    {query.trim() && !ready && !loadError && (
                        <li className="search-empty" role="status">
                            Searching {index.length} pages…
                        </li>
                    )}
                    {query && ready && !results.length && (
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
