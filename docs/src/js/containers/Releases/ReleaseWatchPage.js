import React from 'react'
import { Link } from 'react-router'
import ReleaseVideo from './ReleaseVideo'
import {
    LATEST_RELEASE,
    RELEASES,
    formatDate,
    githubReleaseUrl,
    npmUrl,
} from './releaseData'
import styles from './Releases.scss'

/** `code` spans in a plain string (film notes come from JSON, not MDX). */
const withCode = (text) =>
    text
        .split('`')
        .map((part, index) =>
            index % 2 ? <code key={index}>{part}</code> : part
        )

const formatDuration = (seconds) => {
    if (!Number.isInteger(seconds) || seconds <= 0) return null
    const mins = Math.floor(seconds / 60)
    const secs = seconds % 60
    return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`
}

/**
 * Dedicated watch page for a release film (/releases/<version>/watch).
 * Keeps the single video player as the primary above-the-fold content for
 * Google Video indexing ("video is on a watch page"), with concise release
 * context and a poster gallery linking to every other release film.
 */
const ReleaseWatchPage = ({ meta }) => {
    const { release } = meta
    const duration = formatDuration(release.videoSeconds)
    const isLatest = meta.url === LATEST_RELEASE.url
    const otherFilms = RELEASES.filter(
        (page) => page.release.video && page.url !== meta.url
    )

    return (
        <div className={styles.page}>
            <main className={styles.watchColumn}>
                <div className={styles.watchTopBar}>
                    <nav className="doc-breadcrumbs" aria-label="Breadcrumbs">
                        <Link to="/releases">Releases</Link>
                        <span aria-hidden="true"> › </span>
                        <Link to={meta.url}>v{release.version}</Link>
                        <span aria-hidden="true"> › Watch</span>
                    </nav>
                    <div className={styles.watchTopMeta}>
                        <span className={styles.watchVersionBadge}>
                            v{release.version}
                        </span>
                        {isLatest && (
                            <span className={styles.badge}>Latest</span>
                        )}
                        <time dateTime={release.date}>
                            {formatDate(release.date)}
                        </time>
                        {duration && (
                            <span className={styles.watchDurationChip}>
                                {duration}
                            </span>
                        )}
                    </div>
                </div>

                <div className={styles.watchStage}>
                    <ReleaseVideo
                        release={release}
                        title={meta.title}
                        preload="metadata"
                        width={1280}
                        height={720}
                    />
                </div>

                <header className={styles.watchHeaderRow}>
                    <div className={styles.watchTitleBlock}>
                        <h1 className={styles.watchTitle}>
                            {meta.title} Release Film
                        </h1>
                        <p className={styles.watchHeadline}>
                            {release.headline}
                        </p>
                    </div>
                    <div className={styles.watchActions}>
                        <Link to={meta.url} className={styles.watchPrimaryCta}>
                            Read release notes →
                        </Link>
                        <div className={styles.watchSecondaryLinks}>
                            <a
                                href={githubReleaseUrl(release.tag)}
                                target="_blank"
                                rel="noreferrer"
                                className={styles.watchSecondaryLink}
                            >
                                GitHub release
                            </a>
                            <a
                                href={npmUrl(release.version)}
                                target="_blank"
                                rel="noreferrer"
                                className={styles.watchSecondaryLink}
                            >
                                npm
                            </a>
                            <a
                                href={release.video}
                                target="_blank"
                                rel="noreferrer"
                                className={styles.watchSecondaryLink}
                            >
                                Download MP4
                            </a>
                        </div>
                    </div>
                </header>

                <section
                    className={styles.watchInfoCard}
                    aria-label="About this release film"
                >
                    <p className={styles.watchSummary}>{release.summary}</p>
                    {release.notes?.length > 0 && (
                        <ul className={styles.watchHighlights}>
                            {release.notes.map((note, index) => (
                                <li
                                    key={index}
                                    className={styles.watchHighlight}
                                >
                                    {withCode(note)}
                                </li>
                            ))}
                        </ul>
                    )}
                </section>

                {otherFilms.length > 0 && (
                    <section
                        className={styles.watchMore}
                        aria-label="More Catalyst release films"
                    >
                        <div className={styles.watchMoreHeader}>
                            <h2 className={styles.sectionLabel}>
                                More Catalyst release films ({otherFilms.length}
                                )
                            </h2>
                            <Link
                                to="/releases"
                                className={styles.watchAllLink}
                            >
                                All releases →
                            </Link>
                        </div>
                        <ul className={styles.watchGrid}>
                            {otherFilms.map((page) => {
                                const filmDuration = formatDuration(
                                    page.release.videoSeconds
                                )
                                return (
                                    <li key={page.url}>
                                        <Link
                                            to={`${page.url}/watch`}
                                            className={styles.watchCard}
                                        >
                                            <span className={styles.watchThumb}>
                                                <img
                                                    src={page.release.poster}
                                                    alt={`${page.title} release film`}
                                                    width={320}
                                                    height={180}
                                                    loading="lazy"
                                                />
                                                <span
                                                    className={
                                                        styles.watchVersionTag
                                                    }
                                                >
                                                    v{page.release.version}
                                                </span>
                                                {filmDuration && (
                                                    <span
                                                        className={
                                                            styles.watchDuration
                                                        }
                                                    >
                                                        {filmDuration}
                                                    </span>
                                                )}
                                                <span
                                                    className={
                                                        styles.watchPlayIcon
                                                    }
                                                    aria-hidden="true"
                                                >
                                                    <svg
                                                        viewBox="0 0 24 24"
                                                        fill="currentColor"
                                                    >
                                                        <path d="M8 5.5v13l11-6.5-11-6.5z" />
                                                    </svg>
                                                </span>
                                            </span>
                                            <span
                                                className={styles.watchCardBody}
                                            >
                                                <span
                                                    className={
                                                        styles.watchCardMeta
                                                    }
                                                >
                                                    <span
                                                        className={
                                                            styles.watchCardTitle
                                                        }
                                                    >
                                                        {page.title}
                                                    </span>
                                                    <time
                                                        dateTime={
                                                            page.release.date
                                                        }
                                                    >
                                                        {formatDate(
                                                            page.release.date
                                                        )}
                                                    </time>
                                                </span>
                                                <span
                                                    className={
                                                        styles.watchCardHeadline
                                                    }
                                                >
                                                    {page.release.headline}
                                                </span>
                                            </span>
                                        </Link>
                                    </li>
                                )
                            })}
                        </ul>
                    </section>
                )}
            </main>
        </div>
    )
}

export default ReleaseWatchPage
