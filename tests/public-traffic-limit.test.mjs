import assert from 'node:assert/strict';
import test from 'node:test';
import publicTrafficLimit, { config } from '../netlify/edge-functions/public-traffic-limit.js';

function matchesPath(pattern, pathname) {
  const segments = pattern.split('*').map(segment => segment.replace(/[\\^$.|?+()[\]{}]/g, '\\$&'));
  return new RegExp('^' + segments.join('.*') + '$').test(pathname);
}

const matches = pathname => matchesPath(config.path, pathname)
  && !config.excludedPath.some(pattern => matchesPath(pattern, pathname));

test('one edge budget applies to public collections, archive addresses, and the existing research endpoint', () => {
  assert.deepEqual(config.rateLimit, { windowLimit: 180, windowSize: 60, aggregateBy: ['ip', 'domain'] });
  for (const path of [
    '/en/',
    '/companies/aapl/',
    '/market-edition/companies/aapl/index.html',
    '/market-edition/research/pdf/market-report.pdf',
    '/.netlify/functions/invest-research',
  ]) assert.ok(matches(path), path);
  assert.equal(publicTrafficLimit(), undefined);
});

test('critical callbacks, already guarded APIs and normal page assets keep their own routing', () => {
  for (const path of [
    '/robots.txt',
    '/assets/invest/public.css',
    '/market-edition/assets/company.js',
    '/market-edition/companies/aapl/logo.png',
    '/api/market-edition-data/quote',
    '/.netlify/functions/terminal',
    '/.netlify/functions/stripe-webhook',
    '/.netlify/functions/admin-login',
    '/en/admin/',
    '/operations/api/overview',
  ]) assert.ok(!matches(path), path);
});
