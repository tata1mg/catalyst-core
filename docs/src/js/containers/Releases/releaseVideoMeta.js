/**
 * Pure schema.org helpers for release films (kept free of JSON imports so both
 * bundlers and Node tests can import them directly).
 */

/**
 * Ensures an ISO date string includes a time and timezone offset so schema.org
 * VideoObject.uploadDate and <video:publication_date> satisfy Google's parser.
 */
export const isoUploadDate = (date) =>
    /^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date}T00:00:00+05:30` : date

/**
 * schema.org VideoObject for a release film, for search engines. `pageUrl` is
 * the page the player is on.
 */
export const releaseVideoObject = (release, title, pageUrl, siteUrl) => ({
    '@context': 'https://schema.org',
    '@type': 'VideoObject',
    name: `${title} release film`,
    description: release.summary,
    thumbnailUrl: [`${siteUrl}${release.poster}`],
    uploadDate: isoUploadDate(release.date),
    ...(release.videoSeconds ? { duration: `PT${release.videoSeconds}S` } : {}),
    contentUrl: release.video,
    url: pageUrl,
    inLanguage: 'en',
})
