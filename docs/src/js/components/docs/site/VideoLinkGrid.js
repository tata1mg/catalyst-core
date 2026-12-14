import React from 'react'

/**
 * Port of the docs site's VideoLinkGrid: embedded YouTube players with a link.
 * Same props contract: `items` = [{ title, url }], `featured` boolean.
 */
const getYouTubeId = (url) => {
    try {
        const parsed = new URL(url)
        if (parsed.hostname === 'youtu.be') {
            return parsed.pathname.slice(1) || null
        }
        return parsed.searchParams.get('v')
    } catch {
        return null
    }
}

const VideoCard = ({ title, speaker, description, url, featured }) => {
    const videoId = getYouTubeId(url)
    if (!videoId) {
        return (
            <a href={url} target="_blank" rel="noreferrer" className="video-card">
                <span className="video-card-body">
                    <h3 className="video-card-title">{title}</h3>
                    <p className="video-card-meta">Watch the full talk on YouTube</p>
                </span>
            </a>
        )
    }

    // A real player on the page, so search engines find the video here. The
    // iframe loads lazily (nothing is fetched until it nears the viewport) and
    // uses the no-cookie domain; server.js allows it in frame-src.
    return (
        <div className={`video-card ${featured ? 'video-card-featured' : ''}`}>
            <div className="video-frame-wrap">
                <iframe
                    className="video-frame"
                    src={`https://www.youtube-nocookie.com/embed/${videoId}`}
                    title={title}
                    loading="lazy"
                    allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                    referrerPolicy="strict-origin-when-cross-origin"
                    allowFullScreen
                />
            </div>
            <div className="video-card-body">
                <h3 className="video-card-title">{title}</h3>
                {speaker ? <p className="video-card-speaker">{speaker}</p> : null}
                {description ? <p className="video-card-description">{description}</p> : null}
                <p className="video-card-meta">
                    <a href={url} target="_blank" rel="noreferrer">
                        Watch on YouTube
                    </a>
                </p>
            </div>
        </div>
    )
}

const VideoLinkGrid = ({ items = [], featured = false }) => (
    <div className={featured ? 'video-grid-featured' : 'video-grid'}>
        {items.map((item) => (
            <VideoCard
                key={item.url}
                title={item.title}
                speaker={item.speaker}
                description={item.description}
                url={item.url}
                featured={featured}
            />
        ))}
    </div>
)

export default VideoLinkGrid
