import manifest from '../../generated/docsManifest.json'

/** Release pages from release-pages.json, newest first (generator order). */
export const RELEASES = manifest.filter((page) => page.kind === 'release')

export const LATEST_RELEASE = RELEASES[0]

const MONTHS = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
]

/**
 * "2026-10-22" -> "22 October 2026". Formatted by hand rather than with
 * toLocaleDateString so the server and the browser render the same text.
 */
export const formatDate = (isoDate) => {
    const [year, month, day] = isoDate.split('-').map(Number)
    return `${day} ${MONTHS[month - 1]} ${year}`
}

export const githubReleaseUrl = (tag) =>
    `https://github.com/tata1mg/catalyst-core/releases/tag/${encodeURIComponent(tag)}`

export const npmUrl = (version) =>
    `https://www.npmjs.com/package/catalyst-core/v/${version}`

/**
 * schema.org VideoObject for a release film, for search engines. `pageUrl` is
 * the page the player is on (a release page or the releases index).
 */
export const releaseVideoObject = (release, title, pageUrl, siteUrl) => ({
    '@context': 'https://schema.org',
    '@type': 'VideoObject',
    name: `${title} release film`,
    description: release.summary,
    thumbnailUrl: [`${siteUrl}${release.poster}`],
    uploadDate: release.date,
    ...(release.videoSeconds ? { duration: `PT${release.videoSeconds}S` } : {}),
    contentUrl: release.video,
    url: pageUrl,
    inLanguage: 'en',
})
