// Shared by the sitemap generator (scripts/) and the server (server/sitemaps.js)
// so both name a section's or category's sitemap file the same way.
// "Guides and Tutorials" -> "guides-and-tutorials", "PREFLIGHT" -> "preflight".
export const categorySlug = (name) =>
    String(name)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
