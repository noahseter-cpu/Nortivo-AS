import assert from 'node:assert/strict';
import test from 'node:test';
import languageRedirect from '../netlify/edge-functions/language.js';
import { applicationRoute } from '../netlify/routing/application-routes.mjs';
import { HEDGE_FUND_MODULES, HEDGE_FUND_NEWS, HEDGE_FUND_ROOT } from '../netlify/routing/hedge-fund-data.mjs';
import { createMarketEditionData } from '../netlify/functions/market-edition-data.mjs';

const company = 'https://nortivo.no';
const korvnt = 'https://korvnt.no';
const ready = { korvntReady: true, korvntAliasReady: true, marketEdition: true };

test('all data pages and snapshots move to the canonical KORVNT site', () => {
  for (const path of [HEDGE_FUND_ROOT, ...HEDGE_FUND_MODULES.map(name => HEDGE_FUND_ROOT + name + '/')]) {
    assert.deepEqual(applicationRoute(korvnt + path, ready), {
      kind: 'pass', page: 'hedge-fund-data', html: true, surface: 'korvnt',
    });
    const original = '/market-edition' + path;
    for (const oldPath of [path, original, '/en' + path]) {
      const result = applicationRoute(company + oldPath + '?ref=old-bookmark', ready);
      assert.equal(result.status, 308);
      assert.equal(result.location, korvnt + path + '#top');
    }
  }
  const data = HEDGE_FUND_ROOT + 'insiders/data.js';
  assert.equal(applicationRoute(korvnt + data, ready).html, false);
  assert.equal(applicationRoute(company + data, ready).location, korvnt + data);
  assert.equal(applicationRoute('http://nortivo.localhost:4496' + HEDGE_FUND_ROOT,
    { preview: true, marketEdition: true }).location, 'http://korvnt.localhost:4496/hedge-fund-data/#top');
  assert.equal(applicationRoute(company + HEDGE_FUND_ROOT, { marketEdition: true }).kind, 'rewrite');
});

test('KORVNT public datasets and desk use an explicit shared-asset allowlist', () => {
  for (const path of [
    HEDGE_FUND_ROOT + 'atlas.js', HEDGE_FUND_ROOT + 'connections.js', HEDGE_FUND_ROOT + 'cx.js', HEDGE_FUND_ROOT + 'shell.css',
    '/market-edition/assets/hf/ships.js', '/market-edition/assets/hf/vendor/maplibre-gl.js',
    '/market-edition/assets/search-index.js', HEDGE_FUND_NEWS,
  ]) assert.equal(applicationRoute(korvnt + path, ready).kind, 'pass', path);
  for (const path of [
    '/account/', '/portfolio/', '/forum/', '/.netlify/functions/terminal', '/api/market-edition-data/quote',
    HEDGE_FUND_ROOT + 'missing/', '/market-edition/assets/search.js',
  ]) assert.equal(applicationRoute(korvnt + path, ready).kind, 'deny', path);
  assert.equal(applicationRoute(korvnt + HEDGE_FUND_NEWS, { ...ready, method: 'POST' }).kind, 'deny');
  assert.equal(applicationRoute(korvnt + HEDGE_FUND_ROOT, { ...ready, method: 'POST' }).kind, 'deny');
  assert.equal(applicationRoute(korvnt + HEDGE_FUND_ROOT, {}).status, 503);
});

test('KORVNT data documents get only the headers needed for maps', async () => {
  const runtime = { get: key => key === 'KORVNT_SITE_READY' ? 'true' : undefined };
  const next = () => new Response('<h1>Hedge Fund Data</h1>', { headers: { 'Content-Type': 'text/html' } });
  const response = await languageRedirect(new Request(korvnt + HEDGE_FUND_ROOT), { next }, runtime);
  assert.equal(response.status, 200);
  const csp = response.headers.get('Content-Security-Policy');
  assert.match(csp, /gibs\.earthdata\.nasa\.gov/);
  assert.match(csp, /frame-src 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(await response.text(), /Hedge Fund Data/);
  const head = await languageRedirect(new Request(korvnt + HEDGE_FUND_ROOT, { method: 'HEAD' }), { next }, runtime);
  assert.equal(head.body, null);
});

test('KORVNT can use the existing public news endpoint without opening other market APIs', async () => {
  let calls = 0;
  const handler = createMarketEditionData({ env: {}, fetcher: async () => { calls++; throw new Error('unexpected request'); } });
  const request = (path, method = 'GET') => ({ rawUrl: korvnt + path, httpMethod: method, headers: { origin: korvnt } });
  const news = await handler(request(HEDGE_FUND_NEWS + '?t=AAPL'));
  assert.equal(news.statusCode, 503); // The fixture has no market provider configuration.
  const quote = await handler(request('/api/market-edition-data/quote?t=AAPL'));
  assert.equal(quote.statusCode, 404);
  assert.equal((await handler(request(HEDGE_FUND_NEWS + '?t=AAPL', 'POST'))).statusCode, 404);
  assert.equal(calls, 0);
});
