import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fetchVenue, loadVenues } from '../scripts/crypto-venues.mjs';

const start = Date.parse('2025-01-01T00:00:00Z');
const end = Date.parse('2026-12-12T00:00:00Z');
const day = 86_400_000;
const pairs = ['BTC-USD','ETH-USD','SOL-USD'];
const instruments = { XBTUSD: 'XXBTZUSD', ETHUSD: 'XETHZUSD', SOLUSD: 'SOLUSD' };

function coinbase(url) {
  assert.equal(url.origin, 'https://api.exchange.coinbase.com');
  assert.equal(url.searchParams.get('granularity'), '86400');
  const to = Date.parse(url.searchParams.get('end'));
  assert.equal(Date.parse(url.searchParams.get('start')), to - 299 * day);
  return Array.from({ length: 300 }, (_, i) => [(to - i * day) / 1000, 10, 15, 12, 13, 20]);
}

function kraken(url) {
  assert.equal(url.origin + url.pathname, 'https://api.kraken.com/0/public/OHLC');
  assert.equal(url.searchParams.get('interval'), '1440');
  assert.equal(Number(url.searchParams.get('since')), (start - day) / 1000);
  const key = instruments[url.searchParams.get('pair')];
  const rows = Array.from({ length: 712 }, (_, i) =>
    [(start + (i - 1) * day) / 1000, '12.0', '15', '10', '13', '12.5', '20', 5]);
  rows.at(-1)[4] = 'forming';
  return { error: [], result: { [key]: rows, last: (end - day) / 1000 } };
}

function alpaca(url) {
  assert.equal(url.origin + url.pathname, 'https://data.alpaca.markets/v1beta3/crypto/us/bars');
  assert.equal(url.searchParams.get('symbols'), 'BTC/USD,ETH/USD,SOL/USD');
  assert.equal(url.searchParams.get('timeframe'), '1Day');
  assert.equal(Date.parse(url.searchParams.get('start')), start);
  assert.equal(Date.parse(url.searchParams.get('end')), end - 1000);
  const bars = {};
  for (const symbol of url.searchParams.get('symbols').split(',')) {
    bars[symbol] = Array.from({ length: 710 }, (_, i) =>
      ({ t: new Date(start + i * day).toISOString(), o: 12, h: 15, l: 10, c: 13, v: 20 }));
  }
  return { bars, next_page_token: null };
}

test('exact matched UTC windows, fixed USD symbols and complete buckets only', async () => {
  for (const [name, get, count] of [['coinbase', coinbase, 9], ['kraken', kraken, 3], ['alpaca', alpaca, 1]]) {
    const calls = [];
    const data = await fetchVenue(name, url => { calls.push(url); return get(url); });
    assert.equal(calls.length, count);
    assert.equal(data.intervalMs, day);
    assert.deepEqual(Object.keys(data.series), pairs);
    if (name === 'coinbase') {
      assert.deepEqual(calls.map(url => url.pathname), pairs.flatMap(p => Array(3).fill('/products/' + p + '/candles')));
      assert.deepEqual(calls.slice(0,3).map(url => Date.parse(url.searchParams.get('end'))), [end, end-299*day, end-598*day]);
    }
    if (name === 'kraken') assert.deepEqual(calls.map(url => url.searchParams.get('pair')), Object.keys(instruments));
    for (const pair of pairs) {
      const bars = data.series[pair];
      assert.equal(bars.length, 710);
      assert.deepEqual(bars[0], { time: start, open: 12, high: 15, low: 10, close: 13, volume: 20 });
      assert.ok(bars.every((b, i) => b.time === start + i * day));
      assert.equal(bars.at(-1).time + day, end);
    }
  }
});

test('no substitutions, partial study windows, zero volumes, or retry after rejected access', async () => {
  for (const [name, get, change] of [
    ['coinbase', coinbase, r => r.pop()],
    ['kraken', kraken, r => r.error.push('Unavailable')],
    ['kraken', kraken, r => { r.result.XBTUSDT = r.result.XXBTZUSD; delete r.result.XXBTZUSD; }],
    ['kraken', kraken, r => r.result.XXBTZUSD.pop()],
    ['kraken', kraken, r => { r.result.XXBTZUSD[350][6] = '0'; }],
    ['kraken', kraken, r => { r.result.XXBTZUSD[5][1] = '12xyz'; }],
    ['alpaca', alpaca, r => { r.next_page_token = 'next'; }],
    ['alpaca', alpaca, r => { delete r.bars['SOL/USD']; }],
    ['alpaca', alpaca, r => r.bars['ETH/USD'].splice(58, 1)],
    ['alpaca', alpaca, r => { r.bars['BTC/USD'][56].t = '2025-02-26T05:00:00Z'; }],
  ]) {
    await assert.rejects(fetchVenue(name, url => {
      const result = get(url);
      change(result);
      return result;
    }));
  }
  for (const provider of ['coinbase','kraken','alpaca']) {
    let calls = 0;
    await assert.rejects(fetchVenue(provider, () => { calls++; throw new Error('HTTP 429'); }), /HTTP 429/);
    assert.equal(calls, 1);
  }
});

test('offline cache requires both exchanges and checks every available venue', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'venue-fixtures-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const save = (key, data) => writeFileSync(join(dir, key + '.json'), JSON.stringify(data), { mode: 0o600 });
  const first = await fetchVenue('coinbase', coinbase), second = await fetchVenue('kraken', kraken);
  save('coinbase', first);
  assert.throws(() => loadVenues(dir));
  save('kraken', first);
  assert.throws(() => loadVenues(dir));
  save('kraken', second);
  assert.deepEqual(loadVenues(dir), [first,second]);
  const third = await fetchVenue('alpaca', alpaca);
  save('alpaca', third);
  assert.deepEqual(loadVenues(dir), [first,second,third]);
  third.series['BTC-USD'][112].time -= day;
  save('alpaca', third);
  assert.throws(() => loadVenues(dir));
});
