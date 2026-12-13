import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fetchArchive, loadArchive } from '../scripts/crypto-archive.mjs';

const start = Date.parse('2017-01-01T00:00:00Z');
const end = Date.parse('2021-09-01T00:00:00Z');
const day = 86_400_000;
const pairs = ['BTC-USD', 'ETH-USD'];

function fixture(respond = rows => Response.json(rows)) {
  const calls = [], pauses = [];
  return {
    calls, pauses,
    pause: async ms => { pauses.push(ms); },
    fetcher: async (url, options) => {
      assert.equal(url.origin, 'https://api.exchange.coinbase.com');
      assert.equal(url.username + url.password, '');
      assert.equal(options.method, 'GET');
      assert.equal(options.credentials, 'omit');
      assert.equal(options.redirect, 'error');
      assert.deepEqual(options.headers, { Accept: 'application/json' });
      assert.deepEqual([...url.searchParams.keys()].sort(), ['end', 'granularity', 'start']);
      assert.equal(url.searchParams.get('granularity'), '86400');
      const from = Date.parse(url.searchParams.get('start'));
      const to = Date.parse(url.searchParams.get('end'));
      assert.equal(to - from, 299 * day);
      assert.equal(pauses.length, calls.length);
      calls.push({ path: url.pathname, from, to });
      const rows = Array.from({ length: 300 }, (_, i) => [(to - i * day) / 1000, 9, 14, 10, 13, 5]);
      return respond(rows, calls.length);
    },
  };
}

test('two markets, full 299-day requests, exclusive cutoff and trimmed first page', async () => {
  const client = fixture();
  const data = await fetchArchive(client);
  assert.equal(data.source, 'Coinbase Exchange');
  assert.equal(data.intervalMs, day);
  assert.deepEqual(Object.keys(data.series), pairs);
  assert.equal(client.calls.length, 12);
  assert.deepEqual(client.pauses, Array(11).fill(1000));
  for (const [index, pair] of pairs.entries()) {
    let cutoff = end;
    for (const call of client.calls.slice(index * 6, index * 6 + 6)) {
      assert.equal(call.path, '/products/' + pair + '/candles');
      assert.equal(call.to, cutoff);
      cutoff -= 299 * day;
      assert.equal(call.from, cutoff);
    }
    assert.equal(cutoff, start - 90 * day);
    const bars = data.series[pair];
    assert.equal(bars.length, 1704);
    assert.deepEqual(bars[0], { time: start, open: 10, high: 14, low: 9, close: 13, volume: 5 });
    assert.ok(bars.every((bar, i) => bar.time === start + i * day));
    assert.equal(bars.at(-1).time + day, end);
  }
});

test('stop immediately on 429, malformed data, future bars or holes in the oldest sample', async () => {
  for (const [response, reason] of [
    [() => new Response('private', { status: 429 }), /HTTP 429/],
    [() => new Response('invalid-json'), /Invalid candle response/],
    [rows => { rows[0][0] += 86400; return Response.json(rows); }, /incomplete crypto candle history/],
    [rows => Response.json(rows.filter(row => row[0] !== start / 1000)), /incomplete crypto candle history/],
  ]) {
    const client = fixture((rows, n) => n === 6 ? response(rows) : Response.json(rows));
    await assert.rejects(fetchArchive(client), reason);
    assert.equal(client.calls.length, 6);
  }
});

test('offline archive verification includes early dates, seams and exact pair membership', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'daily-archive-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, 'fixture.json');
  const data = await fetchArchive(fixture());
  const save = value => writeFileSync(path, JSON.stringify(value), { mode: 0o600 });
  save(data);
  assert.deepEqual(loadArchive(path), data);
  for (const change of [
    d => { d.intervalMs = 3600000; },
    d => { d.source = 'other'; },
    d => { delete d.series['BTC-USD']; },
    d => { d.series['SOL-USD'] = []; },
    d => { d.series['ETH-USD'].shift(); },
    d => { d.series['BTC-USD'][209].time -= day; },
    d => { d.series['ETH-USD'].at(-1).time = end; },
    d => { d.series['ETH-USD'][1200].time += 1; },
    d => { d.series['ETH-USD'][0].volume = 0; },
    d => { d.series['BTC-USD'][208].high = 1; },
    d => { d.series['BTC-USD'][1500].close = '13'; },
  ]) {
    const invalid = structuredClone(data);
    change(invalid);
    save(invalid);
    assert.throws(() => loadArchive(path));
  }
});
