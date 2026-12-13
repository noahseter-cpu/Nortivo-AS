import test from 'node:test';
import assert from 'node:assert/strict';
import { createLocalStore } from '../netlify/terminal/store-local.mjs';
import {
  CRYPTO_PAIRS, CRYPTO_INTERVALS, normalizeCryptoCandles, readCryptoCandles,
} from '../netlify/product/crypto-data.mjs';

const CUTOFF = Date.parse('2026-12-12T17:00:00Z');
const STEP = 3_600_000;
const btc = { pair: 'BTC-USD', interval: '1h' };
const evidence = {
  provider: 'coinbase', documentRef: 'test-only', validUntil: '2099-01-01',
  markets: ['crypto'], externalDisplay: true, nonDisplay: true, derivedWorks: true, delayMinutes: 0, cacheSeconds: 600,
};
function history(end = CUTOFF, step = STEP) {
  return Array.from({ length: 300 }, (_, i) => [(end - i * step) / 1000, 91, 111, 100, 107.5, 2.123]);
}
async function fixture(t) {
  const db = await createLocalStore(':memory:');
  t.after(() => db.close());
  const state = { attempts: 0, now: CUTOFF + 60_000 };
  const ctx = {
    store: db.product, env: { PRODUCT_CRYPTO_FEED: 'coinbase', PRODUCT_PROVIDER_RIGHTS_JSON: JSON.stringify({ crypto: evidence }) },
    clock: () => state.now,
    fetcher: async (url, options) => {
      state.attempts++;
      const u = new URL(url);
      assert.equal(u.origin, 'https://api.exchange.coinbase.com');
      assert.match(u.pathname, /^\/products\/(BTC|ETH|SOL)-USD\/candles$/);
      assert.equal(options.method, 'GET');
      assert.deepEqual(options.headers, { Accept: 'application/json' });
      assert.equal(options.redirect, 'error');
      const end = Date.parse(u.searchParams.get('end'));
      const step = Number(u.searchParams.get('granularity')) * 1000;
      assert.equal(end - Date.parse(u.searchParams.get('start')), step * 299);
      return Response.json(history(end, step));
    },
  };
  return { state, ctx };
}

test('completed Coinbase buckets are UTC-millisecond OHLCV in ascending order', () => {
  const data = history();
  data[0][4] = 1000000; // Current bucket cannot affect any research output.
  const bars = normalizeCryptoCandles(data, STEP, CUTOFF);
  assert.equal(bars.length, 299);
  assert.equal(bars[0].time, CUTOFF - 299 * STEP);
  assert.deepEqual(bars.at(-1), { time: CUTOFF - STEP, open: 100, high: 111, low: 91, close: 107.5, volume: 2.123 });
  assert.deepEqual(normalizeCryptoCandles(data.slice(1).reverse(), STEP, CUTOFF), bars);
  assert.deepEqual(normalizeCryptoCandles(history(CUTOFF - STEP), STEP, CUTOFF), bars);
});

test('reject invalid timelines and inconsistent or untradeable prices without filling holes', () => {
  for (const damage of [
    arr => arr.splice(40, 1), arr => arr.reverse().splice(4, 1), arr => arr.splice(40, 2, arr[41], arr[40]),
    arr => { arr[3] = arr[2]; }, arr => { arr[12][0] += 1; }, arr => { arr[0][0] += STEP / 1000; },
    arr => { arr[4][0] *= 1000; }, arr => { arr[1][1] = 101; }, arr => { arr[3][2] = 105; },
    arr => { arr[2][5] = null; }, arr => { arr[12][4] = '107.5'; }, arr => { arr[2][1] = 0; },
    arr => { arr[2][3] = Infinity; }, arr => { arr[3][5] = -1; }, arr => arr.splice(250), arr => arr.push([]),
  ]) {
    const rows = history(); damage(rows);
    assert.throws(() => normalizeCryptoCandles(rows, STEP, CUTOFF), { code: 'PROVIDER_INVALID_DATA' });
  }
  assert.throws(() => normalizeCryptoCandles(history(CUTOFF - 2 * STEP), STEP, CUTOFF), { code: 'PROVIDER_STALE' });
});

test('crypto credentials are not required and no commercial requests occur without explicit rights', async t => {
  const { state, ctx } = await fixture(t);
  for (const invalid of [undefined, 'fixture', 'external']) {
    await assert.rejects(readCryptoCandles({ ...ctx, env: { ...ctx.env, PRODUCT_CRYPTO_FEED: invalid } }, btc), { code: 'INTEGRATION_NOT_CONFIGURED' });
  }
  for (const delta of [{ provider: 'other' }, { documentRef: ' ' }, { validUntil: '2025-01-01' },
    { nonDisplay: false }, { externalDisplay: false }, { derivedWorks: false }, { delayMinutes: 15 }, { markets: ['US'] }]) {
    const env = { ...ctx.env, TERMINAL_LOCAL: 'true', CONTEXT: 'production', PRODUCT_PROVIDER_RIGHTS_JSON: JSON.stringify({ crypto: { ...evidence, ...delta } }) };
    await assert.rejects(readCryptoCandles({ ...ctx, env }, btc), { code: 'COMMERCIAL_PERMISSION_REQUIRED' });
  }
  for (const input of [{ ...btc, pair: '../BTC-USD' }, { ...btc, pair: 'BTC' }, { ...btc, interval: '1s' }, { ...btc, interval: '__proto__' }]) {
    await assert.rejects(readCryptoCandles(ctx, input), { status: 400 });
  }
  assert.equal(state.attempts, 0);
});

test('bounded spot history keeps simulated and enabled public sources distinct', async t => {
  const { ctx, state } = await fixture(t);
  const env = { TERMINAL_LOCAL: 'true', PRODUCT_CRYPTO_FEED: 'fixture' };
  await assert.rejects(readCryptoCandles({ ...ctx, env, fetcher: fetch }, btc), { code: 'INTEGRATION_NOT_CONFIGURED' });
  const demo = await readCryptoCandles({ ...ctx, env }, btc);
  assert.equal(demo.freshness, 'simulated');
  assert.equal(demo.sourceUrl, null);
  const local = await readCryptoCandles({ ...ctx, env: { ...env, PRODUCT_CRYPTO_FEED: 'coinbase' } }, btc);
  assert.equal(local.freshness, 'current');
  assert.equal(local.cacheHit, false);
  assert.equal(state.attempts, 2);
  for (const pair of CRYPTO_PAIRS) {
    for (const interval of CRYPTO_INTERVALS) {
      const result = await readCryptoCandles(ctx, { pair, interval });
      assert.equal(result.pair, pair);
      assert.equal(result.intervalMs, { '1h': STEP, '5m': STEP / 12, '15m': STEP / 4 }[interval]);
      assert.equal(result.executionEligible, false);
      assert.equal(result.asOf, new Date(CUTOFF).toISOString());
      assert.equal(result.receivedAt, new Date(state.now).toISOString());
      assert.equal(result.bars.at(-1).time, CUTOFF - result.intervalMs);
    }
  }
});

test('concurrent reads share one allowance unit and invalidate at the next bucket', async t => {
  const { ctx, state } = await fixture(t);
  state.now = CUTOFF + STEP - 5;
  const rows = await Promise.all(Array.from({ length: 12 }, () => readCryptoCandles(ctx, btc)));
  assert.equal(state.attempts, 1);
  rows[0].bars[0].open = 0;
  assert.equal(rows[1].bars[0].open, 100);
  const second = await readCryptoCandles(ctx, btc);
  assert.equal(second.cacheHit, true);
  assert.equal(second.bars[0].open, 100);
  state.now += 10;
  const fresh = await readCryptoCandles(ctx, btc);
  assert.equal(fresh.cacheHit, false);
  assert.equal(fresh.asOf, new Date(CUTOFF + STEP).toISOString());
  assert.equal(state.attempts, 2);
});

test('no caching if not allowed and no publication after a licence or candle boundary expires', async t => {
  const { state, ctx } = await fixture(t);
  ctx.env.PRODUCT_PROVIDER_RIGHTS_JSON = JSON.stringify({ crypto: { ...evidence, cacheSeconds: 0 } });
  await readCryptoCandles(ctx, btc);
  await readCryptoCandles(ctx, btc);
  assert.equal(state.attempts, 2);
  const fetcher = async (...args) => { state.now += STEP; return ctx.fetcher(...args); };
  await assert.rejects(readCryptoCandles({ ...ctx, fetcher }, btc), { code: 'PROVIDER_STALE' });
  ctx.env.PRODUCT_PROVIDER_RIGHTS_JSON = JSON.stringify({ crypto: { ...evidence, validUntil: new Date(state.now + 10).toISOString() } });
  await assert.rejects(readCryptoCandles({ ...ctx, fetcher }, btc), { code: 'COMMERCIAL_PERMISSION_REQUIRED' });
});

test('a Coinbase 429 imposes one shared cooldown across all pairs and intervals', async t => {
  const { ctx, state } = await fixture(t);
  const limited = { ...ctx, fetcher: async () => new Response(null, { status: 429, headers: { 'Retry-After': '60' } }) };
  await assert.rejects(readCryptoCandles(limited, btc), { code: 'PROVIDER_RATE_LIMIT', retryAfter: 60 });
  const other = { pair: 'SOL-USD', interval: '15m' };
  state.now += 59_000;
  await assert.rejects(readCryptoCandles(ctx, other), { code: 'PROVIDER_BACKOFF' });
  assert.equal(state.attempts, 0);
  state.now += 1_000;
  assert.equal((await readCryptoCandles(ctx, other)).bars.length, 299);
});

test('private hourly study aligns inclusive boundaries across all pages without exposing candles or fills',async()=>{
  const {studyHourly}=await import('../scripts/study-crypto-paper.mjs');
  const now=Date.parse('2026-12-12T17:38:20Z'), urls=[];
  let pauses=0;
  const report=await studyHourly({now,pause:async()=>{pauses++;},fetcher:async url=>{
    urls.push(url.href);
    const end=Date.parse(url.searchParams.get('end'))/1000;
    return Response.json(Array.from({length:300},(_,i)=>[end-3600*i,99,101,100,100,1]));
  }});
  assert.equal(urls.length,24);assert.equal(pauses,23);
  assert.equal(report.length,3);
  for(const s of report){
    assert.equal(s.asOf,'2026-12-12T17:00:00.000Z');
    assert.equal(s.bars,2160);assert.equal(s.holdoutBars,540);
    assert.equal(s.comparisons.length,4);
    assert.ok(s.comparisons.every(c=>!c.fills&&!c.current&&!c.net.closedTrades));
  }
  await assert.rejects(studyHourly({now,fetcher:async()=>new Response(null,{status:429})}),/429/);
});
