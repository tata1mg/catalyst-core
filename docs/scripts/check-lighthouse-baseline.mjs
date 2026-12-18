import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: {
  target: { type: 'string', default: process.env.LHCI_TARGET || 'local' },
  reports: { type: 'string', default: fileURLToPath(new URL('../.lighthouseci', import.meta.url)) },
  tolerance: { type: 'string' },
  update: { type: 'boolean' },
} });
const baselineFile = new URL('../lighthouse-baseline.json', import.meta.url);
const baseline = JSON.parse(readFileSync(baselineFile, 'utf8'));
const origins = { local: 'http://localhost:3005', prod: 'https://catalyst.1mg.com' };
if (!Object.hasOwn(origins, values.target)) throw new Error(`Unknown target: ${values.target}`);
if (values.update && process.env.CI) throw new Error('Update the baseline locally and review the diff.');
const origin = origins[values.target];
const { floors, warnings, routes } = baseline[values.target];
const tolerance = Number(values.tolerance ?? baseline.tolerance);
if (!Number.isFinite(tolerance) || tolerance < 0 || tolerance > 1 || values.tolerance === '') {
  throw new Error('Tolerance must be a number between 0 and 1.');
}

const reports = new Map(Object.keys(routes).map(path => [path, []]));
for (const file of readdirSync(values.reports).filter(name => /^lhr-.*\.json$/.test(name))) {
  const report = JSON.parse(readFileSync(resolve(values.reports, file), 'utf8'));
  const requested = new URL(report.requestedUrl);
  const final = new URL(report.finalDisplayedUrl || report.finalUrl);
  const group = reports.get(requested.pathname);
  if (!group || requested.origin !== origin || final.href !== requested.href || report.runtimeError) {
    throw new Error(`Unexpected or unsuccessful Lighthouse report: ${file}`);
  }
  group.push(report);
}

function median(values) {
  if (values.some(value => !Number.isFinite(value))) throw new Error('Incomplete Lighthouse metrics.');
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
}

const results = [];
for (const [path, group] of reports) {
  if (group.length !== baseline.runs) {
    throw new Error(`Expected ${baseline.runs} reports for ${path}, found ${group.length}.`);
  }
  const route = routes[path];
  for (const [category, floor] of Object.entries(floors)) {
    const score = median(group.map(report => report.categories[category]?.score));
    const reference = route.scores?.[category];
    const limit = Math.max(floor, reference == null ? floor : Math.round((reference - tolerance) * 10000) / 10000);
    const status = score >= limit ? 'pass' : warnings.includes(category) ? 'warn' : 'fail';
    results.push({ path, metric: category, median: score, baseline: reference ?? '', limit, status });
    if (values.update && score >= floor && (reference == null || score > reference)) {
      (route.scores ??= {})[category] = score;
    }
  }
  const transfer = [];
  if (route.maxTotalBytes != null) {
    transfer.push(['total transfer (bytes)', median(group.map(report => report.audits['total-byte-weight']?.numericValue)), route.maxTotalBytes]);
  }
  if (route.maxLargestJsBytes != null) {
    const largestJs = report => {
      const sizes = (report.audits['network-requests']?.details?.items ?? [])
        .filter(item => item.resourceType === 'Script' && Number.isFinite(item.transferSize) && URL.canParse(item.url) && new URL(item.url).origin === origin)
        .map(item => item.transferSize);
      return sizes.length ? Math.max(...sizes) : undefined;
    };
    transfer.push(['largest first-party JS (bytes)', median(group.map(largestJs)), route.maxLargestJsBytes]);
  }
  for (const [metric, measured, limit] of transfer) {
    if (!Number.isFinite(measured)) throw new Error(`Incomplete Lighthouse metrics for ${path}: ${metric}`);
    results.push({ path, metric, median: measured, baseline: '', limit, status: measured <= limit ? 'pass' : 'fail' });
  }
}
console.table(results);
if (results.some(row => row.status === 'fail')) {
  process.exitCode = 1;
} else if (values.update) {
  writeFileSync(baselineFile, `${JSON.stringify(baseline, null, 2)}\n`);
}
