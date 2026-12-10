import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { applicationRoute } from '../netlify/routing/application-routes.mjs';
import { marketEditionPolicy } from '../netlify/routing/market-edition.mjs';

test('new public tools resolve without replacing account or terminal routing', () => {
  const options = { marketEdition: true };
  assert.equal(applicationRoute('https://nortivo.no/analyzer/', options).path, '/market-edition/analyzer/');
  for (const host of ['nortivo.no', 'invest.nortivo.no']) {
    assert.equal(applicationRoute('https://' + host + '/forum/', options).path, '/community-forum/index.html');
  }
  assert.equal(applicationRoute('https://nortivo.no/account/interviews/', options).path, '/market-edition/account/interviews/');
  assert.equal(applicationRoute('https://nortivo.no/account/', options).kind, 'redirect');
  assert.match(marketEditionPolicy('/market-edition/crypto/liquidations/'), /wss:\/\/fstream\.binance\.com\/market\/stream/);
  assert.doesNotMatch(marketEditionPolicy('/market-edition/'), /binance/);
});

test('browser interview reports keep ordered scores without the typed transcript', async () => {
  const asset = new URL('../dist/market-edition/assets/interview-core.js', import.meta.url);
  const storage = new Map();
  const window = {};
  vm.runInNewContext(await readFile(asset, 'utf8'), {
    window,
    document: { getElementById: () => ({ textContent: JSON.stringify({ tracks: [{ id: 'ib' }], topics: {} }) }) },
    localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
  });
  const today = Date.now();
  for (const day of [today, today - 86_400_000]) {
    const report = {
      d: new Date(day).toISOString(), track: 'ib', len: 6, planned: 1,
      items: [{ t: 'accounting', r: 'n', x: 'Synthetic private typed answer', k: [['rubric', 1]] }],
    };
    assert.equal((await window.AndraIv.add(report)).where, 'browser');
  }
  const rows = (await window.AndraIv.list()).rows;
  assert.equal(rows.length, 2);
  assert.ok(rows[0].at < rows[1].at);
  assert.equal(rows[0].pts, 1);
  assert.doesNotMatch([...storage.values()].join(''), /Synthetic private typed answer/);
  assert.equal(await window.AndraIv.removeAll(), true);
  assert.equal((await window.AndraIv.list()).rows.length, 0);
});
