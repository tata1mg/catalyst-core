import React from 'react'
import styles from './Releases.scss'

/**
 * The release film. Hosted as a GitHub release asset, so nothing is bundled
 * and nothing loads until the reader presses play (preload="none"); the
 * poster is a frame from the film, served from /img/releases. A release
 * without a film renders nothing.
 */
const ReleaseVideo = ({
    release,
    title,
    preload = 'none',
    width = 1280,
    height = 720,
}) =>
    release.video ? (
        <div className={styles.video}>
            <video
                controls
                playsInline
                preload={preload}
                width={width}
                height={height}
                poster={release.poster}
                src={release.video}
                aria-label={`${title} release film`}
            >
                <a href={release.video}>Download the {title} release film</a>
            </video>
        </div>
    ) : null

export default ReleaseVideo
