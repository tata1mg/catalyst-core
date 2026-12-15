// Per-code source links in the error reference.
const GITHUB_REPO = 'tata1mg/catalyst-core'
const ERRORS_REF = 'main'

export function githubBlobUrlFor(category, code) {
    return `https://github.com/${GITHUB_REPO}/blob/${ERRORS_REF}/errors/${encodeURIComponent(category)}/${encodeURIComponent(code)}.md`
}
