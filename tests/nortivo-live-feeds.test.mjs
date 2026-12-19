import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { createServer } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import WebSocket from 'ws';
import {
  extractMicrostructureFields, extractExtendedFields,
  normalizeTencentQuote, readTencentQuoteBatch,
} from '../netlify/research/tencent-quote.mjs';
import { createLiveBarAggregator } from '../services/terminal-pro/live-bar-builder.mjs';
import { nortivoEngineSource } from '../services/terminal-pro/stream-sources.mjs';
import {
  LIVE_CRYPTO_CATALOG, cryptoInstrument, consolidateCryptoQuotes,
  createNortivoCryptoProvider,
} from '../netlify/product/nortivo-crypto-live.mjs';
import { cryptoStreamSource } from '../services/terminal-pro/crypto-stream.mjs';
import { issueCryptoStreamGrant, verifyStreamGrant } from '../netlify/product/stream-grant.mjs';
import { attachQuoteServer } from '../services/terminal-pro/quote-server.mjs';
import { instrument } from '../netlify/product/providers-data.mjs';
import { createDataProviders } from '../netlify/product/providers-data.mjs';
import { handleIntegrations, usesOwnerMarket, getIntegrationReadiness } from '../netlify/product/providers.mjs';
import { loadOwnerMarketEnvironment } from '../netlify/product/runtime-owner-market.mjs';
import { createOwnerGrant } from '../netlify/product/owner.mjs';
import { createLocalStore } from '../netlify/terminal/store-local.mjs';
import { createNortivoEngineProviders } from '../netlify/product/nortivo-engine.mjs';

const NOW = Date.parse('2026-12-10T16:00:05Z'); // Regular US market open (11:00:05 EST)
const STAMP = '2026-12-10 11:00:05';

function makeTencentLine(symbol, overrides = {}) {
  const f = Array(73).fill('');
  f[1] = 'Apple Inc.';
  f[2] = overrides.observed ?? `${symbol}.OQ`;
  f[3] = overrides.price ?? '337.76';
  f[4] = overrides.prevClose ?? '328.73';
  f[5] = overrides.open ?? '331.72';
  f[6] = overrides.volume ?? '146212118';
  f[9] = overrides.bid ?? '338.50';
  f[10] = overrides.bidSize ?? '80';
  f[19] = overrides.ask ?? '338.75';
  f[20] = overrides.askSize ?? '120';
  f[30] = overrides.time ?? STAMP;
  f[31] = overrides.change ?? '9.03';
  f[32] = overrides.changePct ?? '2.75';
  f[33] = overrides.dayHigh ?? '338.80';
  f[34] = overrides.dayLow ?? '326.33';
  f[35] = 'USD';
  f[37] = overrides.turnover ?? '49209895648';
  f[38] = overrides.turnoverRate ?? '1.01';
  f[39] = '37.61';
  f[43] = overrides.amplitudePct ?? '3.79';
  f[45] = '49083.89792';
  f[46] = 'Apple Inc.';
  f[47] = '8.98';
  f[48] = '360.83';
  f[49] = '242.57';
  f[51] = '43.79';
  f[52] = '0.32';
  f[62] = '14532182000';
  f[66] = '1.07';
  f[67] = overrides.vwap ?? '336.57';
  return `v_us${symbol}="${f.join('~')}";\n`;
}

class MockSocket extends EventEmitter {
  static instances = [];
  constructor(url) {
    super();
    this.url = url;
    this.readyState = 1;
    this.sent = [];
    this.terminated = false;
    MockSocket.instances.push(this);
  }
  send(data) { this.sent.push(JSON.parse(data)); }
  close() { this.readyState = 3; this.emit('close'); }
  terminate() { this.terminated = true; this.readyState = 3; this.emit('close'); }
  open() { this.emit('open'); }
  pushJson(obj) { this.emit('message', Buffer.from(JSON.stringify(obj))); }
}

test('Tencent 73-field L1 microstructure extractor preserves legacy normalizeTencentQuote and rejects crossed books', async () => {
  const row = makeTencentLine('AAPL');
  const fields = row.match(/"([^"]+)"/)[1].split('~');
  const micro = extractMicrostructureFields(fields, 337.76);
  assert.equal(micro.open, 331.72);
  assert.equal(micro.volume, 146212118);
  assert.equal(micro.bid, 338.5);
  assert.equal(micro.bidSize, 80);
  assert.equal(micro.ask, 338.75);
  assert.equal(micro.askSize, 120);
  assert.equal(micro.dayHigh, 338.8);
  assert.equal(micro.dayLow, 326.33);
  assert.equal(micro.turnover, 49209895648);
  assert.equal(micro.turnoverRate, 1.01);
  assert.equal(micro.amplitudePct, 3.79);
  assert.equal(micro.vwap, 336.57);
  assert.equal(micro.spreadBps, Number((((338.75 - 338.5) / 338.625) * 10000).toFixed(2)));

  // Extended fields merge microstructure seamlessly.
  const ext = extractExtendedFields(fields, 337.76);
  assert.equal(ext.name, 'Apple Inc.');
  assert.equal(ext.bid, 338.5);
  assert.equal(ext.vwap, 336.57);
  assert.equal(ext.pe, 37.61);

  // Crossed book & corrupt day range are dropped.
  const badFields = [...fields];
  badFields[9] = '340.00';
  badFields[19] = '338.00';
  badFields[33] = '300.00';
  badFields[34] = '350.00';
  const bad = extractMicrostructureFields(badFields, 337.76);
  assert.equal(bad.bid, null);
  assert.equal(bad.ask, null);
  assert.equal(bad.bidSize, null);
  assert.equal(bad.spreadBps, null);
  assert.equal(bad.dayHigh, null);
  assert.equal(bad.dayLow, null);

  // Legacy normalizeTencentQuote MUST stay unchanged (no venue, no L1 keys).
  const legacy = normalizeTencentQuote(row, 'AAPL', NOW);
  assert.equal(Object.hasOwn(legacy, 'venue'), false);
  assert.equal(Object.hasOwn(legacy, 'bid'), false);
  assert.equal(Object.hasOwn(legacy, 'vwap'), false);

  // metadata:true surfaces L1 microstructure.
  const batch = await readTencentQuoteBatch(['AAPL'], {
    fetcher: async () => new Response(row),
    clock: () => NOW,
    metadata: true,
  });
  const enriched = batch.get('AAPL');
  assert.equal(enriched.venue, 'XNAS');
  assert.equal(enriched.bid, 338.5);
  assert.equal(enriched.ask, 338.75);
  assert.equal(enriched.vwap, 336.57);
  assert.equal(enriched.spreadBps, micro.spreadBps);
});

test('LiveBarAggregator computes OHLCV, VWAP, tickDirection, rollover, out-of-order protection, and ring cap', () => {
  const agg = createLiveBarAggregator({ intervals: ['1m', '5m', '15m'], maxClosed: 2 });
  const t0 = Date.parse('2026-12-10T16:00:00Z');
  const r1 = agg.ingest('AAPL', { price: 100, size: 10, at: t0 + 1000 });
  assert.equal(r1.tickDirection, 'flat');
  assert.equal(r1.forming['1m'].complete, false);
  assert.equal(r1.forming['1m'].provisional, true);

  const r2 = agg.ingest('AAPL', { price: 102, size: 20, at: t0 + 5000 });
  assert.equal(r2.tickDirection, 'up');
  assert.equal(r2.forming['1m'].high, 102);
  assert.equal(r2.forming['1m'].low, 100);
  assert.equal(r2.forming['1m'].volume, 30);
  assert.equal(r2.forming['1m'].vwap, (100 * 10 + 102 * 20) / 30);
  assert.equal(r2.forming['1m'].tradeCount, 2);

  const r3 = agg.ingest('AAPL', { price: 99, size: 10, at: t0 + 10_000 });
  assert.equal(r3.tickDirection, 'down');

  // Rollover into 16:01, 16:02, 16:03 -> ring buffer keeps max 2 closed 1m bars.
  agg.ingest('AAPL', { price: 101, size: 5, at: t0 + 61_000 });
  // Out-of-order tick from 16:00 must NOT mutate closed bar or forming bar.
  agg.ingest('AAPL', { price: 999, size: 500, at: t0 + 20_000 });
  assert.equal(agg.forming('AAPL', '1m').high, 101);
  assert.equal(agg.closed('AAPL', '1m').length, 1);
  assert.equal(agg.closed('AAPL', '1m')[0].complete, true);
  assert.equal(agg.closed('AAPL', '1m')[0].provisional, false);

  agg.ingest('AAPL', { price: 103, size: 5, at: t0 + 121_000 });
  agg.ingest('AAPL', { price: 104, size: 5, at: t0 + 181_000 });
  assert.equal(agg.closed('AAPL', '1m').length, 2);
  assert.equal(agg.closed('AAPL', '1m')[0].time, new Date(t0 + 60_000).toISOString());
  assert.equal(agg.forming('AAPL', '5m').high, 104);
  assert.equal(agg.forming('AAPL', '15m').tradeCount, 6);
  agg.reset();
  assert.equal(agg.forming('AAPL', '1m'), null);
});

test('nortivoEngineSource polls Tencent batch first and fails over to Yahoo for missing tickers and 429s', async () => {
  const aapl = instrument('XNAS:AAPL:USD');
  const msft = instrument('XNAS:MSFT:USD');
  let now = NOW;
  const published = [];
  const urls = [];
  let forceTencent429 = false;
  const src = nortivoEngineSource({
    clock: () => now,
    session: () => ({ open: true }),
    publish: (id, point) => published.push({ id, ...point }),
    status: () => {},
    fetcher: async url => {
      const s = String(url);
      urls.push(s);
      if (s.includes('qt.gtimg.cn')) {
        if (forceTencent429) return new Response('', { status: 429, headers: { 'retry-after': '5' } });
        return new Response(makeTencentLine('AAPL', { price: '337.76', bid: '337.70', ask: '337.80', vwap: '336.90' }));
      }
      if (s.includes('query1.finance.yahoo.com')) {
        const sym = s.includes('MSFT') ? 'MSFT' : 'AAPL';
        return Response.json({
          chart: {
            result: [{
              meta: {
                symbol: sym, currency: 'USD', exchangeName: 'NMS',
                regularMarketPrice: sym === 'MSFT' ? 420.5 : 338.1,
                regularMarketTime: Math.floor((now - 1000) / 1000),
                regularMarketPreviousClose: sym === 'MSFT' ? 418.0 : 328.73,
                regularMarketOpen: sym === 'MSFT' ? 419.0 : 331.72,
                regularMarketDayHigh: sym === 'MSFT' ? 422.0 : 339.0,
                regularMarketDayLow: sym === 'MSFT' ? 417.5 : 326.33,
                regularMarketVolume: 12345678,
              },
              indicators: { quote: [{ close: [418.0, 420.5] }] },
            }],
          },
        });
      }
      return new Response('missing', { status: 404 });
    },
  });

  await src.sync([aapl, msft]);
  // One single Tencent batch call covers both, Yahoo called only for missing MSFT.
  assert.equal(urls.filter(u => u.includes('qt.gtimg.cn')).length, 1);
  assert.equal(urls.filter(u => u.includes('query1.finance.yahoo.com') && u.includes('MSFT')).length, 1);
  assert.equal(urls.filter(u => u.includes('query1.finance.yahoo.com') && u.includes('AAPL')).length, 0);

  const aaplTick = published.find(p => p.id === aapl.id);
  const msftTick = published.find(p => p.id === msft.id);
  assert.equal(aaplTick.bid, 337.7);
  assert.equal(aaplTick.ask, 337.8);
  assert.equal(aaplTick.vwap, 336.9);
  assert.equal(aaplTick.formingBar.provisional, true);
  assert.equal(msftTick.price, '420.5');
  assert.equal(msftTick.dayHigh, 422);

  // Trigger Tencent 429 -> seamless Yahoo failover for both.
  forceTencent429 = true;
  now += 2000;
  await src.sync([aapl, msft]);
  assert.equal(published.filter(p => p.id === aapl.id).at(-1).price, '338.1');
  src.close();
});

test('consolidateCryptoQuotes computes 3-exchange NBBO, evicts stale venues, rejects outliers, and guards crossed books', () => {
  // Normal 3-venue composite NBBO (best bid from Kraken, best ask from Binance).
  const normal = consolidateCryptoQuotes([
    { venue: 'coinbase', price: 100000, bid: 99990, bidSize: 1.5, ask: 100010, askSize: 2.0, open24h: 98000, high24h: 101000, low24h: 97000, volume24h: 1000, at: NOW - 1000 },
    { venue: 'kraken', price: 100010, bid: 99995, bidSize: 3.0, ask: 100015, askSize: 1.0, open24h: 98050, high24h: 101200, low24h: 96900, volume24h: 500, vwap24h: 99500, at: NOW - 500 },
    { venue: 'binance', price: 100005, bid: 99988, bidSize: 4.0, ask: 100006, askSize: 2.5, open24h: 98020, high24h: 101100, low24h: 97100, volume24h: 5000, vwap24h: 99600, at: NOW - 200 },
  ], { pair: 'BTC-USD', now: NOW });
  assert.equal(normal.venueCount, 3);
  assert.equal(normal.price, '100005');
  assert.equal(normal.bestBidVenue, 'kraken');
  assert.equal(normal.bestAskVenue, 'binance');
  assert.equal(normal.bid, '99995');
  assert.equal(normal.ask, '100006');
  assert.equal(normal.crossedMarket, false);
  assert.ok(normal.spreadBps > 0 && normal.spreadBps < 2);
  assert.equal(normal.high24h, '101200');
  assert.equal(normal.low24h, '96900');
  assert.equal(normal.volume24h, 6500);
  assert.equal(normal.freshness, 'current');

  // Stale venue (> 15s) and outlier (> 150 bps) excluded.
  const guarded = consolidateCryptoQuotes([
    { venue: 'coinbase', price: 100000, bid: 99990, ask: 100010, at: NOW - 1000 },
    { venue: 'kraken', price: 100010, bid: 99995, ask: 100015, at: NOW - 20_000 }, // stale
    { venue: 'binance', price: 103000, bid: 102990, ask: 103010, at: NOW - 500 }, // +300 bps outlier vs USD
  ], { pair: 'BTC-USD', now: NOW });
  assert.equal(guarded.venueCount, 1);
  assert.equal(guarded.price, '100000');
  assert.equal(guarded.divergenceWarning, true);
  assert.equal(guarded.venues.find(v => v.venue === 'kraken').status, 'stale');
  assert.equal(guarded.venues.find(v => v.venue === 'binance').status, 'outlier');

  // Crossed book across venues preserves arbSpreadBps and selects uncrossed USD single-venue book.
  const crossed = consolidateCryptoQuotes([
    { venue: 'coinbase', price: 100100, bid: 100090, ask: 100110, at: NOW - 500 },
    { venue: 'binance', price: 99980, bid: 99970, ask: 99990, at: NOW - 500 },
  ], { pair: 'BTC-USD', now: NOW });
  assert.equal(crossed.crossedMarket, true);
  assert.ok(crossed.arbSpreadBps > 0);
  assert.ok(Number(crossed.bid) <= Number(crossed.ask));
  assert.equal(crossed.bid, '100090');
  assert.equal(crossed.ask, '100110');
});

test('createNortivoCryptoProvider handles 15-pair catalog, batch REST, candle failover, and 365-day analytics', async () => {
  const seen = { coinbase: 0, kraken: 0, binance: 0 };
  const makeOhlcBinance = (count, intervalMs, base = 50000) =>
    Array.from({ length: count }, (_, i) => {
      const t = NOW - (count - i) * intervalMs - intervalMs;
      const o = base + i * 100;
      const c = o + (i % 3 === 0 ? -40 : 80);
      return [t, String(o), String(Math.max(o, c) + 50), String(Math.min(o, c) - 50), String(c), '125.5'];
    });
  const provider = createNortivoCryptoProvider({
    clock: () => NOW,
    fetcher: async url => {
      const u = new URL(String(url));
      if (u.hostname === 'api.exchange.coinbase.com') {
        seen.coinbase++;
        if (u.pathname.includes('/candles')) return new Response('down', { status: 503 });
        return Response.json({ price: '95000.10', bid: '94995.00', ask: '95005.00', size: '0.5', volume: '12000', time: new Date(NOW - 500).toISOString() });
      }
      if (u.hostname === 'api.kraken.com') {
        seen.kraken++;
        if (u.pathname.includes('/OHLC')) return Response.json({ error: ['EGeneral:Temporary lockout'] });
        return Response.json({
          error: [],
          result: {
            XXBTZUSD: { c: ['95010'], b: ['95000', '1', '1.2'], a: ['95020', '1', '1.5'], o: '94000', h: ['96000', '96500'], l: ['93000', '92500'], v: ['100', '3400'], p: ['94500', '94600'] },
            XETHZUSD: { c: ['3200'], b: ['3199', '1', '5'], a: ['3201', '1', '4'], o: '3100', h: ['3250', '3260'], l: ['3050', '3040'], v: ['500', '18000'], p: ['3150', '3160'] },
          },
        });
      }
      if (u.hostname === 'data-api.binance.vision') {
        seen.binance++;
        if (u.pathname.includes('/klines')) {
          const iv = u.searchParams.get('interval');
          const step = iv === '1d' ? 86_400_000 : 3_600_000;
          return Response.json(makeOhlcBinance(60, step, u.searchParams.get('symbol') === 'BTCUSDT' ? 80000 : 2800));
        }
        return Response.json([
          { symbol: 'BTCUSDT', lastPrice: '95005', bidPrice: '95004', bidQty: '2', askPrice: '95006', askQty: '2', openPrice: '94000', highPrice: '96200', lowPrice: '92900', volume: '25000', weightedAvgPrice: '94700', closeTime: NOW - 300 },
          { symbol: 'ETHUSDT', lastPrice: '3200.5', bidPrice: '3200', bidQty: '10', askPrice: '3201', askQty: '10', openPrice: '3100', highPrice: '3255', lowPrice: '3050', volume: '90000', weightedAvgPrice: '3155', closeTime: NOW - 300 },
        ]);
      }
      return new Response('missing', { status: 404 });
    },
  });

  assert.equal(LIVE_CRYPTO_CATALOG.length, 15);
  assert.equal(provider.cryptoCatalog().pairs.length, 15);
  assert.equal(cryptoInstrument('btc-usd').id, 'CRYPTO:BTC-USD:USD');
  assert.throws(() => cryptoInstrument('NOT-A-PAIR'), { code: 'UNSUPPORTED_INSTRUMENT' });

  const batch = await provider.cryptoQuotesBatch({ pairs: ['BTC-USD', 'ETH-USD'] });
  assert.equal(batch.availableCount, 2);
  assert.equal(seen.kraken, 1); // Single Kraken batch call!
  assert.equal(seen.binance, 1); // Single Binance batch call!
  assert.equal(batch.quotes[0].venueCount, 3);

  // Candle failover: Coinbase 503 -> Kraken error -> Binance.vision succeeds!
  const candles = await provider.cryptoCandles({ pair: 'ETH-USD', interval: '1d', limit: 50 });
  assert.equal(candles.venue, 'binance');
  assert.equal(candles.bars.length, 50);

  // Analytics uses 365-day annualization for daily crypto bars!
  const analytics = await provider.cryptoAnalytics({ pair: 'ETH-USD', interval: '1d', benchmarkPair: 'BTC-USD' });
  assert.equal(analytics.periodsPerYear, 365);
  assert.equal(analytics.benchmarkPair, 'BTC-USD');
  assert.ok(analytics.indicators.rsi14 !== null);
  assert.ok(analytics.risk.sharpeRatio !== null);
});

test('cryptoStreamSource + issueCryptoStreamGrant + quote-server deliver 24/7 composite crypto ticks over WebSocket', { timeout: 6500 }, async t => {
  MockSocket.instances = [];
  const secret = randomBytes(32).toString('base64url');
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const wsUrl = `ws://127.0.0.1:${server.address().port}/v1/quotes`;
  let now = Date.parse('2026-12-12T12:00:00Z'); // Saturday — US equities closed, crypto open 24/7!

  const env = {
    PRODUCT_DATA_ENGINE: 'nortivo',
    TERMINAL_LOCAL: 'true',
    PRODUCT_CRYPTO_STREAM: 'true',
    PRODUCT_QUOTE_STREAM_URL: wsUrl,
    PRODUCT_QUOTE_STREAM_SECRET: secret,
  };
  const hub = attachQuoteServer(server, { env, origin, clock: () => now, Socket: MockSocket, intervalMs: 50 });
  t.after(() => { hub.shutdown(); server.close(); });

  const ctx = {
    env, origin, now, sessionHash: randomUUID(),
    user: { id: randomUUID(), session_expires_at: now + 300_000 },
    account: {}, entitlements: { tier: 'pro', paidUntil: now + 300_000 },
    rate: async () => {},
  };
  const grant = await issueCryptoStreamGrant(ctx, { pair: 'BTC-USD', watchPairs: ['ETH-USD'] });
  const verified = verifyStreamGrant(grant.ticket, secret, origin, now);
  assert.equal(verified.feed, 'nortivo_crypto');
  assert.equal(verified.id, 'CRYPTO:BTC-USD:USD');
  assert.equal(verified.watch[0].id, 'CRYPTO:ETH-USD:USD');

  const client = new WebSocket(wsUrl, { origin });
  await once(client, 'open');
  const readyP = once(client, 'message');
  client.send(JSON.stringify({ type: 'authorize', ticket: grant.ticket }));
  assert.equal(JSON.parse((await readyP)[0]).type, 'ready');

  // Wait briefly for hub tick to initialize the 3 exchange mock sockets.
  await new Promise(r => setTimeout(r, 80));
  assert.equal(MockSocket.instances.length, 3);
  const cb = MockSocket.instances.find(s => s.url.includes('coinbase'));
  const kr = MockSocket.instances.find(s => s.url.includes('kraken'));
  const bn = MockSocket.instances.find(s => s.url.includes('binance'));
  cb.open(); kr.open(); bn.open();

  const received = [];
  const gotTwoVenues = new Promise(resolve => {
    client.on('message', raw => {
      const msg = JSON.parse(raw);
      if (msg.type === 'quote' && msg.quote.instrumentId === 'CRYPTO:BTC-USD:USD') {
        received.push(msg.quote);
        if (msg.quote.venueCount >= 2) resolve(msg.quote);
      }
    });
  });

  cb.pushJson({ type: 'ticker', product_id: 'BTC-USD', price: '95000.00', best_bid: '94995', best_bid_size: '1', best_ask: '95005', best_ask_size: '2', last_size: '0.1', time: new Date(now).toISOString() });
  kr.pushJson({ channel: 'ticker', data: [{ symbol: 'BTC/USD', last: 95004, bid: 94999, bid_qty: 2, ask: 95006, ask_qty: 1, high: 96000, low: 93000, volume: 1200, vwap: 94500 }] });
  bn.pushJson({ data: { e: '24hrMiniTicker', s: 'BTCUSDT', c: '95002', o: '94000', h: '96100', l: '93100', v: '9000', E: now } });

  const q = await gotTwoVenues;
  assert.equal(q.marketOpen, true); // 24/7 even on Saturday!
  assert.equal(q.assetClass, 'crypto');
  assert.equal(q.freshness, 'current');
  assert.equal(q.executionEligible, false);
  assert.ok(q.formingBar && q.formingBar.provisional === true);
  assert.ok(hub.stats().crypto.totalTicks >= 2);

  client.close();
  await once(client, 'close');
});

test('handleIntegrations dispatches product-crypto-live actions and gates without Nortivo Engine', async t => {
  const legacy = await createLocalStore(':memory:');
  t.after(() => legacy.close());
  const engineProviders = createDataProviders({ PRODUCT_DATA_ENGINE: 'nortivo' }, async url => {
    const u = new URL(String(url));
    if (u.hostname.includes('coinbase')) return Response.json({ price: '100', bid: '99', ask: '101', volume: '10', time: new Date(NOW).toISOString() });
    if (u.hostname.includes('kraken')) return Response.json({ error: [], result: { SOLUSD: { c: ['100.5'], b: ['99.5', '1', '2'], a: ['101', '1', '2'], o: '95', h: ['102', '102'], l: ['94', '94'], v: ['1', '100'], p: ['98', '98'] } } });
    return Response.json({ symbol: 'SOLUSDT', lastPrice: '100.2', bidPrice: '99.8', bidQty: '3', askPrice: '100.6', askQty: '3', openPrice: '95', highPrice: '102', lowPrice: '94', volume: '500', weightedAvgPrice: '98.5', closeTime: NOW });
  }, legacy.product, () => NOW);
  const ctx = {
    env: { PRODUCT_DATA_ENGINE: 'nortivo' }, store: legacy.product, now: NOW, clock: () => NOW,
    user: { id: randomUUID() }, account: {}, entitlements: { tier: 'pro' },
    providers: engineProviders, requireFeature: async () => {},
  };
  const cat = await handleIntegrations(ctx, 'product-crypto-live', { operation: 'catalog' });
  assert.equal(cat.pairs.length, 15);
  const q = await handleIntegrations(ctx, 'product-crypto-live', { operation: 'quote', pair: 'SOL-USD' });
  assert.equal(q.venueCount, 3);

  const legacyProviders = createDataProviders({}, fetch, legacy.product, () => NOW);
  await assert.rejects(
    () => handleIntegrations({ ...ctx, env: {}, providers: legacyProviders }, 'product-crypto-live', { operation: 'catalog' }),
    { code: 'INTEGRATION_NOT_CONFIGURED' },
  );
});

test('cryptoStreamSource shuts down all sockets cleanly when unsubscribed', () => {
  MockSocket.instances = [];
  const src = cryptoStreamSource({ publish: () => {}, status: () => {}, Socket: MockSocket, clock: () => NOW });
  src.sync([{ id: 'CRYPTO:BTC-USD:USD' }]);
  assert.equal(MockSocket.instances.length, 3);
  src.sync([]);
  assert.ok(MockSocket.instances.every(s => s.terminated));
  assert.equal(src.stats().activePairs, 0);
  src.close();
});

function yahooIntraday(price = 150.5) {
  const start = Date.parse('2026-12-10T14:30:00Z');
  const timestamp = Array.from({ length: 18 }, (_, i) => Math.floor((start + i * 300_000) / 1000));
  const open = timestamp.map((_, i) => 150 + i * 0.1);
  const close = timestamp.map((_, i) => 150.2 + i * 0.1);
  return {
    chart: { error: null, result: [{
      meta: { currency: 'USD', symbol: 'AAPL', exchangeName: 'NMS', regularMarketPrice: price,
        regularMarketTime: Math.floor((NOW - 2000) / 1000), regularMarketPreviousClose: 149 },
      timestamp,
      indicators: { quote: [{ open, high: open.map(v => v + 0.5), low: open.map(v => v - 0.3), close, volume: timestamp.map(() => 25_000) }] },
    }] },
  };
}
function liveFetcher({ tencent }) {
  return async url => {
    const u = new URL(String(url));
    if (u.hostname === 'query1.finance.yahoo.com') return Response.json(yahooIntraday());
    if (u.hostname === 'qt.gtimg.cn') return tencent();
    return new Response('missing', { status: 404 });
  };
}

test('hybrid upstream merges Tencent L1 onto Yahoo bars, prefers the fresher print, and never trips the Tencent breaker', async () => {
  const env = { PRODUCT_DATA_ENGINE: 'nortivo', PRODUCT_TEST_MODE: 'true', NORTIVO_ENGINE_UPSTREAM: 'hybrid' };
  const good = createNortivoEngineProviders(env, liveFetcher({ tencent: () => new Response(makeTencentLine('AAPL')) }), undefined, () => NOW);
  const out = await good.quotes({ instrumentId: 'XNAS:AAPL:USD', resolution: '5min' });
  assert.equal(out.quote.price, '337.76');
  assert.equal(out.quote.bid, '338.5');
  assert.equal(out.quote.ask, '338.75');
  assert.equal(out.quote.vwap, '336.57');
  assert.equal(out.quote.upstreamSource, 'Yahoo + Tencent L1');
  assert.ok(out.bars.length > 0);

  const bad = createNortivoEngineProviders(env, liveFetcher({ tencent: () => new Response('down', { status: 503 }) }), undefined, () => NOW);
  for (let i = 0; i < 4; i++) {
    const q = await bad.quotes({ instrumentId: 'XNAS:AAPL:USD', resolution: '5min' });
    assert.equal(q.quote.price, '150.5');
  }
  const t = bad.engineStats().upstreams.tencent;
  assert.ok(!t || t.circuitState === 'closed');
});

test('tencent upstream is Tencent-primary with Yahoo bars and falls back to Yahoo when Tencent misses the ticker', async () => {
  const env = { PRODUCT_DATA_ENGINE: 'nortivo', PRODUCT_TEST_MODE: 'true', NORTIVO_ENGINE_UPSTREAM: 'tencent' };
  const primary = createNortivoEngineProviders(env, liveFetcher({ tencent: () => new Response(makeTencentLine('AAPL')) }), undefined, () => NOW);
  const out = await primary.quotes({ instrumentId: 'XNAS:AAPL:USD', resolution: '5min' });
  assert.equal(out.quote.upstreamSource, 'Tencent Market Quote');
  assert.equal(out.quote.price, '337.76');
  assert.equal(out.quote.bid, '338.5');
  assert.equal(out.quote.spreadBps, 7.38);
  assert.ok(out.bars.length > 0);

  const miss = createNortivoEngineProviders(env, liveFetcher({ tencent: () => new Response('v_pv_none_match="1";') }), undefined, () => NOW);
  const fallback = await miss.quotes({ instrumentId: 'XNAS:AAPL:USD', resolution: '5min' });
  assert.equal(fallback.quote.price, '150.5');
  assert.ok(fallback.bars.length > 0);
});

test('Yahoo query1 failure retries on query2, and a transient outage reuses the last good quote for under 15 seconds only', async () => {
  const env = { PRODUCT_DATA_ENGINE: 'nortivo', PRODUCT_TEST_MODE: 'true' };
  const hosts = [];
  const fetcher = async url => {
    const u = new URL(String(url));
    hosts.push(u.hostname);
    if (u.hostname === 'query1.finance.yahoo.com') return new Response('busy', { status: 503 });
    if (u.hostname === 'query2.finance.yahoo.com') return Response.json(yahooIntraday());
    return new Response('down', { status: 503 });
  };
  const failover = createNortivoEngineProviders(env, fetcher, undefined, () => NOW);
  const viaSecond = await failover.quotes({ instrumentId: 'XNAS:AAPL:USD' });
  assert.equal(viaSecond.quote.price, '150.5');
  assert.deepEqual(hosts.slice(0, 2), ['query1.finance.yahoo.com', 'query2.finance.yahoo.com']);

  let now = NOW, healthy = true;
  const flaky = createNortivoEngineProviders(env, async url => {
    const u = new URL(String(url));
    if (!healthy) return new Response('down', { status: 503 });
    if (u.hostname.startsWith('query')) return Response.json(yahooIntraday());
    return new Response('missing', { status: 404 });
  }, undefined, () => now);
  const good = await flaky.quotes({ instrumentId: 'XNAS:AAPL:USD' });
  assert.equal(good.transientFallback, undefined);
  healthy = false;
  now = NOW + 10_000;                       // new cache bucket, last good print is 10 s old
  const shielded = await flaky.quotes({ instrumentId: 'XNAS:AAPL:USD' });
  assert.equal(shielded.transientFallback, true);
  assert.equal(shielded.quote.price, good.quote.price);
  now = NOW + 20_000;                       // the saved observation is now too old to reuse
  await assert.rejects(() => flaky.quotes({ instrumentId: 'XNAS:AAPL:USD' }));
});

test('product-quotes prices a whole watchlist with one Tencent request in hybrid mode', async t => {
  const legacy = await createLocalStore(':memory:');
  t.after(() => legacy.close());
  const calls = { tencent: 0, yahoo: 0 };
  const env = { PRODUCT_DATA_ENGINE: 'nortivo', PRODUCT_TEST_MODE: 'true', NORTIVO_ENGINE_UPSTREAM: 'hybrid' };
  const fetcher = async url => {
    const u = new URL(String(url));
    if (u.hostname === 'qt.gtimg.cn') { calls.tencent++; return new Response(makeTencentLine('AAPL') + makeTencentLine('MSFT', { price: '420.10' })); }
    if (u.hostname.startsWith('query')) { calls.yahoo++; return Response.json(yahooIntraday()); }
    return new Response('missing', { status: 404 });
  };
  const providers = createDataProviders(env, fetcher, legacy.product, () => NOW);
  const ctx = { env, store: legacy.product, now: NOW, clock: () => NOW, user: { id: randomUUID() }, account: {},
    entitlements: { tier: 'pro' }, providers, requireFeature: async () => {} };
  const out = await handleIntegrations(ctx, 'product-quotes', null, { instrumentIds: 'XNAS:AAPL:USD,XNAS:MSFT:USD' });
  assert.equal(out.quotes.length, 2);
  assert.equal(calls.tencent, 1);
  assert.equal(calls.yahoo, 0);
  assert.ok(out.quotes.every(item => item.quote.bid && item.quote.ask));
  await assert.rejects(() => handleIntegrations(ctx, 'product-quotes', null, { instrumentIds: 'XNAS:AAPL:USD,NOPE' }), { code: 'UNSUPPORTED_INSTRUMENT' });
});

test('owner accounts use Nortivo\'s Engine instead of the legacy IEX adapter when PRODUCT_DATA_ENGINE=nortivo', async t => {
  const legacy = await createLocalStore(':memory:');
  t.after(() => legacy.close());
  const creds = { APCA_API_KEY_ID: 'fixture-key-id', APCA_API_SECRET_KEY: 'fixture-secret-key' };
  const account = { emailVerified: true, access: createOwnerGrant(NOW) };
  const user = { id: randomUUID(), kind: 'user' };
  const engineEnv = { PRODUCT_DATA_ENGINE: 'nortivo', PRODUCT_OWNER_MARKET_PROVIDER: 'nortivo', ...creds };
  const engineCtx = { env: engineEnv, store: legacy.product, now: NOW, clock: () => NOW, user, account, entitlements: { tier: 'pro' } };
  assert.equal(usesOwnerMarket(engineCtx), false);
  const bare = { PRODUCT_DATA_ENGINE: 'nortivo', ...creds };
  assert.equal(loadOwnerMarketEnvironment(bare), bare);
  assert.equal(bare.PRODUCT_OWNER_MARKET_PROVIDER, undefined);
  const readiness = await getIntegrationReadiness(engineCtx);
  assert.equal(readiness.market.provider, "Nortivo's Engine");
  assert.equal(readiness.market.privateOwnerUse, undefined);
  const legacyCtx = { ...engineCtx, env: { PRODUCT_OWNER_MARKET_PROVIDER: 'nortivo', ...creds } };
  assert.equal(usesOwnerMarket(legacyCtx), true);
});

test('product-crypto routes live crypto reads and persistent paper spot trading with idempotency', async t => {
  const legacy = await createLocalStore(':memory:');
  t.after(() => legacy.close());
  const userId = randomUUID();
  const env = { PRODUCT_DATA_ENGINE: 'nortivo' };
  const fakeProviders = {
    cryptoCatalog: () => ({ count: 15, pairs: ['BTC-USD', 'ETH-USD'] }),
    cryptoQuotes: async ({ pair }) => ({ pair, price: '50000.00', bid: '49990.00', ask: '50010.00', spreadBps: 4, venueCount: 3, source: "Nortivo's Engine (Consolidated Crypto)", asOf: new Date(NOW).toISOString() }),
    cryptoQuotesBatch: async ({ pairs }) => ({ quotes: (pairs || ['BTC-USD']).map(pair => ({ pair, price: '50000.00' })), availableCount: 1 }),
    cryptoCandles: async ({ pair, interval }) => ({ pair, interval, bars: [{ time: new Date(NOW - 60000).toISOString(), open: '49900', high: '50100', low: '49800', close: '50000', volume: '12' }] }),
  };
  const baseCtx = { env, store: legacy.product, now: NOW, clock: () => NOW, user: { id: userId, kind: 'user' }, account: { emailVerified: true }, entitlements: { tier: 'pro' }, providers: fakeProviders, requireFeature: async () => {}, rate: async () => {} };

  const cat = await handleIntegrations({ ...baseCtx, method: 'GET' }, 'product-crypto', null, { operation: 'catalog' });
  assert.equal(cat.count, 15);
  const batch = await handleIntegrations({ ...baseCtx, method: 'GET' }, 'product-crypto', null, { operation: 'batch', pairs: 'BTC-USD,ETH-USD' });
  assert.equal(batch.quotes.length, 2);
  const candles = await handleIntegrations({ ...baseCtx, method: 'GET' }, 'product-crypto', null, { operation: 'candles', pair: 'BTC-USD', interval: '5m' });
  assert.equal(candles.bars.length, 1);

  const initial = await handleIntegrations({ ...baseCtx, method: 'GET' }, 'product-crypto', null, { operation: 'spot_state' });
  assert.equal(initial.mode, 'paper');
  assert.equal(initial.wallet.cashUsd, 100000);
  assert.equal(initial.wallet.positions.length, 0);

  const buyReq = { requestId: 'crypto-buy-001', operation: 'spot_buy', pair: 'BTC-USD', notionalUsd: 5000 };
  const bought = await handleIntegrations({ ...baseCtx, method: 'POST' }, 'product-crypto', buyReq);
  assert.equal(bought.fill.side, 'buy');
  assert.equal(bought.fill.price, 50010);
  assert.equal(bought.fill.feeUsd, 5);
  assert.equal(bought.wallet.cashUsd, 94995);
  assert.equal(bought.wallet.positions.length, 1);
  // Idempotent replay returns exact same result without double-spending
  const replay = await handleIntegrations({ ...baseCtx, method: 'POST' }, 'product-crypto', buyReq);
  assert.equal(replay.wallet.cashUsd, 94995);

  const sold = await handleIntegrations({ ...baseCtx, method: 'POST' }, 'product-crypto', { requestId: 'crypto-sell-001', operation: 'spot_sell', pair: 'BTC-USD', sellAll: true });
  assert.equal(sold.fill.side, 'sell');
  assert.equal(sold.wallet.positions.length, 0);
  assert.ok(sold.wallet.cashUsd > 99900 && sold.wallet.cashUsd < 100000);

  await assert.rejects(() => handleIntegrations({ ...baseCtx, method: 'POST' }, 'product-crypto', { requestId: 'crypto-sell-002', operation: 'spot_sell', pair: 'BTC-USD', sellAll: true }), { code: 'INSUFFICIENT_POSITION' });

  const reset = await handleIntegrations({ ...baseCtx, method: 'POST' }, 'product-crypto', { requestId: 'crypto-reset-001', operation: 'spot_reset' });
  assert.equal(reset.wallet.cashUsd, 100000);
  assert.equal(reset.wallet.fills.length, 0);
});

test('Tencent closing-auction prints settled seconds after 16:00 ET normalize to market_closed with changePercent', async t => {
  const legacy = await createLocalStore(':memory:');
  t.after(() => legacy.close());
  const saturday = Date.parse('2026-12-19T20:00:00Z');
  const env = { PRODUCT_DATA_ENGINE: 'nortivo', PRODUCT_TEST_MODE: 'true', NORTIVO_ENGINE_UPSTREAM: 'hybrid' };
  const fetcher = async url => {
    const u = new URL(String(url));
    if (u.hostname === 'qt.gtimg.cn') {
      return new Response(
        makeTencentLine('NVDA', { price: '141.22', prevClose: '137.77', changePct: '2.50', time: '2026-12-18 16:00:02' }) +
        makeTencentLine('AAPL', { price: '337.76', prevClose: '328.73', changePct: '2.75', time: '2026-12-17 16:00:02' })
      );
    }
    return new Response('missing', { status: 404 });
  };
  const providers = createDataProviders(env, fetcher, legacy.product, () => saturday);
  const batch = await providers.quotesBatch({ instrumentIds: ['XNAS:NVDA:USD', 'XNAS:AAPL:USD'] });
  const nvda = batch.quotes.find(q => q.quote.symbol === 'NVDA').quote;
  const aapl = batch.quotes.find(q => q.quote.symbol === 'AAPL').quote;
  assert.equal(nvda.freshness, 'market_closed');
  assert.equal(nvda.asOf, '2026-12-18T21:00:00.000Z');
  assert.equal(nvda.changePercent, 2.5);
  assert.equal(aapl.freshness, 'stale');
});
