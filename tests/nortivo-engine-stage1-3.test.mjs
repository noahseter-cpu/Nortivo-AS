import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMarketEditionData } from '../netlify/functions/market-edition-data.mjs';
import { closureFromOkx, specsFromInstruments, summarizeLiquidations } from '../netlify/functions/okx-liquidations-cron.mjs';
import { checkNortivoSite } from '../engine/check_nortivo_site.mjs';

const now = Date.parse('2026-12-25T20:00:00Z');
const env = { SECURITY_CORE_RATE_KEY: 'test-nortivo-engine-rate-key-32bytes!' };
const permit = { reserveMarketEditionBudget: async () => ({ allowed: true, retryAfterMs: 0 }) };

function req(path, headers = {}) {
  return { rawUrl: `https://nortivo.no/api/market-edition-data/${path}`, httpMethod: 'GET', headers, clientIp: '192.0.2.9' };
}

test('Yahoo live routes (/spark, /candles, /find, /movers, /headlines) work keyless with CDN caching', async () => {
  const calls = [];
  const fetcher = async url => {
    calls.push(url);
    if (url.includes('/v7/finance/spark')) {
      return Response.json({
        spark: {
          result: [{
            symbol: 'NVDA',
            response: [{
              meta: { regularMarketPrice: 142.5, previousClose: 140.0, regularMarketDayHigh: 143.1, regularMarketDayLow: 139.8, regularMarketTime: 1766692000, regularMarketVolume: 25000000 },
              timestamp: [1766680000, 1766680900],
              indicators: { quote: [{ close: [140.5, 142.5] }] },
            }],
          }],
        },
      });
    }
    if (url.includes('/v8/finance/chart/')) {
      return Response.json({
        chart: {
          result: [{
            meta: { shortName: 'NVIDIA Corp', currency: 'USD', regularMarketTime: 1766692000 },
            timestamp: [1766500000, 1766586400],
            indicators: { quote: [{ open: [139, 140], high: [141, 143], low: [138, 139.5], close: [140, 142.5], volume: [1000, 2000] }] },
          }],
        },
      });
    }
    if (url.includes('/v1/finance/search') && url.includes('newsCount=0')) {
      return Response.json({ quotes: [{ symbol: 'NVDA', shortname: 'NVIDIA Corporation', quoteType: 'EQUITY', exchDisp: 'NASDAQ' }] });
    }
    if (url.includes('/v1/finance/screener/')) {
      return Response.json({ finance: { result: [{ quotes: [{ symbol: 'NVDA', shortName: 'NVIDIA' }] }] } });
    }
    if (url.includes('/v1/finance/search') && url.includes('quotesCount=0')) {
      return Response.json({ news: [{ title: 'Chip demand surges', publisher: 'Reuters', link: 'https://reuters.com/tech', providerPublishTime: 1766690000, relatedTickers: ['NVDA'] }] });
    }
    return new Response(null, { status: 404 });
  };

  const handle = createMarketEditionData({ env, budgetStore: permit, clock: () => now, fetcher });

  const spark = await handle(req('spark?s=NVDA,NVDA'));
  assert.equal(spark.statusCode, 200);
  assert.equal(spark.headers['Netlify-CDN-Cache-Control'], 'public, durable, s-maxage=60');
  assert.equal(JSON.parse(spark.body).q.NVDA.p, 142.5);

  // Second identical spark hits cache
  const sparkHit = await handle(req('spark?s=NVDA'));
  assert.equal(sparkHit.headers['X-Cache'], 'HIT');

  const candles = await handle(req('candles?s=NVDA&tf=1h'));
  assert.equal(candles.statusCode, 200);
  assert.equal(JSON.parse(candles.body).c.length, 2);

  const find = await handle(req('find?q=nvidia'));
  assert.equal(find.statusCode, 200);
  assert.equal(JSON.parse(find.body).results[0].s, 'NVDA');

  const movers = await handle(req('movers'));
  assert.equal(movers.statusCode, 200);
  assert.equal(JSON.parse(movers.body).gain[0].s, 'NVDA');

  const headlines = await handle(req('headlines?s=NVDA'));
  assert.equal(headlines.statusCode, 200);
  assert.equal(JSON.parse(headlines.body).items[0].t, 'Chip demand surges');

  // Bad inputs rejected cleanly before fetching
  assert.equal((await handle(req('spark?s='))).statusCode, 400);
  assert.equal((await handle(req('candles?s=NVDA&tf=bad'))).statusCode, 400);
  assert.equal((await handle(req('spark?s=NVDA', { origin: 'https://evil.example' }))).statusCode, 403);
});

test('OKX liquidations parser detects cascades and aggregates 1h-24h windows without Cloudflare', () => {
  const specs = specsFromInstruments([{ instId: 'BTC-USDT-SWAP', ctType: 'linear', ctVal: '0.01', ctMult: '1' }]);
  const c1 = closureFromOkx('BTC-USDT-SWAP', { sz: '1500', bkPx: '90000', ts: String(now - 5000), posSide: 'long' }, specs);
  assert.equal(c1.coin, 'BTC');
  assert.equal(c1.side, 'L');
  assert.equal(c1.v, 1350000);
  const summary = summarizeLiquidations([c1], now);
  assert.equal(summary.windows['1h'][0].c, 'BTC');
  assert.equal(summary.cascades.length, 1);
  assert.equal(summary.cascades[0].src, 'OKX');
});

test('Nortivo site content integrity gate passes with zero Andra branding or stray horse asset', async () => {
  const res = await checkNortivoSite();
  assert.equal(res.ok, true, res.errors.join('\n'));
  assert.equal(res.hfModules, 8);
});
