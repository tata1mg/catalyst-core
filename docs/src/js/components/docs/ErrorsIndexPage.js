import React, { useMemo, useState } from 'react'
import { Link } from 'react-router'
import DocsSidebar from './DocsSidebar'
import { loadErrorsCatalog, groupByCategory } from '../../data/errorsCatalog'

const { data: catalog } = loadErrorsCatalog()
const allGroups = groupByCategory(catalog)
const SITE_URL = (
    (typeof process !== 'undefined' && process.env?.SITE_URL) ||
    'https://catalyst.1mg.com'
)
    .split('/')
    .slice(0, 3)
    .join('/')

const textMatches = (code, entry, q) => {
    if (!q) return true
    const needle = q.toLowerCase()
    return (
        code.toLowerCase().includes(needle) ||
        entry.message.toLowerCase().includes(needle) ||
        (entry.details || '').toLowerCase().includes(needle)
    )
}

const FilterIcon = () => (
    <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
    >
        <path d="M3 5h18M6 12h12M10 19h4" />
    </svg>
)

const ErrorsIndexPage = () => {
    const [sidebarOpen, setSidebarOpen] = useState(false)
    const [query, setQuery] = useState('')
    const [activeCategories, setActiveCategories] = useState([])
    const [filterOpen, setFilterOpen] = useState(false)

    const toggleCategory = (category) =>
        setActiveCategories((prev) =>
            prev.includes(category)
                ? prev.filter((c) => c !== category)
                : [...prev, category]
        )

    const filteredGroups = useMemo(() => {
        return allGroups
            .filter(
                (g) =>
                    activeCategories.length === 0 ||
                    activeCategories.includes(g.category)
            )
            .map(({ category, codes }) => ({
                category,
                codes: codes.filter((code) =>
                    textMatches(code, catalog[code], query)
                ),
            }))
            .filter((g) => g.codes.length > 0)
    }, [query, activeCategories])

    const hasFilters = query !== '' || activeCategories.length > 0

    return (
        <div className="docs-shell">
            <button
                className="docs-mobile-sidebar-toggle"
                onClick={() => setSidebarOpen(true)}
            >
                <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    aria-hidden="true"
                >
                    <path d="M4 7h16M4 12h16M4 17h16" />
                </svg>
                Menu
            </button>

            <DocsSidebar
                currentUrl="/errors"
                mobileOpen={sidebarOpen}
                onClose={() => setSidebarOpen(false)}
            />

            <main className="doc-main">
                <nav className="doc-breadcrumbs" aria-label="Breadcrumbs">
                    <Link to="/">Home</Link>
                    <span> › Errors</span>
                </nav>

                <article className="doc-article markdown-body">
                    <h1>Error reference</h1>
                    <p>
                        Every coded error the Catalyst framework can emit. Each
                        entry is the same content shown by the <code>Docs:</code>{' '}
                        link printed alongside the error in your terminal.
                    </p>

                    <div className="errors-toolbar">
                        <input
                            type="search"
                            className="errors-search"
                            placeholder="Search errors by code or message…"
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            aria-label="Search errors"
                        />
                        <button
                            type="button"
                            className={`errors-filter-btn ${activeCategories.length ? 'has-active' : ''} ${filterOpen ? 'open' : ''}`}
                            onClick={() => setFilterOpen((v) => !v)}
                            aria-expanded={filterOpen}
                            aria-label="Filter by category"
                        >
                            <FilterIcon />
                            Category
                            {activeCategories.length > 0 && (
                                <span className="errors-filter-dot" />
                            )}
                        </button>
                    </div>

                    {filterOpen && (
                        <div
                            className="errors-filter-panel"
                            role="group"
                            aria-label="Categories"
                        >
                            {allGroups.map(({ category }) => (
                                <label
                                    key={category}
                                    className="errors-filter-option"
                                >
                                    <input
                                        type="checkbox"
                                        checked={activeCategories.includes(
                                            category
                                        )}
                                        onChange={() =>
                                            toggleCategory(category)
                                        }
                                    />
                                    {category}
                                </label>
                            ))}
                            {activeCategories.length > 0 && (
                                <button
                                    type="button"
                                    className="errors-filter-clear"
                                    onClick={() =>
                                        setActiveCategories([])
                                    }
                                >
                                    Clear
                                </button>
                            )}
                        </div>
                    )}

                    {activeCategories.length > 0 && (
                        <div className="errors-active-filters">
                            {activeCategories.map((category) => (
                                <button
                                    key={category}
                                    type="button"
                                    className="errors-active-chip"
                                    onClick={() =>
                                        toggleCategory(category)
                                    }
                                    aria-label={`Remove ${category} filter`}
                                >
                                    {category} ×
                                </button>
                            ))}
                        </div>
                    )}

                    {filteredGroups.length === 0 ? (
                        <p className="errors-empty">
                            {hasFilters
                                ? 'No errors match your search.'
                                : 'No errors in the catalog.'}
                        </p>
                    ) : (
                        filteredGroups.map(({ category, codes }) => (
                            <section
                                key={category}
                                id={category}
                                className="errors-category-block"
                            >
                                <h2>{category}</h2>
                                <ul className="errors-code-list">
                                    {codes.map((code) => (
                                        <li key={code}>
                                            <Link
                                                to={`/errors/${category}/${code}`}
                                            >
                                                <span className="errors-code-msg">
                                                    {catalog[code].message}
                                                </span>
                                                <span className="errors-code">
                                                    {code}
                                                </span>
                                            </Link>
                                        </li>
                                    ))}
                                </ul>
                            </section>
                        ))
                    )}
                </article>
            </main>
        </div>
    )
}

ErrorsIndexPage.setMetaData = () => {
    const title = 'Error reference | Catalyst'
    const description =
        'Every coded error the Catalyst framework can emit, with the cause and suggested fix for each.'
    const siteUrl = SITE_URL
    const schema = [
        {
            '@context': 'https://schema.org',
            '@type': 'CollectionPage',
            name: title,
            description,
            url: `${siteUrl}/errors`,
            inLanguage: 'en',
            isPartOf: { '@type': 'WebSite', name: 'Catalyst', url: siteUrl },
        },
        {
            '@context': 'https://schema.org',
            '@type': 'BreadcrumbList',
            itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'Catalyst', item: siteUrl },
                { '@type': 'ListItem', position: 2, name: 'Errors', item: `${siteUrl}/errors` },
            ],
        },
    ]
    return [
        <title key="title">{title}</title>,
        <meta key="description" name="description" content={description} />,
        <meta key="og:title" property="og:title" content={title} />,
        <meta key="og:description" property="og:description" content={description} />,
        <meta key="twitter:title" name="twitter:title" content={title} />,
        <meta key="twitter:description" name="twitter:description" content={description} />,
        <script key="ld-json" type="application/ld+json">
            {JSON.stringify(schema)}
        </script>,
    ]
}

export default ErrorsIndexPage
