import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate } from 'react-router'
import manifest from '../generated/docsManifest.json'
import versions from '../generated/versions.json'
import { loadSearchText } from '../search.js'
import { loadErrorsCatalog } from '../data/errorsCatalog'

/**
 * In-browser docs search: loads the bounded excerpt index (docsSearch.json)
 * lazily on first open, pre-normalizes searchable strings once, and also
 * searches the built-in error catalog. The full-text corpus stays
 * exclusively behind the WebMCP search_docs / get_doc_content tools.
 */
const LATEST = versions.find((version) => version.latest)?.label
const index = manifest.filter((page) => page.version === LATEST)
const errorEntries = Object.entries(loadErrorsCatalog().data || {}).map(
    ([code, entry]) => ({
        code,
        codeLower: code.toLowerCase(),
        category: entry.category,
        message: entry.message,
        messageLower: (entry.message || '').toLowerCase(),
        details: entry.details || '',
        url: `/errors/${entry.category}/${code}`,
    })
)

const makeSnippet = (text, lowerText, term) => {
    if (!text || !term) return ''
    const pos = lowerText.indexOf(term)
    if (pos === -1) return ''
    const start = Math.max(0, pos - 40)
    const end = Math.min(text.length, pos + 90)
    const raw = text.slice(start, end).replace(/\s+/g, ' ').trim()
    return `${start > 0 ? '…' : ''}${raw}${end < text.length ? '…' : ''}`
}

const searchNormalized = (query, normalizedPages) => {
    const normalizedQuery = query
        .toLowerCase()
        .replace(/[#>*`~_|-]/g, ' ')
        .trim()
    const terms = normalizedQuery.split(/\s+/).filter(Boolean)
    if (!terms.length || !normalizedPages) return []

    const firstTerm = terms[0]
    const docMatches = normalizedPages
        .map((entry) => {
            let score = 0
            if (terms.length > 1) {
                if (entry.titleLower.includes(normalizedQuery)) score += 25
                else if (entry.descLower.includes(normalizedQuery)) score += 10
                else if (entry.bodyLower.includes(normalizedQuery)) score += 5
            }
            for (const term of terms) {
                if (entry.titleLower.includes(term)) score += 10
                else if (entry.urlLower.includes(term)) score += 6
                else if (entry.descLower.includes(term)) score += 4
                else if (entry.bodyLower.includes(term)) score += 1
                else return null
            }
            return { entry, score }
        })
        .filter(Boolean)
        .sort((a, b) => b.score - a.score)
        .slice(0, 8)
        .map(({ entry }) => ({
            key: entry.page.url,
            url: entry.page.url,
            title: entry.page.title,
            path: entry.path,
            snippet:
                makeSnippet(entry.body, entry.bodyLower, firstTerm) ||
                entry.page.description,
        }))

    const needle = query.trim().toLowerCase()
    const errMatches = errorEntries
        .filter(
            (entry) =>
                entry.codeLower.includes(needle) ||
                entry.messageLower.includes(needle)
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
    const [loadError, setLoadError] = useState(null)
    const [attempt, setAttempt] = useState(0)

    const normalizedPages = useMemo(() => {
        if (!texts) return null
        return index.map((page) => {
            const body = texts[page.url] || ''
            return {
                page,
                path: page.categories.join(' › ') || 'Docs',
                body,
                titleLower: page.title.toLowerCase(),
                urlLower: (page.url || '').toLowerCase(),
                descLower: (page.description || '').toLowerCase(),
                bodyLower: body.toLowerCase(),
            }
        })
    }, [texts])

    const results = useMemo(
        () => searchNormalized(query, normalizedPages),
        [query, normalizedPages]
    )

    // Load the bounded excerpt chunk lazily when the modal opens.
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

    const ready = Boolean(texts)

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
