import assert from 'node:assert/strict';
import { test } from 'node:test';
import marketEditionData, { config, createMarketEditionData } from '../netlify/functions/market-edition-data.mjs';
import { previewPublicData } from '../scripts/preview-public-data.mjs';

const time = Date.parse('2026-12-02T10:15:00Z');
const origin = 'https://nortivo.no';
const endpoint = '/api/market-edition-data/';
const env = {
  SECURITY_CORE_RATE_KEY: 'local-market-edition-test-key-only',
  NORTIVO_PUBLIC_QUOTE_PROVIDER: 'finnhub',
  NORTIVO_PUBLIC_FINNHUB_API_KEY: 'mock-public-finnhub',
  NORTIVO_PUBLIC_FMP_API_KEY: 'mock-public-fmp',
};
const allowed = { allowed: true, retryAfterMs: 0 };
const permitBudget = { reserveMarketEditionBudget: async () => allowed };

function event(path, { site = origin, method = 'GET', headers = {}, clientIp = '192.0.2.1' } = {}) {
  return { rawUrl: site + endpoint + path, httpMethod: method, headers, clientIp };
}

const json = response => JSON.parse(response.body);

test('registers explicit Netlify routes and rejects unsupported inputs before fetching', async () => {
  assert.equal(config.path, endpoint + ':route');
  assert.deepEqual(config.rateLimit, { windowLimit: 90, windowSize: 60, aggregateBy: ['ip', 'domain'] });
  let reads = 0;
  const handle = createMarketEditionData({ env, fetcher: async () => { reads++; } });
  for (const query of ['quote?', 'quote?t=AAPL&t=MSFT', 'quote?t=AAPL&proxy=example.com', 'quote?t=../../AAPL',
    'search?q=', 'search?q=%3Cb%3E', 'search?q=' + 'x'.repeat(61)]) {
    const response = await handle(event(query));
    assert.equal(response.statusCode, 400, query);
    assert.equal(json(response).error.code, 'bad_request');
  }
  assert.equal((await handle(event('unknown?t=AAPL'))).statusCode, 404);
  assert.equal((await handle(event('quote?t=AAPL', { site: 'https://invest.nortivo.no' }))).statusCode, 404);
  assert.equal((await handle(event('quote?t=AAPL', { method: 'POST' }))).statusCode, 405);
  const modern = await marketEditionData(new Request(origin + endpoint + 'search?q='));
  assert.equal(modern.status, 400);
  assert.equal((await modern.json()).error.code, 'bad_request');
  assert.equal(reads, 0);
});

test('allows only the document origin, and local preview skips credentialed requests', async () => {
  const fetcher = () => assert.fail('blocked requests must not call the providers');
  const handle = createMarketEditionData({ env, fetcher, clock: () => time });
  assert.equal((await handle(event('quote?t=AAPL', { headers: { origin: 'https://andramarkets.com' } }))).statusCode, 403);
  assert.equal((await handle(event('quote?t=AAPL', { headers: { 'sec-fetch-site': 'cross-site' } }))).statusCode, 403);
  const preflight = await handle(event('quote?t=AAPL', { method: 'OPTIONS', headers: { origin } }));
  assert.equal(preflight.statusCode, 204);
  assert.equal(preflight.headers['Access-Control-Allow-Origin'], origin);
  assert.equal(preflight.body, '');

  const local = 'http://nortivo.localhost:4786';
  const preview = createMarketEditionData({ env, fetcher, previewOrigin: local, clock: () => time });
  const disabled = await preview(event('quote?t=AAPL', { site: local }));
  assert.equal(disabled.statusCode, 503);
  assert.equal(json(disabled).error.code, 'config');
  assert.equal(disabled.headers['Cache-Control'], 'private, no-store');
  assert.throws(() => createMarketEditionData({ previewOrigin: 'http://example.com:4786' }), /restricted/);
  const ownerOnly = createMarketEditionData({
    env: { NORTIVO_PUBLIC_QUOTE_PROVIDER: 'finnhub', FINNHUB_API_KEY: 'requires-public-specific-key' }, fetcher,
  });
  assert.equal(json(await ownerOnly(event('quote?t=AAPL'))).error.code, 'config');
});

function tencentRecord(symbol, { time = '2026-12-01 16:00:01', price = '345.87', change = '-0.98' } = {}) {
  const values = Array(35).fill('');
  Object.assign(values, { 2: symbol + '.OQ', 3: price, 4: '346.85', 30: time, 31: change, 32: '-0.28' });
  return 'v_us' + symbol + '="' + values.join('~') + '";';
}

test('opt-in public preview retains Friday quotes over the weekend and keeps provider reads local to the approved origin', async () => {
  const site = 'http://nortivo.localhost:4786';
  const clock = () => Date.parse('2026-12-12T12:00:00Z');
  const requests = [];
  const { previewFeeds } = previewPublicData({ clock, fetcher: async url => {
    requests.push(url);
    return new Response(tencentRecord('AAPL', { time: '2026-12-11 16:00:02' }));
  } });
  const handle = createMarketEditionData({ env: {}, clock, previewOrigin: site, previewFeeds });
  assert.equal((await handle(event('tape'))).statusCode, 404);
  assert.equal((await handle(event('quote?t=AAPL', { site, headers: { origin } }))).statusCode, 403);
  const result = json(await handle(event('tape', { site })));
  assert.equal(result.fixture, undefined);
  assert.equal(result.quotes[0].source, 'Tencent');
  assert.equal(result.quotes[0].time, Date.parse('2026-12-11T21:00:02Z') / 1000);
  assert.equal(result.quotes[0].asOf, '2026-12-12T12:00:00.000Z');
  assert.equal(requests.length, 1);
  assert.equal(new URL(requests[0]).hostname, 'qt.gtimg.cn');
});

test('shares one budgeted tape batch, preserving each provider timestamp and caching only the fresh result', async () => {
  const symbols = ['SPY', 'QQQ', 'NVDA', 'AAPL', 'MSFT', 'GOOGL', 'AMZN', 'META', 'TSLA'];
  let now = time, available = true;
  const calls = [];
  const handle = createMarketEditionData({
    env: { SECURITY_CORE_RATE_KEY: env.SECURITY_CORE_RATE_KEY }, clock: () => now,
    budgetStore: { reserveMarketEditionBudget: async route => { calls.push(route); return allowed; } },
    fetcher: async address => {
      calls.push(address);
      return available ? new Response(symbols.filter(symbol => symbol !== 'META').map(symbol => tencentRecord(symbol)).join(''))
        : new Response(null, { status: 502 });
    },
  });
  const tape = event('tape');
  const [miss, concurrent] = await Promise.all([handle(tape), handle(tape)]);
  assert.equal(miss.statusCode, 200);
  assert.deepEqual(miss, concurrent);
  assert.deepEqual(calls, ['quote', 'https://qt.gtimg.cn/q=' + symbols.map(symbol => 'us' + symbol).join(',')]);
  assert.equal(miss.headers['Cache-Control'], 'public, max-age=120, s-maxage=120');
  assert.equal(miss.headers['Netlify-CDN-Cache-Control'], 'public, durable, s-maxage=120');
  const { quotes } = json(miss);
  assert.deepEqual(quotes.map(quote => quote.t), symbols.filter(symbol => symbol !== 'META'));
  assert.deepEqual(quotes[0], {
    t: 'SPY', price: 345.87, changePct: -0.28, time: Date.parse('2026-12-01T21:00:01Z') / 1000,
    asOf: new Date(time).toISOString(), source: 'Tencent', currency: 'USD',
  });
  now += 40_000;
  const hit = await handle(tape);
  assert.equal(hit.headers['X-Cache'], 'HIT');
  assert.equal(hit.headers['Netlify-CDN-Cache-Control'], 'public, durable, s-maxage=80');
  assert.equal(calls.length, 2);
  available = false;
  now += 80_000;
  const stale = await handle(tape);
  assert.deepEqual(json(stale), { quotes, stale: true });
  assert.equal(stale.headers['Cache-Control'], 'private, no-store');
  assert.equal(stale.headers['Netlify-CDN-Cache-Control'], undefined);
  now += 120_000;
  const expired = await handle(tape);
  assert.equal(expired.statusCode, 502);
  assert.equal(expired.headers['Cache-Control'], 'private, no-store');
  assert.equal(expired.headers['Netlify-CDN-Cache-Control'], undefined);
});

test('limits the tape to same-origin company GETs without query parameters and labels local fixture responses', async () => {
  const fetcher = () => assert.fail('unsupported tape requests must not call the providers');
  const budgetStore = { reserveMarketEditionBudget: () => assert.fail('unsupported tape requests must not spend budget') };
  const quotes = [{
    t: 'SPY', price: 600, changePct: 0.4, time: time / 1000 - 60, asOf: new Date(time).toISOString(),
    source: 'Local preview', currency: 'USD',
  }];
  const handle = createMarketEditionData({ env, fetcher, budgetStore, previewTape: quotes });
  assert.equal((await handle(event('tape?t=SPY'))).statusCode, 400);
  assert.equal((await handle(event('tape/'))).statusCode, 404);
  for (const site of ['https://invest.nortivo.no', 'https://korvnt.no']) {
    assert.equal((await handle(event('tape', { site }))).statusCode, 404);
  }
  assert.equal((await handle(event('tape', { headers: { origin: 'https://invest.nortivo.no' } }))).statusCode, 403);
  assert.equal((await handle(event('tape', { headers: { 'sec-fetch-site': 'same-site' } }))).statusCode, 403);
  for (const method of ['POST', 'OPTIONS']) {
    const denied = await handle(event('tape', { method, headers: { origin } }));
    assert.equal(denied.statusCode, 405);
    assert.equal(denied.headers.Allow, 'GET');
  }
  const configured = await handle(event('tape'));
  assert.equal(configured.statusCode, 503);
  assert.equal(configured.headers['Cache-Control'], 'private, no-store');
  assert.equal(configured.headers['Netlify-CDN-Cache-Control'], undefined);

  const previewOrigin = 'http://nortivo.localhost:4786';
  const preview = createMarketEditionData({ env, fetcher, budgetStore, previewOrigin, previewTape: quotes });
  const response = await preview(event('tape', { site: previewOrigin }));
  assert.equal(response.statusCode, 200);
  assert.deepEqual(json(response), { quotes, fixture: true });
  assert.equal(response.headers['Cache-Control'], 'private, no-store');
  assert.equal(response.headers['Netlify-CDN-Cache-Control'], undefined);
  assert.equal((await preview(event('tape'))).statusCode, 404);
});

test('public company quotes default to the handover Tencent feed without an API key', async () => {
  const calls = [];
  const handle = createMarketEditionData({
    env: { SECURITY_CORE_RATE_KEY: env.SECURITY_CORE_RATE_KEY }, clock: () => time,
    budgetStore: { reserveMarketEditionBudget: async route => { calls.push(route); return allowed; } },
    fetcher: async (address, options) => {
      calls.push(address);
      assert.equal(options.headers.Referer, 'https://finance.qq.com/');
      assert.equal(options.redirect, 'error');
      return new Response(tencentRecord('BRK.B'));
    },
  });
  const result = await handle(event('quote?t=brk-b'));
  assert.equal(result.statusCode, 200);
  assert.deepEqual(json(result), {
    t: 'BRK-B', price: 345.87, change: -0.98, changePct: -0.28, prevClose: 346.85,
    time: Date.parse('2026-12-01T21:00:01Z') / 1000, asOf: new Date(time).toISOString(),
    source: 'Tencent', currency: 'USD',
  });
  assert.equal((await handle(event('quote?t=BRK-B'))).headers['X-Cache'], 'HIT');
  assert.deepEqual(calls, ['quote', 'https://qt.gtimg.cn/q=usBRK.B']);
});

test('Tencent quotes respect the durable budget and preserve the source observation time across daylight saving', async () => {
  const now = Date.parse('2026-06-12T20:01:00Z');
  let blocked = true, upstreamReads = 0;
  const handle = createMarketEditionData({
    env: { SECURITY_CORE_RATE_KEY: env.SECURITY_CORE_RATE_KEY }, clock: () => now,
    budgetStore: { reserveMarketEditionBudget: async () => blocked ? { allowed: false, retryAfterMs: 3000 } : allowed },
    fetcher: async () => {
      upstreamReads++;
      return new Response(tencentRecord('AAPL', { time: '2026-06-12 16:00:23' }));
    },
  });
  const limited = await handle(event('quote?t=AAPL'));
  assert.equal(limited.statusCode, 429);
  assert.equal(limited.headers['Retry-After'], '3');
  assert.equal(upstreamReads, 0);
  blocked = false;
  const result = await handle(event('quote?t=AAPL'));
  assert.equal(result.statusCode, 200);
  assert.equal(json(result).time, Date.parse('2026-06-12T20:00:23Z') / 1000);
  assert.equal(upstreamReads, 1);
});

test('a dedicated public Finnhub key can recover a Tencent outage with a separately budgeted request', async () => {
  const calls = [];
  const handle = createMarketEditionData({
    env: { ...env, NORTIVO_PUBLIC_QUOTE_PROVIDER: 'tencent' }, clock: () => time,
    budgetStore: { reserveMarketEditionBudget: async route => { calls.push(route); return allowed; } },
    fetcher: async address => {
      const host = new URL(address).hostname;
      calls.push(host);
      if (host === 'qt.gtimg.cn') return new Response(null, { status: 502 });
      return Response.json({ c: 100, pc: 99, d: 1, dp: 1.01, t: time / 1000 - 1 });
    },
  });
  const result = await handle(event('quote?t=AAPL'));
  assert.equal(result.statusCode, 200);
  assert.equal(json(result).price, 100);
  assert.deepEqual(calls, ['quote', 'qt.gtimg.cn', 'quote', 'finnhub.io']);
});

test('retains Finnhub quote, search, news and analyst contracts with normalized timestamps', async () => {
  const observed = Math.floor(time / 1000) - 55;
  const counters = { strongBuy: 3, buy: 4, hold: 2, sell: 1, strongSell: 0 };
  const responses = {
    '/api/v1/quote': { c: 252.25, d: 2.25, dp: 0.9, pc: 250, t: observed },
    '/api/v1/search': { result: [{ symbol: 'AAPL', description: 'Apple Inc.', type: 'Common Stock' }, { symbol: 'FX', description: 'FX', type: 'Currency' }] },
    '/api/v1/company-news': [
      { headline: 'Earnings date set', url: 'https://example.com/market', source: 'Company news', datetime: observed },
      { headline: 'Unusable link', url: 'javascript:bad()', datetime: observed },
    ],
    '/api/v1/stock/recommendation': [{ period: '2026-12-01', ...counters }, { period: '2026-11-01', ...counters }],
  };
  const calls = [];
  const handle = createMarketEditionData({
    env, budgetStore: permitBudget, clock: () => time, fetcher: async (value, options) => {
      const url = new URL(value);
      assert.equal(url.origin, 'https://finnhub.io');
      assert.equal(url.searchParams.get('token'), env.NORTIVO_PUBLIC_FINNHUB_API_KEY);
      assert.equal(options.redirect, 'error');
      calls.push(url);
      return Response.json(responses[url.pathname]);
    },
  });
  const asOf = new Date(time).toISOString();
  const quote = await handle(event('quote?t=aapl'));
  assert.equal(quote.statusCode, 200);
  assert.deepEqual(json(quote), { t: 'AAPL', price: 252.25, change: 2.25, changePct: 0.9, prevClose: 250, time: observed, asOf });
  assert.equal((await handle(event('quote?t=AAPL'))).headers['X-Cache'], 'HIT');
  assert.deepEqual(json(await handle(event('search?q=%20Apple%20'))), { q: 'apple', results: [{ t: 'AAPL', name: 'Apple Inc.' }], asOf });
  assert.deepEqual(json(await handle(event('news?t=AAPL'))), { t: 'AAPL', items: [
    { title: 'Earnings date set', url: 'https://example.com/market', source: 'Company news', time: observed },
  ], asOf });
  assert.deepEqual(json(await handle(event('analysts?t=AAPL'))), { t: 'AAPL', months: responses['/api/v1/stock/recommendation'], asOf });
  assert.equal(calls.length, 4);
  assert.equal(calls[2].searchParams.get('from'), '2026-11-25');
  assert.equal(calls[2].searchParams.get('to'), '2026-12-02');
});

test('joins FMP statements by fiscal dates and keeps bounded, labeled peer rows', async () => {
  const responses = {
    profile: [{ companyName: 'Apple Inc.', exchange: 'NASDAQ', currency: 'USD', marketCap: 2500, website: 'https://www.apple.com', price: 250 }],
    'key-metrics-ttm': [{ freeCashFlowYieldTTM: 0.03, evToEBITDATTM: 15.5 }],
    'ratios-ttm': [{ priceToEarningsRatioTTM: 23.2, dividendYieldTTM: 0.004 }],
    'income-statement': [{ date: '2026-09-30', revenue: 120, operatingIncome: 0 }, { date: '2025-09-30', revenue: 100 }],
    'balance-sheet-statement': [{ date: '2025-09-30', totalDebt: 28, cashAndCashEquivalents: 6 }, { date: '2026-09-30', totalDebt: 32, cashAndCashEquivalents: 9 }],
    'cash-flow-statement': [{ date: '2026-09-30', freeCashFlow: 15, netDividendsPaid: -3 }],
    ratios: [{ date: '2026-09-30', priceToEarningsRatio: 22, priceToFreeCashFlowRatio: 19 }],
    quote: [{ price: 251, yearHigh: 255, yearLow: 190 }],
    'stock-peers': [
      { symbol: 'MSFT', companyName: 'Microsoft Corporation', mktCap: 3000 },
      { symbol: 'MSFT', companyName: 'Duplicate' },
      { symbol: '../unsafe/input', companyName: 'Invalid symbol' },
    ],
  };
  const calls = [];
  const handle = createMarketEditionData({
    env, budgetStore: permitBudget, clock: () => time, fetcher: async value => {
      const url = new URL(value);
      assert.equal(url.origin, 'https://financialmodelingprep.com');
      assert.equal(url.searchParams.get('apikey'), env.NORTIVO_PUBLIC_FMP_API_KEY);
      assert.match(url.searchParams.get('symbol'), /^(?:AAPL|MSFT)$/);
      calls.push(url);
      return Response.json(responses[url.pathname.slice('/stable/'.length)]);
    },
  });
  const fundamentals = json(await handle(event('fundamentals?t=AAPL')));
  assert.deepEqual(fundamentals.years.map(row => [row.end, row.netDebt]), [['2025-09-30', 22], ['2026-09-30', 23]]);
  assert.equal(fundamentals.metrics.evEbitda, 15.5);
  assert.equal(fundamentals.metrics.operatingMargin, 0);
  assert.equal(fundamentals.metrics.fcfYield, 3);
  assert.equal(fundamentals.years.at(-1).pfcf, 19);
  assert.equal(fundamentals.years.at(-1).dividends, -3);
  assert.deepEqual(fundamentals.missing, []);
  assert.ok(calls.some(url => url.searchParams.get('period') === 'annual'));
  const peers = json(await handle(event('peers?t=AAPL')));
  assert.deepEqual(peers.peers.map(row => [row.t, row.name, row.marketCap]), [
    ['AAPL', 'Apple Inc.', 2500], ['MSFT', 'Microsoft Corporation', 3000],
  ]);
});

test('reuses successful responses and only serves marked stale data during a bounded provider outage', async () => {
  let now = time;
  let calls = 0;
  const handle = createMarketEditionData({
    env, budgetStore: permitBudget, clock: () => now, fetcher: async () => {
      calls++;
      return calls === 1 ? Response.json({ c: 251, t: 1760000000 }) : Response.json({ error: 'provider details' }, {
        status: 429, headers: { 'Retry-After': '120' },
      });
    },
  });
  const read = () => handle(event('quote?t=AAPL'));
  const initial = await read();
  now += 50_000;
  assert.equal((await read()).headers['X-Cache'], 'HIT');
  assert.equal(calls, 1);
  now += 20_000;
  const fallback = await read();
  assert.equal(fallback.headers['X-Cache'], 'STALE');
  assert.equal(fallback.headers['Cache-Control'], 'private, no-store');
  assert.deepEqual(json(fallback), { ...json(initial), stale: true });
  now += 60_000;
  const expired = await read();
  assert.equal(expired.statusCode, 429);
  assert.equal(expired.headers['Retry-After'], '60');
  assert.equal(calls, 2);
  assert.equal(json(expired).error.code, 'busy');
  assert.doesNotMatch(expired.body, /provider details|mock-public/);
});

test('cold cache producers reserve a shared budget once and cached reads do not charge it', async () => {
  const reservations = [];
  let providerCalls = 0;
  const budgetStore = {
    async reserveMarketEditionBudget(route, caller) {
      assert.match(caller, /^[a-f0-9]{64}$/);
      reservations.push({ route, caller });
      return reservations.length === 1 ? allowed : { allowed: false, retryAfterMs: 12_500 };
    },
  };
  const makeInstance = () => createMarketEditionData({
    env, budgetStore, clock: () => time,
    fetcher: async () => { providerCalls++; return Response.json({ c: 250 }); },
  });
  const firstInstance = makeInstance();
  const secondInstance = makeInstance();
  const [first, concurrent] = await Promise.all([
    firstInstance(event('quote?t=AAPL')), firstInstance(event('quote?t=aapl')),
  ]);
  assert.equal(first.statusCode, 200);
  assert.equal(concurrent.statusCode, 200);
  assert.equal((await firstInstance(event('quote?t=AAPL'))).headers['X-Cache'], 'HIT');
  assert.equal(reservations.length, 1);

  const blocked = await secondInstance(event('quote?t=AAPL', {
    headers: { 'x-forwarded-for': '198.51.100.40', 'x-nf-client-connection-ip': '198.51.100.41' },
  }));
  assert.equal(blocked.statusCode, 429);
  assert.equal(blocked.headers['Retry-After'], '13');
  assert.equal(blocked.headers['Cache-Control'], 'private, no-store');
  assert.deepEqual(reservations[0], reservations[1]);
  await secondInstance(event('quote?t=AAPL', { clientIp: '192.0.2.2' }));
  assert.notEqual(reservations[0].caller, reservations[2].caller);
  assert.equal(providerCalls, 1);
});

test('reserves the complete expensive route before starting any of its provider requests', async () => {
  const guarded = [];
  const handle = createMarketEditionData({
    env, clock: () => time,
    budgetStore: { async reserveMarketEditionBudget(route) {
      guarded.push(route);
      return { allowed: false, retryAfterMs: 25_000 };
    } },
    fetcher: async () => assert.fail('provider work must not begin when the route reservation is denied'),
  });
  for (const route of ['fundamentals', 'peers']) {
    const response = await handle(event(route + '?t=AAPL'));
    assert.equal(response.statusCode, 429);
    assert.equal(response.headers['Retry-After'], '25');
  }
  assert.deepEqual(guarded, ['fundamentals', 'peers']);

  const peerSymbols = ['MSFT', 'NVDA', 'AMZN', 'META', 'GOOG'];
  let reserved = null;
  let providerCalls = 0;
  const permittedHandle = createMarketEditionData({
    env, clock: () => time,
    budgetStore: { async reserveMarketEditionBudget(route) {
      reserved = route;
      return allowed;
    } },
    fetcher: async value => {
      assert.ok(reserved, 'reservation must precede the provider fetch');
      providerCalls++;
      const { pathname } = new URL(value);
      if (pathname.endsWith('/profile')) return Response.json([{ companyName: 'Fixture company' }]);
      if (pathname.endsWith('/stock-peers')) return Response.json(peerSymbols.map(symbol => ({ symbol })));
      return Response.json([]);
    },
  });
  assert.equal((await permittedHandle(event('fundamentals?t=AAPL'))).statusCode, 200);
  assert.equal(reserved, 'fundamentals');
  assert.equal(providerCalls, 8);
  reserved = null;
  providerCalls = 0;
  assert.equal((await permittedHandle(event('peers?t=AAPL'))).statusCode, 200);
  assert.equal(reserved, 'peers');
  assert.equal(providerCalls, 25);
});

test('budget outages fail closed on uncached data and keep bounded cached responses available', async () => {
  let now = time;
  let calls = 0;
  let budgetAvailable = true;
  const handle = createMarketEditionData({
    env, clock: () => now,
    budgetStore: { async reserveMarketEditionBudget() {
      if (!budgetAvailable) throw new Error('private storage failure');
      return allowed;
    } },
    fetcher: async () => { calls++; return Response.json({ c: 250 }); },
  });
  const missingIp = await handle(event('quote?t=AAPL', { clientIp: null, headers: { 'x-forwarded-for': '192.0.2.1' } }));
  assert.equal(missingIp.statusCode, 503);
  assert.equal(calls, 0);

  const initial = await handle(event('quote?t=AAPL'));
  assert.equal(initial.statusCode, 200);
  budgetAvailable = false;
  assert.equal((await handle(event('quote?t=AAPL'))).headers['X-Cache'], 'HIT');
  now += 61_000;
  const stale = await handle(event('quote?t=AAPL'));
  assert.equal(stale.headers['X-Cache'], 'STALE');
  assert.equal(json(stale).stale, true);
  const miss = await handle(event('quote?t=MSFT'));
  assert.equal(miss.statusCode, 503);
  assert.equal(json(miss).error.code, 'budget_unavailable');
  assert.equal(miss.headers['Retry-After'], '15');
  assert.equal(miss.headers['Cache-Control'], 'private, no-store');
  assert.doesNotMatch(miss.body, /private storage failure|mock-public/);
  assert.equal(calls, 1);
});

function fixedFeed(mock) {
  return createMarketEditionData({
    env, clock: () => time, budgetStore: permitBudget,
    fetcher: async value => {
      const url = new URL(value);
      const payload = mock(url.pathname.split('/').at(-1), url.searchParams.get('symbol'));
      return payload instanceof Response ? payload : Response.json(payload);
    },
  });
}

test('a company cannot inherit a different symbol’s profile or annual statements', async () => {
  const other = fixedFeed(path => path === 'profile' ? [{ symbol: 'MSFT', companyName: 'Microsoft' }] : []);
  assert.equal((await other(event('fundamentals?t=AAPL'))).statusCode, 502);
  const mixed = fixedFeed(path => {
    if (path === 'profile') return [{ symbol: 'AAPL', companyName: 'Apple' }];
    if (path === 'income-statement') return [
      { symbol: 'MSFT', date: '2025-09-30', revenue: 999 },
      { symbol: 'AAPL', date: '2026-09-30', revenue: 42 },
      { symbol: 'AAPL', date: '2027-09-30', revenue: 111 },
    ];
    return [];
  });
  const response = await mixed(event('fundamentals?t=AAPL'));
  assert.equal(response.statusCode, 200);
  assert.deepEqual(json(response).years.map(year => year.revenue), [42]);
});

test('one day of caching cannot mask a peer lookup outage or replace results with blank metrics', async () => {
  let outage = true;
  const handle = fixedFeed(path => {
    if (path === 'stock-peers') return [{ symbol: 'MSFT' }];
    if (outage) return new Response(null, { status: 403 });
    return path === 'profile' ? [{ companyName: 'Recovered', marketCap: 45 }] : [];
  });
  assert.equal((await handle(event('peers?t=AAPL'))).statusCode, 502);
  outage = false;
  const fresh = await handle(event('peers?t=AAPL'));
  assert.equal(fresh.headers['X-Cache'], 'MISS');
  assert.equal(json(fresh).peers[0].marketCap, 45);
});

test('future quotes and millisecond timestamps are never published as epoch seconds', async () => {
  for (const t of [time, time / 1000 + 60]) {
    const result = await fixedFeed(() => ({ c: 245, t }))(event('quote?t=AAPL'));
    assert.equal(result.statusCode, 502);
    assert.equal(result.headers['Cache-Control'], 'private, no-store');
  }
});

test('company analysts, headlines and ticker search stay within the requested identity and time range', async () => {
  const rating = { strongBuy: 5, buy: 2, hold: 1, sell: 0, strongSell: 0 };
  const now = time / 1000;
  const handle = fixedFeed(path => {
    if (path === 'recommendation') return [
      { symbol: 'MSFT', period: '2026-11-01', ...rating },
      { symbol: 'AAPL', period: '2026-12-01', ...rating },
      { symbol: 'AAPL', period: '2027-01-01', ...rating },
    ];
    if (path === 'company-news') return [now - 60, now - 9 * 86400, now + 60, now - 30]
      .map(datetime => ({ headline: 'Filing ' + datetime, datetime, url: 'https://example.test/' }));
    return { result: ['AAPL', 'BAD/SYMBOL'].map(symbol => ({ type: 'Common Stock', symbol, description: 'Company' })) };
  });
  assert.deepEqual(json(await handle(event('analysts?t=AAPL'))).months, [{ period: '2026-12-01', ...rating }]);
  assert.deepEqual(json(await handle(event('news?t=AAPL'))).items.map(item => item.time), [now - 30, now - 60]);
  assert.deepEqual(json(await handle(event('search?q=a'))).results.map(row => row.t), ['AAPL']);
});
