import React from 'react'
import { Link } from 'react-router'
import ReleaseVideo from './ReleaseVideo'
import ReleaseTitleCard from './ReleaseTitleCard'
import { RELEASES, LATEST_RELEASE, formatDate } from './releaseData'
import styles from './Releases.scss'

const SITE_URL = (
    (typeof process !== 'undefined' && process.env?.SITE_URL) ||
    'https://catalyst.1mg.com'
)
    .split('/')
    .slice(0, 3)
    .join('/')

/** /releases: the latest release with its film up front, then the rest. */
const ReleasesIndex = () => {
    const latest = LATEST_RELEASE
    const earlier = RELEASES.slice(1)
    const films = RELEASES.filter((page) => page.release.video)

    return (
        <div className={styles.page}>
            <div className={styles.indexColumn}>
                <header className={styles.indexHeader}>
                    <h1>Releases</h1>
                    <p>
                        What each version of Catalyst ships, with the film we
                        made for it. Every change is also listed in the{' '}
                        <Link to="/content/changelog">changelog</Link>.
                    </p>
                </header>

                <section className={styles.featured}>
                    <ReleaseVideo
                        release={latest.release}
                        title={latest.title}
                    />
                    <div className={styles.featuredText}>
                        <p className={styles.meta}>
                            <time dateTime={latest.release.date}>
                                {formatDate(latest.release.date)}
                            </time>
                            <span className={styles.badge}>Latest</span>
                        </p>
                        <h2 className={styles.featuredTitle}>
                            <Link to={latest.url}>
                                Catalyst <span>{latest.release.version}</span>
                            </Link>
                        </h2>
                        <p className={styles.headline}>
                            {latest.release.headline}
                        </p>
                        <p className={styles.summary}>
                            {latest.release.summary}
                        </p>
                        <div className={styles.featuredActions}>
                            <Link to={latest.url} className={styles.more}>
                                {"Read what's new"}
                            </Link>
                            {latest.release.video && (
                                <Link
                                    to={`${latest.url}/watch`}
                                    className={styles.watchPill}
                                >
                                    Watch film
                                </Link>
                            )}
                        </div>
                    </div>
                </section>

                {earlier.length > 0 && (
                    <>
                        <h2 className={styles.sectionLabel}>
                            Earlier releases
                        </h2>
                        <ul className={styles.grid}>
                            {earlier.map((page) => (
                                <li key={page.url}>
                                    <Link to={page.url} className={styles.card}>
                                        <ReleaseTitleCard
                                            version={page.release.version}
                                            tone={page.release.card?.tone}
                                        />
                                        <span className={styles.cardBody}>
                                            <span className={styles.cardTitle}>
                                                Catalyst {page.release.version}
                                            </span>
                                            <time
                                                className={styles.cardDate}
                                                dateTime={page.release.date}
                                            >
                                                {formatDate(page.release.date)}
                                            </time>
                                            <span
                                                className={styles.cardHeadline}
                                            >
                                                {page.release.headline}
                                            </span>
                                        </span>
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    </>
                )}

                {films.length > 0 && (
                    <section aria-label="Watch release films">
                        <h2 className={styles.sectionLabel}>
                            Watch release films
                        </h2>
                        <nav
                            className={styles.watchPills}
                            aria-label="Release films"
                        >
                            {films.map((page) => (
                                <Link
                                    key={`${page.url}/watch`}
                                    to={`${page.url}/watch`}
                                    className={styles.watchPill}
                                >
                                    v{page.release.version} film
                                    {page.release.videoSeconds
                                        ? ` · ${page.release.videoSeconds}s`
                                        : ''}
                                </Link>
                            ))}
                        </nav>
                    </section>
                )}

                <p className={styles.footnote}>
                    Pre-1.0 betas are listed in the{' '}
                    <Link to="/content/changelog">changelog</Link>.
                </p>
            </div>
        </div>
    )
}

ReleasesIndex.setMetaData = () => {
    const title = 'Releases | Catalyst'
    const description =
        'What each version of Catalyst ships, with the release film for each one.'
    const siteUrl = SITE_URL
    const schema = [
        {
            '@context': 'https://schema.org',
            '@type': 'CollectionPage',
            name: title,
            description,
            url: `${siteUrl}/releases`,
            inLanguage: 'en',
            isPartOf: { '@type': 'WebSite', name: 'Catalyst', url: siteUrl },
        },
        {
            '@context': 'https://schema.org',
            '@type': 'BreadcrumbList',
            itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'Catalyst', item: siteUrl },
                { '@type': 'ListItem', position: 2, name: 'Releases', item: `${siteUrl}/releases` },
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

export default ReleasesIndex
