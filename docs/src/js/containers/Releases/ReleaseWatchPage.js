import React from 'react'
import { Link } from 'react-router'
import ReleaseVideo from './ReleaseVideo'
import { RELEASES, formatDate, githubReleaseUrl } from './releaseData'
import styles from './Releases.scss'

const formatDuration = (seconds) => {
    if (!Number.isInteger(seconds) || seconds <= 0) return null
    const mins = Math.floor(seconds / 60)
    const secs = seconds % 60
    return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`
}

/**
 * Dedicated watch page for a release film (/releases/<version>/watch).
 * Keeps the video as the primary above-the-fold content for search engines
 * and Google Video indexing ("video is on a watch page").
 */
const ReleaseWatchPage = ({ meta }) => {
    const { release } = meta
    const duration = formatDuration(release.videoSeconds)
    const otherFilms = RELEASES.filter(
        (page) => page.release.video && page.url !== meta.url
    )

    return (
        <div className={styles.page}>
            <main className={styles.watchColumn}>
                <nav className="doc-breadcrumbs" aria-label="Breadcrumbs">
                    <Link to="/releases">Releases</Link>
                    <span aria-hidden="true"> › </span>
                    <Link to={meta.url}>v{release.version}</Link>
                    <span aria-hidden="true"> › Watch</span>
                </nav>

                <header className={styles.watchHeader}>
                    <p className={styles.meta}>
                        <time dateTime={release.date}>
                            {formatDate(release.date)}
                        </time>
                        {duration && <span>· {duration}</span>}
                    </p>
                    <h1 className={styles.watchTitle}>
                        {meta.title} Release Film
                    </h1>
                    <p className={styles.headline}>{release.headline}</p>
                </header>

                <ReleaseVideo
                    release={release}
                    title={meta.title}
                    preload="metadata"
                    width={1280}
                    height={720}
                />

                <p className={styles.watchSummary}>{release.summary}</p>

                <div className={styles.links}>
                    <Link to={meta.url}>Read {meta.title} release notes →</Link>
                    <a
                        href={githubReleaseUrl(release.tag)}
                        target="_blank"
                        rel="noreferrer"
                    >
                        GitHub release
                    </a>
                    <a href={release.video} target="_blank" rel="noreferrer">
                        Direct MP4
                    </a>
                </div>

                {otherFilms.length > 0 && (
                    <section className={styles.watchMore}>
                        <h2 className={styles.sectionLabel}>
                            More Catalyst release films
                        </h2>
                        <ul className={styles.watchList}>
                            {otherFilms.map((page) => (
                                <li key={page.url}>
                                    <Link
                                        to={`${page.url}/watch`}
                                        className={styles.watchItem}
                                    >
                                        <span className={styles.watchItemTitle}>
                                            {page.title}
                                        </span>
                                        <span className={styles.watchItemMeta}>
                                            {formatDate(page.release.date)}
                                            {page.release.videoSeconds
                                                ? ` · ${page.release.videoSeconds}s`
                                                : ''}
                                        </span>
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}
            </main>
        </div>
    )
}

export default ReleaseWatchPage
