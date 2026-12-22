const baseline = require('./lighthouse-baseline.json');

const target = process.env.LHCI_TARGET || 'local';
const origins = { local: 'http://localhost:3005', prod: 'https://catalyst.1mg.com' };
if (!Object.hasOwn(origins, target)) throw new Error(`Unknown Lighthouse target: ${target}`);

const { routes, floors, warnings } = baseline[target];

module.exports = {
  ci: {
    collect: {
      url: Object.keys(routes).map(path => new URL(path, origins[target]).href),
      numberOfRuns: baseline.runs,
      settings: { formFactor: 'mobile', throttlingMethod: 'simulate' },
    },
    assert: {
      assertions: Object.fromEntries(
        Object.entries(floors).map(([category, minScore]) => [
          `categories:${category}`,
          [warnings.includes(category) ? 'warn' : 'error', { minScore, aggregationMethod: 'median' }],
        ]),
      ),
    },
  },
};
