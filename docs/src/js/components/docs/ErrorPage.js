import React, { useState } from 'react'
import { useParams, Link } from 'react-router'
import DocsSidebar from './DocsSidebar'
import { loadErrorsCatalog, githubBlobUrlFor } from '../../data/errorsCatalog'
import {
    resolveErrorRequest,
    errorPageMeta,
    lookupEntry,
    categoryContext,
    relatedCodes,
    errorStructuredData,
} from '../../data/errorsRoute'

const { data: catalog } = loadErrorsCatalog()
const SITE_URL = (
    (typeof process !== 'undefined' && process.env?.SITE_URL) ||
    'https://catalyst.1mg.com'
)
    .split('/')
    .slice(0, 3)
    .join('/')

const Field = ({ label, children }) =>
    children ? (
        <section className="error-field">
            <h2>{label}</h2>
            <p>{children}</p>
        </section>
    ) : null

const ErrorPage = () => {
    const { category, code } = useParams()
    const [sidebarOpen, setSidebarOpen] = useState(false)

    const entry = lookupEntry(catalog, code)
    const context = entry ? categoryContext(entry.category) : null
    const siblings = entry ? relatedCodes(catalog, entry.category, code) : []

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
                currentUrl={`/errors/${category}/${code}`}
                mobileOpen={sidebarOpen}
                onClose={() => setSidebarOpen(false)}
            />

            <main className="doc-main">
                <nav className="doc-breadcrumbs" aria-label="Breadcrumbs">
                    <Link to="/">Home</Link>
                    <span> › </span>
                    <Link to="/errors">Errors</Link>
                    <span> › {category}</span>
                    <span> › {code}</span>
                </nav>

                <article className="doc-article markdown-body">
                    {!entry ? (
                        <div className="error-unknown-code" role="alert">
                            <h1>{code}</h1>
                            <p>
                                No error with this code is in the catalog. It may
                                be from a newer or older version of Catalyst, or
                                the code in the link is wrong.
                            </p>
                            <p>
                                <Link to="/errors">Browse all error codes</Link>
                            </p>
                        </div>
                    ) : (
                        <>
                            <p className="error-ref-eyebrow">
                                Catalyst error reference · {entry.category}
                            </p>
                            <div className="error-page-header">
                                <h1>{code}</h1>
                                <span className="error-category-badge">
                                    {entry.category}
                                </span>
                            </div>
                            <p className="error-headline">{entry.message}</p>
                            <Field label="Details">{entry.details}</Field>
                            <Field label="Suggested action">
                                {entry.suggestedAction}
                            </Field>
                            <section className="error-field">
                                <h2>About {entry.category} errors</h2>
                                <p>{context.summary}</p>
                                <p className="error-context-links">
                                    <Link to={context.guideUrl}>
                                        {context.guideLabel}
                                    </Link>
                                    {' · '}
                                    <Link to="/content/API Reference/error-api">
                                        Error API reference
                                    </Link>
                                    {' · '}
                                    <Link to="/errors">All error codes</Link>
                                </p>
                            </section>
                            {siblings.length > 0 && (
                                <section className="error-field">
                                    <h2>Related {entry.category} errors</h2>
                                    <ul className="error-related-list">
                                        {siblings.map(
                                            ({ code: siblingCode, message }) => (
                                                <li key={siblingCode}>
                                                    <Link
                                                        to={`/errors/${entry.category}/${siblingCode}`}
                                                    >
                                                        <code>{siblingCode}</code>
                                                        {' — '}
                                                        {message}
                                                    </Link>
                                                </li>
                                            )
                                        )}
                                    </ul>
                                </section>
                            )}
                            <p className="error-source-link">
                                <a
                                    href={githubBlobUrlFor(entry.category, code)}
                                    target="_blank"
                                    rel="noreferrer"
                                >
                                    View this doc on GitHub
                                </a>
                            </p>
                        </>
                    )}
                </article>
            </main>
        </div>
    )
}

// RouterDataProvider.fetchRouteData only picks up a route's fetcher when the
// route component is a loadable (has a `.load()` that resolves a module). A
// plain `component:` reference is skipped. We use synchronous imports for
// these pages (matching the docs app's deliberate no-split posture — see
// generate-docs-manifest.mjs), so shim `.load()` to hand back this module.
ErrorPage.load = () => Promise.resolve({ default: ErrorPage })

// Fetchers carry only the code into route metadata. The article and sidebar
// already have the build's catalog and do not need it in the SSR state.
ErrorPage.clientFetcher = ({ params, navigate } = {}) => {
    const resolved = resolveErrorRequest(catalog, params)
    if (resolved.kind === 'redirect') navigate?.(resolved.to, { replace: true })
    return { code: params?.code }
}

ErrorPage.serverFetcher = ({ params, res } = {}) => {
    const code = params?.code
    const resolved = resolveErrorRequest(catalog, params)
    if (resolved.kind === 'redirect') {
        res.redirect(301, resolved.to)
        return null
    }
    if (resolved.kind === 'notFound') {
        throw Object.assign(new Error('No error with this code is in the catalog.'), {
            status_code: 404,
            code,
        })
    }
    return { code }
}

// getMetaData passes the whole route-keyed fetcher-data map. Find our entry by
// the `code` the fetcher stamped on it.
ErrorPage.setMetaData = (routeData) => {
    const found = Object.values(routeData || {}).find(
        (d) => d?.data?.code || d?.error?.code
    )
    const code = found?.data?.code || found?.error?.code || 'Error'
    // Own keys only, like the article: an unknown code such as "constructor" must get noindex.
    const entry = lookupEntry(catalog, code)
    const { title, description } = errorPageMeta(code, entry)
    return [
        <title key="title">{title}</title>,
        <meta key="description" name="description" content={description} />,
        <meta key="og:title" property="og:title" content={title} />,
        <meta key="og:description" property="og:description" content={description} />,
        <meta key="twitter:title" name="twitter:title" content={title} />,
        <meta key="twitter:description" name="twitter:description" content={description} />,
        // An unknown error code must stay out of the index.
        ...(entry
            ? [
                  <script key="ld-json" type="application/ld+json">
                      {JSON.stringify(errorStructuredData(code, entry, SITE_URL))}
                  </script>,
              ]
            : [<meta key="robots" name="robots" content="noindex" />]),
    ]
}

export default ErrorPage
