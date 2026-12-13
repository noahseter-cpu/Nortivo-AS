import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fetchHistory, loadHistory } from '../scripts/crypto-history.mjs';

const start = Date.parse('2021-09-01T00:00:00Z');
const end = Date.parse('2026-06-15T00:00:00Z');
const day = 86_400_000;
const pairs = ['BTC-USD', 'ETH-USD', 'SOL-USD'];

function fixture(respond = rows => Response.json(rows)) {
  const calls = [];
  const pauses = [];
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
      assert.equal(url.searchParams.get('granularity'), '86400');
      assert.deepEqual([...url.searchParams.keys()].sort(), ['end', 'granularity', 'start']);
      const from = Date.parse(url.searchParams.get('start'));
      const to = Date.parse(url.searchParams.get('end'));
      assert.equal(from % day, 0);
      assert.equal(to % day, 0);
      assert.equal(pauses.length, calls.length);
      calls.push({ path: url.pathname, from, to });
      const rows = Array.from({ length: 300 }, (_, i) => [(to - i * day) / 1000, 10, 15, 12, 13, 20]);
      return respond(rows, calls.length);
    },
  };
}

test('closed UTC days, strictly descending bounded requests, ascending aligned bars', async () => {
  const client = fixture();
  const data = await fetchHistory(client);
  assert.equal(data.source, 'Coinbase Exchange');
  assert.equal(data.intervalMs, day);
  assert.deepEqual(Object.keys(data.series), pairs);
  assert.equal(client.calls.length, 18);
  assert.deepEqual(client.pauses, Array(17).fill(1000));
  for (const [index, pair] of pairs.entries()) {
    let cutoff = end;
    for (const call of client.calls.slice(index * 6, index * 6 + 6)) {
      assert.equal(call.path, '/products/' + pair + '/candles');
      assert.equal(call.to, cutoff);
      cutoff = Math.max(start, cutoff - 299 * day);
      assert.equal(call.from, cutoff);
    }
    assert.equal(cutoff, start);
    const bars = data.series[pair];
    assert.equal(bars.length, 1748);
    assert.equal(bars.at(-1).time + day, end);
    assert.deepEqual(bars[0], { time: start, open: 12, high: 15, low: 10, close: 13, volume: 20 });
    assert.ok(bars.every((bar, i) => bar.time === start + i * day));
  }
});

test('http errors, missing page boundary, future buckets and malformed JSON halt without retry', async () => {
  for (const [badResponse, reason] of [
    [() => new Response('private', { status: 429 }), /HTTP 429/],
    [() => new Response('private', { status: 503 }), /HTTP 503/],
    [() => new Response('not-json'), /Invalid candle response/],
    [rows => Response.json(rows.slice(0, -1)), /incomplete UTC coverage/],
    [rows => { rows[0][0] += 86400; return Response.json(rows); }, /incomplete crypto candle history/],
  ]) {
    const client = fixture((rows, n) => n === 2 ? badResponse(rows) : Response.json(rows));
    await assert.rejects(fetchHistory(client), reason);
    assert.equal(client.calls.length, 2);
  }
});

test('offline loader checks full coverage, page seams, schema and tradeable bars for every pair', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'daily-candles-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, 'fixture.json');
  const data = await fetchHistory(fixture());
  const save = value => writeFileSync(path, JSON.stringify(value), { mode: 0o600 });
  save(data);
  assert.deepEqual(loadHistory(path), data);
  for (const change of [
    d => { d.intervalMs = 3600000; },
    d => { d.source = 'other'; },
    d => { delete d.series['BTC-USD']; },
    d => { d.series.other = []; },
    d => { d.series['SOL-USD'].shift(); },
    d => { d.series['BTC-USD'][253].time -= day; },
    d => { d.series['ETH-USD'].at(-1).time = end; },
    d => { d.series['SOL-USD'][1200].time += 1; },
    d => { d.series['ETH-USD'][900].volume = 0; },
    d => { d.series['BTC-USD'][10].high = 1; },
    d => { d.series['SOL-USD'][5].close = '13'; },
  ]) {
    const invalid = structuredClone(data);
    change(invalid);
    save(invalid);
    assert.throws(() => loadHistory(path));
  }
});
