// Browser and HTTP recipes for the docs site. Run through `verify-docs drive`, which
// sets VERIFY_DOCS_BASE, VERIFY_DOCS_OUT (evidence dir) and VERIFY_DOCS_PW
// (playwright-core install). Every recipe writes its evidence to VERIFY_DOCS_OUT and
// exits non-zero when the behavior it proves is absent.
//
//   sweep [--limit N] [--policy nonce|any]   every sitemap page in a fresh context
//   search <query>                           navbar search, ⌘K, open a result
//   theme                                    toggle dark mode, survive a reload
//   redirects                                legacy /public_docs 301s and sitemap health
//   page <path>                              ARIA snapshot, screenshot and headers of one page
import { createRequire } from 'module'
import { execFileSync } from 'child_process'
import { writeFileSync } from 'fs'
import path from 'path'

const BASE = process.env.VERIFY_DOCS_BASE
const OUT = process.env.VERIFY_DOCS_OUT
const { chromium } = createRequire(path.join(process.env.VERIFY_DOCS_PW, '/'))('playwright-core')
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const [recipe, ...args] = process.argv.slice(2)
const save = (name, data) => {
    const file = path.join(OUT, name)
    writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data, null, 2))
    return file
}
const flag = (name, fallback) => {
    const i = args.indexOf(name)
    return i === -1 ? fallback : args[i + 1]
}

// Records CSP violations from first paint, before any page script runs.
const watchCsp = (page) =>
    page.addInitScript(() => {
        window.__cspViolations = []
        document.addEventListener('securitypolicyviolation', (e) =>
            window.__cspViolations.push(`${e.violatedDirective} ${e.blockedURI} ${e.sample}`.trim())
        )
    })
const violations = (page) => page.evaluate(() => window.__cspViolations || [])
// Dialogs and theme changes animate; screenshot the settled state, not a fade.
// Looping animations never finish, so wait only for finite ones, and never past 2s.
const settle = (page) =>
    page.evaluate(() =>
        Promise.race([
            Promise.all(
                document
                    .getAnimations()
                    .filter((a) => a.effect?.getTiming().iterations !== Infinity)
                    .map((a) => a.finished.catch(() => {}))
            ),
            new Promise((r) => setTimeout(r, 2000)),
        ])
    )

async function sitemapPaths() {
    const locs = async (url) =>
        [...(await (await fetch(url)).text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]))
    const paths = []
    for (const u of await locs(`${BASE}/sitemap.xml`)) {
        if (u.pathname.endsWith('.xml')) {
            for (const p of await locs(`${BASE}${u.pathname}`)) paths.push(p.pathname + p.search)
        } else paths.push(u.pathname + u.search)
    }
    return paths
}

async function sweep(browser) {
    const policy = flag('--policy', 'nonce')
    const limit = Number(flag('--limit', Infinity))
    const paths = [...(await sitemapPaths()), '/errors', '/verify-docs-missing-page'].slice(0, limit)
    const rows = []
    const nonces = new Set()
    for (const p of paths) {
        const ctx = await browser.newContext()
        const page = await ctx.newPage()
        await watchCsp(page)
        const resp = await page.goto(BASE + p, { waitUntil: 'networkidle' })
        const csp = resp.headers()['content-security-policy'] || ''
        const nonce = (csp.match(/'nonce-([^']+)'/) || [])[1]
        if (nonce) nonces.add(nonce)
        const row = {
            path: p,
            status: resp.status(),
            nonce: Boolean(nonce),
            unsafeInline: csp.includes("'unsafe-inline'"),
            theme: await page.evaluate(() => document.documentElement.getAttribute('data-theme')),
            violations: await violations(page),
        }
        const expectedStatus = p === '/verify-docs-missing-page' ? 404 : 200
        row.ok =
            row.status === expectedStatus &&
            row.violations.length === 0 &&
            Boolean(row.theme) &&
            (policy === 'any' || (row.nonce && !row.unsafeInline))
        rows.push(row)
        await ctx.close()
    }
    const failing = rows.filter((r) => !r.ok)
    const summary = { base: BASE, policy, pages: rows.length, failing: failing.length, distinctNonces: nonces.size }
    save('sweep.json', { summary, failing, rows })
    console.log(JSON.stringify(summary))
    for (const f of failing.slice(0, 10)) console.log('FAIL', JSON.stringify(f))
    // A reused nonce is as bad as none.
    if (policy === 'nonce' && nonces.size > 0 && nonces.size < rows.filter((r) => r.nonce).length)
        console.log('FAIL nonce reused across responses')
    return failing.length === 0 && (policy === 'any' || nonces.size === rows.length)
}

async function search(browser) {
    const query = args[0] || 'nonce'
    const page = await browser.newPage()
    await watchCsp(page)
    await page.goto(BASE + '/', { waitUntil: 'networkidle' })
    // Entry 1: the navbar button.
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Search documentation' })
    await dialog.waitFor()
    await dialog.getByPlaceholder('Search documentation…').fill(query)
    const results = dialog.locator('.search-results a')
    await results.first().waitFor({ timeout: 10_000 })
    const titles = await results.allTextContents()
    save('search-results.aria.txt', await dialog.ariaSnapshot())
    await settle(page)
    await page.screenshot({ path: path.join(OUT, 'search-results.png') })
    // Opening a result navigates client-side and closes the dialog.
    const before = page.url()
    await results.first().click()
    await dialog.waitFor({ state: 'detached' })
    const after = page.url()
    const heading = await page.getByRole('heading', { level: 1 }).first().textContent()
    await settle(page)
    await page.screenshot({ path: path.join(OUT, 'search-opened.png') })
    // Entry 2: ⌘K / Ctrl+K from the opened page.
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+k' : 'Control+k')
    const reopened = await dialog.isVisible()
    const result = { query, resultCount: titles.length, first: titles[0], before, after, heading, reopened, violations: await violations(page) }
    save('search.json', result)
    console.log(JSON.stringify(result))
    return titles.length > 0 && after !== before && reopened && result.violations.length === 0
}

async function theme(browser) {
    const ctx = await browser.newContext()
    const page = await ctx.newPage()
    await watchCsp(page)
    await page.goto(BASE + '/content/Introduction/why-catalyst', { waitUntil: 'networkidle' })
    const read = () => page.evaluate(() => document.documentElement.getAttribute('data-theme'))
    const initial = await read()
    await page.screenshot({ path: path.join(OUT, 'theme-before.png') })
    await page.getByRole('button', { name: 'Toggle dark mode' }).click()
    const toggled = await read()
    await page.reload({ waitUntil: 'networkidle' })
    const afterReload = await read()
    await settle(page)
    await page.screenshot({ path: path.join(OUT, 'theme-after-reload.png') })
    const stored = await page.evaluate(() => localStorage.getItem('catalyst-hub.theme'))
    const result = { initial, toggled, afterReload, stored, violations: await violations(page) }
    save('theme.json', result)
    console.log(JSON.stringify(result))
    await ctx.close()
    return initial !== toggled && afterReload === toggled && stored === toggled && result.violations.length === 0
}

function redirects() {
    // The repo's own SEO smoke test: every sitemap URL a direct 200, legacy URLs one
    // 301 to a 200, unknown pages 404.
    const script = path.join(process.env.VERIFY_DOCS_ROOT || process.cwd(), 'docs/scripts/smoke-seo.mjs')
    try {
        const out = execFileSync('node', [script, BASE], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
        save('redirects.txt', out)
        console.log(out.trim().split('\n').slice(-5).join('\n'))
        return true
    } catch (e) {
        save('redirects.txt', `${e.stdout}\n${e.stderr}`)
        console.log(`${e.stdout}\n${e.stderr}`.trim().split('\n').slice(-15).join('\n'))
        return false
    }
}

async function onePage(browser) {
    const p = args[0] || '/'
    const page = await browser.newPage()
    await watchCsp(page)
    const resp = await page.goto(BASE + p, { waitUntil: 'networkidle' })
    const slug = p.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'home'
    save(`page-${slug}.headers.json`, resp.headers())
    save(`page-${slug}.aria.txt`, await page.locator('body').ariaSnapshot())
    await page.screenshot({ path: path.join(OUT, `page-${slug}.png`), fullPage: true })
    const result = { path: p, status: resp.status(), violations: await violations(page) }
    console.log(JSON.stringify(result))
    return resp.status() < 400 && result.violations.length === 0
}

const recipes = { sweep, search, theme, redirects, page: onePage }
if (!recipes[recipe]) {
    console.error(`unknown recipe "${recipe}". Use: ${Object.keys(recipes).join(', ')}`)
    process.exit(2)
}
const browser = await chromium.launch({ executablePath: CHROME, headless: true })
let ok = false
try {
    ok = await recipes[recipe](browser)
} finally {
    await browser.close()
}
console.log(`${ok ? 'PASS' : 'FAIL'} ${recipe} — evidence in ${OUT}`)
process.exit(ok ? 0 : 1)
