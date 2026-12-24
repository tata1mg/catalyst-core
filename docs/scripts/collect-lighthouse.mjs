// Collects the reports lighthouserc.cjs asks for, all pages at the same time.
// `lhci collect` does one run after another, and those runs were most of the
// docs CI job. Needs `lhci` on PATH and the site already being served:
//   npx --package=@lhci/cli@0.15.1 -- node scripts/collect-lighthouse.mjs
import { spawn } from 'node:child_process'
import {
    mkdirSync,
    mkdtempSync,
    readdirSync,
    renameSync,
    rmSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const config = fileURLToPath(new URL('../lighthouserc.cjs', import.meta.url))
const reports = fileURLToPath(new URL('../.lighthouseci/', import.meta.url))
const pages = createRequire(import.meta.url)(config).ci.collect.url

rmSync(reports, { recursive: true, force: true })
mkdirSync(reports)

async function collect(page, index) {
    // lhci names a report by the millisecond it was saved, so each page gets
    // its own folder and its own number in front of that.
    const cwd = mkdtempSync(join(reports, 'page-'))
    const code = await new Promise((resolve, reject) => {
        spawn('lhci', ['collect', `--config=${config}`, `--url=${page}`], {
            cwd,
            stdio: 'inherit',
        })
            .on('error', reject)
            .on('close', resolve)
    })
    if (code !== 0)
        throw new Error(`Lighthouse failed on ${page} (exit ${code}).`)
    const saved = join(cwd, '.lighthouseci')
    for (const name of readdirSync(saved).filter((file) =>
        file.startsWith('lhr-')
    )) {
        renameSync(
            join(saved, name),
            join(reports, name.replace('lhr-', `lhr-${index + 1}`))
        )
    }
    rmSync(cwd, { recursive: true })
}

await Promise.all(pages.map(collect))
