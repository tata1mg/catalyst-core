import React, { useCallback, useState } from 'react'
import { useCurrentRouteData } from 'catalyst-core'
import { useParams, Link } from 'react-router'
import DocsSidebar from './DocsSidebar'
import ErrorsUnavailable from './ErrorsUnavailable'
import { loadErrorsCatalog, githubBlobUrlFor } from '../../data/errorsCatalog'
import { resolveErrorRequest, errorPageMeta, lookupEntry, isCrawler, looksLikeErrorCode } from '../../data/errorsRoute'

/**
 * One error code's page — `/errors/:category/:code`.
 *
 * `serverFetcher` runs on a direct hit (the shape a developer reaches by
 * following a `Docs:` link printed in their terminal); `clientFetcher` runs on
 * in-app navigation. Both return the same `{ catalog }` / `{ unavailable }`
 * sentinel from loadErrorsCatalog, so the render states below are identical
 * across SSR and CSR. The docs sidebar stays put — the Error reference group
 * inside it is handed the same catalog so it needs no fetch of its own.
 */

const Field = ({ label, children }) =>
    children ? (
        <section className="error-field">
            <h2>{label}</h2>
            <p>{children}</p>
        </section>
    ) : null

const Skeleton = () => (
    <div className="error-article-skeleton" aria-hidden="true">
        <div className="errors-skeleton-row w-40" />
        <div className="errors-skeleton-row w-70" />
        <div className="errors-skeleton-row w-90" />
        <div className="errors-skeleton-row w-60" />
    </div>
)

const ErrorPage = () => {
    const { category, code } = useParams()
    const { data, error, isFetching, refetch } = useCurrentRouteData()
    const [sidebarOpen, setSidebarOpen] = useState(false)

    const retry = useCallback(() => refetch && refetch(), [refetch])

    const catalog = data && data.ok ? data.catalog : null
    // On a direct hit the server answers 404 (unknown code) or 503 (catalog
    // unreachable) by throwing from serverFetcher, so those arrive as `error`.
    const notFound = error?.status_code === 404
    const unavailable = (data && data.ok === false) || error?.status_code === 503
    const entry = lookupEntry(catalog, code)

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
                errorsCatalog={catalog}
                mobileOpen={sidebarOpen}
                onClose={() => setSidebarOpen(false)}
            />

            <div className="doc-main">
                <nav className="doc-breadcrumbs" aria-label="Breadcrumbs">
                    <Link to="/">Home</Link>
                    <span> › </span>
                    <Link to="/errors">Errors</Link>
                    <span> › {category}</span>
                    <span> › {code}</span>
                </nav>

                <article className="doc-article markdown-body">
                    {data?.botFallback ? (
                        <>
                            <div className="error-page-header">
                                <h1>{code}</h1>
                                <span className="error-category-badge">{category}</span>
                            </div>
                            <p className="error-headline">
                                Catalyst error code {code} in the {category} category.
                            </p>
                            <p>
                                The description, details and suggested action for
                                this code are maintained in the Catalyst repository
                                on GitHub and are shown here once they load.
                            </p>
                            <p className="error-source-link">
                                <a
                                    href={githubBlobUrlFor(category, code)}
                                    target="_blank"
                                    rel="noreferrer"
                                >
                                    Read {code} on GitHub
                                </a>
                            </p>
                        </>
                    ) : unavailable ? (
                        <ErrorsUnavailable
                            code={code}
                            category={category}
                            reason={data?.reason || error?.reason}
                            onRetry={retry}
                        />
                    ) : isFetching || (!data && !notFound) ? (
                        <Skeleton />
                    ) : notFound || !entry ? (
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
            </div>
        </div>
    )
}

// RouterDataProvider.fetchRouteData only picks up a route's fetcher when the
// route component is a loadable (has a `.load()` that resolves a module). A
// plain `component:` reference is skipped. We use synchronous imports for
// these pages (matching the docs app's deliberate no-split posture — see
// generate-docs-manifest.mjs), so shim `.load()` to hand back this module.
ErrorPage.load = () => Promise.resolve({ default: ErrorPage })

// Client navigation keeps the sentinel shape so the page can render every state
// itself; the server answers with a real HTTP status (below). It applies the
// same routing decisions as the server, so a URL behaves alike either way: a
// wrong-case or wrong-category URL is replaced with the canonical one.
const fetchData = async ({ params, navigate } = {}) => {
    const res = await loadErrorsCatalog()
    // Echo the requested code back so setMetaData (which is handed the fetcher
    // data map, not the route match) can title the page.
    const code = params?.code
    if (!res.ok) {
        return { ok: false, reason: res.reason, status: res.status, code }
    }
    const resolved = resolveErrorRequest(res.data, params)
    if (resolved.kind === 'redirect' && navigate) {
        navigate(resolved.to, { replace: true })
    }
    return { ok: true, catalog: res.data, code }
}

// An error the SSR handler renders with `status_code` as the HTTP status. The
// fields are plain own properties so they survive serialization to the client.
const httpError = (status_code, reason, code) =>
    Object.assign(new Error(reason), { status_code, reason, code })

// Direct hits (search engines, links printed in a terminal): unknown codes are
// a real 404, the catalog being unreachable is a 503, and a wrong-case URL is a
// permanent redirect, so none of them is an indexable 200 duplicate.
const serverFetchData = async ({ params, req, res } = {}) => {
    const code = params?.code
    const loaded = await loadErrorsCatalog()
    if (!loaded.ok) {
        // A crawler that lands during a GitHub outage gets a small page that
        // points at the source on GitHub, not the "unavailable" 503 shell that
        // Search Console reports as a soft 404. People still get the 503.
        if (
            isCrawler(req?.headers?.['user-agent']) &&
            looksLikeErrorCode(params?.category, code)
        ) {
            // Never let a shared cache hand the crawler page to people.
            res?.set?.({ 'Cache-Control': 'no-store', Vary: 'User-Agent' })
            return { ok: false, botFallback: true, category: params?.category, code }
        }
        throw httpError(503, loaded.reason, code)
    }
    const resolved = resolveErrorRequest(loaded.data, params)
    if (resolved.kind === 'redirect') {
        res.redirect(301, resolved.to)
        return null
    }
    if (resolved.kind === 'notFound') {
        throw httpError(404, 'No error with this code is in the catalog.', code)
    }
    return { ok: true, catalog: loaded.data, code }
}

ErrorPage.serverFetcher = serverFetchData
ErrorPage.clientFetcher = fetchData

// getMetaData passes the whole route-keyed fetcher-data map. Find our entry by
// the `code` the fetcher stamped on it.
ErrorPage.setMetaData = (routeData) => {
    const found = Object.values(routeData || {}).find(
        (d) => d?.data?.code || d?.error?.code
    )
    const code = found?.data?.code || found?.error?.code || 'Error'
    // Own keys only, like the article: an unknown code such as "constructor" must get noindex.
    const entry = lookupEntry(found?.data?.catalog, code)
    const { title, description } = errorPageMeta(code, entry)
    return [
        <title key="title">{title}</title>,
        <meta key="description" name="description" content={description} />,
        // A page that is not a real, loaded error code must stay out of the index.
        ...(entry
            ? []
            : [<meta key="robots" name="robots" content="noindex" />]),
    ]
}

export default ErrorPage
