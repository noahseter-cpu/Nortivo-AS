import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { config, createCryptoPulseData } from '../netlify/functions/crypto-pulse-data.mjs';
import { marketEditionPath } from '../netlify/routing/market-edition.mjs';
import { createPreviewCryptoPulseData } from '../scripts/crypto-pulse-preview.mjs';

const origin = 'https://nortivo.no';
const request = (path, options) => new Request(origin + '/api/crypto-pulse' + path, options);

test('Crypto Pulse routes use fixed public providers, validated observations and shared caches', async () => {
  const requests = [];
  const valid = { txid: 'a'.repeat(64), fee: 400, vsize: 180, value: 650_000 };
  const handle = createCryptoPulseData({ fetcher: async (url, options) => {
    requests.push(url);
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, undefined);
    return Response.json([{ ...valid, extra: 'unused field' }, { ...valid, txid: 'invalid transaction' }]);
  } });
  assert.equal(config.path, '/api/crypto-pulse/*');
  const path = '/mempool/recent';
  const responses = await Promise.all([
    handle(request(path)),
    handle(request(path)),
  ]);
  for (const response of responses) {
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('netlify-cdn-cache-control'), 'public, durable, s-maxage=6');
    assert.equal(response.headers.get('x-nortivo-crypto-source'), 'mempool.space');
    assert.deepEqual(await response.json(), [valid]);
  }
  assert.deepEqual(requests, ['https://mempool.space/api/mempool/recent']);
});

test('Crypto Pulse accepts fractional block virtual size in fee estimates', async () => {
  const bands = [{ blockVSize: 998_450.75, totalFees: 126_770, feeRange: [1, 2, 3, 4, 5, 6, 7] }];
  const handle = createCryptoPulseData({ fetcher: async () => Response.json(bands) });
  const response = await handle(request('/v1/fees/mempool-blocks'));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), bands);
});

test('Crypto Pulse rejects unsupported hosts, parameters and methods before provider work', async () => {
  const handle = createCryptoPulseData({ fetcher: () => assert.fail('Provider should not be requested') });
  assert.equal((await handle(request('/mempool?src=other'))).status, 404);
  assert.equal((await handle(request('/unknown'))).status, 404);
  assert.equal((await handle(request('/mempool', { method: 'POST' }))).status, 405);
  assert.equal((await handle(request('/mempool', { headers: { Origin: 'https://example.invalid' } }))).status, 403);
  assert.equal((await handle(new Request('https://invest.nortivo.no/api/crypto-pulse/mempool'))).status, 404);
});

test('Crypto Pulse fixtures remain local and responses remain private in preview', async () => {
  const previewOrigin = 'http://nortivo.localhost:4496';
  const handle = createPreviewCryptoPulseData(previewOrigin);
  const response = await handle(new Request(previewOrigin + '/api/crypto-pulse/mempool'));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-nortivo-crypto-source'), 'local-fixture');
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await response.json(), { count: 18_230, vsize: 9_950_000 });
});

test('Crypto Pulse and Liquidations have archive navigation and same-origin data paths', async () => {
  const dir = new URL('../dist/market-edition/', import.meta.url);
  for (const route of ['pulse', 'liquidations']) {
    const asset = route === 'pulse' ? 'crypto-pulse.js' : 'crypto-liq.js';
    const document = await readFile(new URL(`crypto/${route}/index.html`, dir), 'utf8');
    assert.equal(marketEditionPath(`/crypto/${route}/`), `/market-edition/crypto/${route}/`);
    assert.ok(document.includes('/market-edition/assets/' + asset));
    assert.doesNotMatch(document, /dykflnzntjqfrkiickfl|workers\.dev|andramarkets\.com/i);
  }
  const { cascades } = JSON.parse(await readFile(new URL('assets/crypto-replays/cascades.json', dir), 'utf8'));
  assert.equal(cascades.length, 3);
  for (const item of cascades) {
    assert.equal(item.src, 'OKX');
    const replay = JSON.parse(await readFile(new URL(`assets/crypto-replays/cascade-${item.id}.json`, dir), 'utf8'));
    assert.ok(replay.px.length > 0);
    assert.ok(replay.ev.every(event => /^[A-Z0-9]{1,25}$/.test(event[3])));
  }
});
