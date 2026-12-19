import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import WebSocket from 'ws';
import { createLocalStore } from '../netlify/terminal/store-local.mjs';
import {
  dataProviderFor, isNortivoEngineCapability, rightsFor, providerEvidenceScope,
  NORTIVO_ENGINE_PROVIDER, NORTIVO_ENGINE_NAME, NORTIVO_ENGINE_URL,
} from '../netlify/product/providers-core.mjs';
import { createDataProviders, QUOTE_CONTRACT, HISTORY_CONTRACT, NEWS_CONTRACT, CALENDAR_CONTRACT } from '../netlify/product/providers-data.mjs';
import {
  searchNortivoCatalog, normalizeYahooQuoteAndBars, normalizeTencentFallbackBars,
  contiguousTrailingDailyBars, parseEcbXmlCrossRates, normalizeNorgesBankFx,
  normalizeNortivoNews, createNortivoEngineProviders,
} from '../netlify/product/nortivo-engine.mjs';
import {
  classifyMacroImportance, parseFomcCalendarHtml, parseTreasuryAuctions,
  parseEcbPolicyCalendarHtml, parseNorgesBankPolicyHtml, fetchNortivoCalendar, enrichCalendarWithMacro,
} from '../netlify/product/nortivo-calendar.mjs';
import {
  parseNyFedRate, parseTreasuryYieldCurveXml, parseBlsMacroBatch,
  parseEcbPolicyRateCsv, parseNorgesBankPolicyRate, fetchNortivoMacroSnapshot,
} from '../netlify/product/nortivo-macro.mjs';
import { computeIndicators, computeRiskAnalytics, crossSourcePriceCheck } from '../netlify/product/nortivo-quant.mjs';
import { getIntegrationReadiness, handleIntegrations } from '../netlify/product/providers.mjs';
import { billingReady } from '../netlify/product/billing.mjs';
import { handleStrategy } from '../netlify/product/execution-strategy.mjs';
import { analyzeStock } from '../netlify/product/stock-analysis.mjs';
import { marketWatch } from '../netlify/product/market-watch.mjs';
import { portfolioSummary } from '../netlify/product/portfolio-service.mjs';
import { createPortfolio, applyPortfolioCommand } from '../netlify/product/portfolio.mjs';
import { issueStreamGrant, streamSettings } from '../netlify/product/stream-grant.mjs';
import { attachQuoteServer } from '../services/terminal-pro/quote-server.mjs';
import { usMarketSession } from '../netlify/research/us-market-session.mjs';

const NOW = Date.parse('2026-12-10T16:00:05Z'); // Regular US market open (11:00:05 EST)
const USER = '11111111-1111-4111-8111-111111111111';
const ENGINE_ENV = {
  PRODUCT_DATA_ENGINE: 'nortivo',
  PRODUCT_TEST_MODE: 'true',
  PRODUCT_ENCRYPTION_KEY: Buffer.alloc(32, 17).toString('base64url'),
  STRIPE_MODE: 'test',
  STRIPE_SECRET_KEY: 'sk_test_fixture',
  STRIPE_WEBHOOK_SECRET: 'fixture',
  STRIPE_PORTAL_CONFIGURATION: 'fixture',
  STRIPE_PRICE_PORTFOLIO_MONTH: 'price_pm',
  STRIPE_PRICE_PORTFOLIO_YEAR: 'price_py',
  STRIPE_PRICE_PRO_MONTH: 'price_tm',
  STRIPE_PRICE_PRO_YEAR: 'price_ty',
  OPENAI_API_KEY: 'fixture',
  ALPACA_OAUTH_CLIENT_ID: 'fixture',
  ALPACA_OAUTH_CLIENT_SECRET: 'fixture',
  ALPACA_OAUTH_REDIRECT_URI: 'https://example.test/',
  PRODUCT_BROKER_TOKEN_KEY: Buffer.alloc(32, 9).toString('base64'),
  PRODUCT_ALPACA_PAPER_COMMERCIAL_APPROVAL: 'true',
  PRODUCT_ALPACA_APPROVAL_REFERENCE: 'test-only',
};

function makeTradingDates(count, endDate = '2026-12-09') {
  const days = [];
  let midday = Date.parse(`${endDate}T17:00:00Z`);
  while (days.length < count) {
    const s = usMarketSession(midday);
    const wd = new Date(midday).getUTCDay();
    if (s.open || (!s.nextOpen && wd !== 0 && wd !== 6)) {
      days.push(new Date(midday).toISOString().slice(0, 10));
    }
    midday -= 86_400_000;
  }
  return days.reverse();
}

function makeYahooDailyPayload(symbol = 'AAPL', exchangeName = 'NMS', count = 80, endDate = '2026-12-09') {
  const days = makeTradingDates(count, endDate);
  const timestamps = days.map(d => Math.floor(Date.parse(`${d}T14:30:00Z`) / 1000));
  const open = days.map((_, i) => 100 + i * 0.5);
  const close = days.map((_, i) => 100.4 + i * 0.5);
  const high = days.map((_, i) => 101 + i * 0.5);
  const low = days.map((_, i) => 99.5 + i * 0.5);
  const volume = days.map((_, i) => 1_000_000 + i * 1000);
  const adjclose = close.map(c => Number((c * 0.99).toFixed(4)));
  return {
    chart: {
      error: null,
      result: [{
        meta: {
          currency: 'USD', symbol, exchangeName, instrumentType: 'EQUITY',
          regularMarketPrice: close.at(-1) + 1.1,
          regularMarketTime: Math.floor((NOW - 2000) / 1000),
          regularMarketPreviousClose: close.at(-1),
          chartPreviousClose: 50, // Deliberately stale multi-year value — must NEVER be used as prevClose!
          dataGranularity: '1d',
        },
        timestamp: timestamps,
        indicators: { quote: [{ open, high, low, close, volume }], adjclose: [{ adjclose }] },
      }],
    },
  };
}

function makeYahooIntradayPayload(symbol = 'AAPL', exchangeName = 'NMS', interval = '5m', barsCount = 18) {
  const start = Date.parse('2026-12-10T14:30:00Z');
  const width = interval === '1m' ? 60_000 : interval === '5m' ? 300_000 : interval === '15m' ? 900_000 : interval === '30m' ? 1_800_000 : 3_600_000;
  const timestamp = Array.from({ length: barsCount }, (_, i) => Math.floor((start + i * width) / 1000));
  const open = timestamp.map((_, i) => 150 + i * 0.1);
  const close = timestamp.map((_, i) => 150.2 + i * 0.1);
  const high = timestamp.map((_, i) => 150.5 + i * 0.1);
  const low = timestamp.map((_, i) => 149.8 + i * 0.1);
  const volume = timestamp.map(() => 25_000);
  return {
    chart: {
      error: null,
      result: [{
        meta: {
          currency: 'USD', symbol, exchangeName, instrumentType: 'EQUITY',
          regularMarketPrice: close.at(-1) + 0.3,
          regularMarketTime: Math.floor((NOW - 2000) / 1000),
          regularMarketPreviousClose: 149.0,
          dataGranularity: interval,
        },
        timestamp,
        indicators: { quote: [{ open, high, low, close, volume }] },
      }],
    },
  };
}

const SAMPLE_RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>Test</title>
<item><title>Apple reports record quarterly revenue</title><link>https://example.com/apple-q4</link><pubDate>${new Date(NOW - 3600_000).toUTCString()}</pubDate><description>Apple beat estimates.</description></item>
<item><title>Apple reports record quarterly revenue</title><link>https://example.com/apple-dup</link><pubDate>${new Date(NOW - 3500_000).toUTCString()}</pubDate></item>
<item><title>Future item must drop</title><link>https://example.com/future</link><pubDate>${new Date(NOW + 86_400_000).toUTCString()}</pubDate></item>
</channel></rss>`;

const SAMPLE_BLS_ICS = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:cpi-2026-12\r\nSUMMARY:Consumer Price Index\r\nDTSTART;TZID=America/New_York:20261211T083000\r\nURL:https://www.bls.gov/cpi/\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
const SAMPLE_BEA_ICS = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:gdp-2026-12\r\nSUMMARY:Gross Domestic Product (Third Estimate), 3rd Quarter 2026\r\nDTSTART;TZID=America/New_York:20261217T083000\r\nURL:https://www.bea.gov/data/gdp/gross-domestic-product\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
const SAMPLE_FOMC_HTML = `<a id="2026">2026 FOMC Meetings</a>
<div class="row fomc-meeting"><div class="fomc-meeting__month"><strong>December</strong></div><div class="fomc-meeting__date">8-9*</div><a href="/newsevents/pressreleases/monetary20261209a.htm">HTML</a></div>
<a id="2027">2027 FOMC Meetings</a>
<div class="row fomc-meeting"><div class="fomc-meeting__month"><strong>April/May</strong></div><div class="fomc-meeting__date">30-1</div></div>`;
const SAMPLE_TREASURY_JSON = {
  data: [
    { record_date: '2026-12-08', security_type: 'Note', security_term: '10-Year', reopening: 'Yes', cusip: '91282CLW9', offering_amt: '39000000000', auction_date: '2026-12-12', issue_date: '2026-12-15' },
    { record_date: '2026-12-08', security_type: 'Bill', security_term: '4-Week', reopening: 'No', cusip: '912797AA1', offering_amt: 'null', auction_date: '2026-12-14', issue_date: '2026-12-17' },
  ],
};
const SAMPLE_ECB_HTML = `<dl>
<dt>16/12/2026</dt><dd>Governing Council of the ECB: monetary policy meeting in Frankfurt (Day 1)</dd>
<dt>17/12/2026</dt><dd>Governing Council of the ECB: monetary policy meeting in Frankfurt (Day 2), followed by press conference</dd>
</dl>`;
const SAMPLE_NORGES_HTML = `<div class="news-hit news-hit--calendar-event"><h3 class="news-hit__title"><a class="news-hit__link" href="/en/news-events/calendar/monetary-policy/2026-12-17/">Monetary policy meeting and rate decision</a></h3><p class="news-hit__tag"><span>Monetary policy</span></p><time dateTime="2026-12-17T10:00:00">17 Dec 2026</time></div>`;

const SAMPLE_ECB_XML = `<gesmes:Envelope><Cube><Cube time="2026-12-10"><Cube currency="USD" rate="1.0500"/><Cube currency="NOK" rate="11.5500"/><Cube currency="GBP" rate="0.8400"/></Cube></Cube></gesmes:Envelope>`;
const SAMPLE_NB_FX = {
  data: {
    dataSets: [{ series: { '0:0:0:0': { observations: { '0': ['11.00'] } }, '0:1:0:0': { observations: { '0': ['11.55'] } } } }],
    structure: {
      dimensions: {
        series: [{}, { values: [{ id: 'USD' }, { id: 'EUR' }] }],
        observation: [{ values: [{ id: '2026-12-10' }] }],
      },
    },
  },
};

function stubEngineFetcher() {
  return async (url) => {
    const u = new URL(String(url));
    if (u.hostname === 'www.sec.gov' && u.pathname.includes('company_tickers_exchange')) {
      return Response.json({ data: [[320193, 'Apple Inc.', 'AAPL', 'Nasdaq'], [789019, 'Microsoft Corp', 'MSFT', 'Nasdaq'], [1045810, 'NVIDIA CORP', 'NVDA', 'Nasdaq'], [999999, 'OTC Corp', 'OTCX', 'OTC']] });
    }
    if (u.hostname === 'data.sec.gov' && u.pathname.includes('CIK0000320193')) {
      return Response.json({ filings: { recent: { form: ['8-K'], accessionNumber: ['0000320193-26-000100'], filingDate: ['2026-12-09'], acceptanceDateTime: ['2026-12-09T21:30:00.000Z'], primaryDocument: ['aapl-8k.htm'], items: ['2.02'], primaryDocDescription: ['8-K'] } } });
    }
    if (u.hostname === 'query1.finance.yahoo.com') {
      const sym = decodeURIComponent(u.pathname.split('/').at(-1));
      if (sym.endsWith('=X')) {
        const pair = sym.replace('=X', '');
        const rates = { USDNOK: 10.95, EURNOK: 11.52, GBPUSD: 1.26 };
        if (rates[pair]) {
          return Response.json({ chart: { result: [{ meta: { regularMarketPrice: rates[pair], regularMarketTime: Math.floor((NOW - 3000) / 1000) } }] } });
        }
        return new Response('not found', { status: 404 });
      }
      const interval = u.searchParams.get('interval');
      const venue = sym === 'SPY' ? 'PCX' : 'NMS';
      if (interval === '1d') return Response.json(makeYahooDailyPayload(sym, venue, 80));
      return Response.json(makeYahooIntradayPayload(sym, venue, interval, 18));
    }
    if (u.hostname === 'feeds.finance.yahoo.com') {
      return new Response(SAMPLE_RSS, { headers: { 'Content-Type': 'application/rss+xml' } });
    }
    if (u.hostname === 'www.federalreserve.gov' && u.pathname.includes('press_all')) {
      return new Response(SAMPLE_RSS, { headers: { 'Content-Type': 'application/rss+xml' } });
    }
    if (u.hostname === 'www.bls.gov') return new Response(SAMPLE_BLS_ICS, { headers: { 'Content-Type': 'text/calendar' } });
    if (u.hostname === 'www.bea.gov') return new Response(SAMPLE_BEA_ICS, { headers: { 'Content-Type': 'text/calendar' } });
    if (u.hostname === 'www.federalreserve.gov' && u.pathname.includes('fomccalendars')) return new Response(SAMPLE_FOMC_HTML, { headers: { 'Content-Type': 'text/html' } });
    if (u.hostname === 'api.fiscaldata.treasury.gov') return Response.json(SAMPLE_TREASURY_JSON);
    if (u.hostname === 'www.ecb.europa.eu' && u.pathname.includes('eurofxref')) return new Response(SAMPLE_ECB_XML, { headers: { 'Content-Type': 'application/xml' } });
    if (u.hostname === 'www.ecb.europa.eu' && u.pathname.includes('mgcgc')) return new Response(SAMPLE_ECB_HTML, { headers: { 'Content-Type': 'text/html' } });
    if (u.hostname === 'www.norges-bank.no' && u.pathname.includes('calendar')) return new Response(SAMPLE_NORGES_HTML, { headers: { 'Content-Type': 'text/html' } });
    if (u.hostname === 'data.norges-bank.no') return Response.json(SAMPLE_NB_FX);
    return new Response('missing', { status: 404 });
  };
}

test('provider selection keeps legacy defaults and activates Nortivo Engine cleanly', () => {
  assert.equal(dataProviderFor({}, 'market'), 'twelve');
  assert.equal(dataProviderFor({}, 'news'), 'finnhub');
  assert.equal(dataProviderFor({}, 'calendar'), 'tradingeconomics');
  assert.equal(isNortivoEngineCapability({}, 'market'), false);

  assert.equal(dataProviderFor(ENGINE_ENV, 'market'), NORTIVO_ENGINE_PROVIDER);
  assert.equal(dataProviderFor(ENGINE_ENV, 'fx'), NORTIVO_ENGINE_PROVIDER);
  assert.equal(dataProviderFor(ENGINE_ENV, 'news'), NORTIVO_ENGINE_PROVIDER);
  assert.equal(dataProviderFor(ENGINE_ENV, 'calendar'), NORTIVO_ENGINE_PROVIDER);
  assert.equal(rightsFor(ENGINE_ENV, 'market', NORTIVO_ENGINE_PROVIDER).ready, true);
  assert.equal(rightsFor(ENGINE_ENV, 'market', NORTIVO_ENGINE_PROVIDER).delayMinutes, 0);

  // Explicit expired manifest overrides first-party defaults fail-closed
  const expired = {
    ...ENGINE_ENV,
    PRODUCT_PROVIDER_RIGHTS_JSON: JSON.stringify({
      market: { provider: NORTIVO_ENGINE_PROVIDER, documentRef: 'revoked-doc', validUntil: '2020-01-01T00:00:00Z', externalDisplay: true, markets: ['US'] },
    }),
  };
  assert.equal(rightsFor(expired, 'market', NORTIVO_ENGINE_PROVIDER).ready, false);
  // Per-capability opt-in without PRODUCT_DATA_ENGINE
  const optIn = {
    PRODUCT_PROVIDER_RIGHTS_JSON: JSON.stringify({
      calendar: { provider: NORTIVO_ENGINE_PROVIDER, documentRef: 'first-party-cal', validUntil: '2099-01-01T00:00:00Z', externalDisplay: true, markets: ['global'], nonDisplay: true, aiProcessing: true, delayMinutes: 0 },
    }),
  };
  assert.equal(dataProviderFor(optIn, 'calendar'), NORTIVO_ENGINE_PROVIDER);
  assert.equal(dataProviderFor(optIn, 'market'), 'twelve');
});

test('security master supports brand aliases, spaceless search, ETFs, and OTC exclusion', () => {
  assert.equal(searchNortivoCatalog('google')[0].symbol, 'GOOGL');
  assert.equal(searchNortivoCatalog('tsmc')[0].symbol, 'TSM');
  assert.equal(searchNortivoCatalog('novonordisk')[0].symbol, 'NVO');
  assert.equal(searchNortivoCatalog('SPY')[0].id, 'ARCX:SPY:USD');
  assert.equal(searchNortivoCatalog('sp500')[0].symbol, 'SPY');
  assert.throws(() => searchNortivoCatalog('<script>'), { code: 'INVALID_SEARCH' });
  const custom = [{ id: 'XNAS:AAPL:USD', symbol: 'AAPL', name: 'Apple Inc.', venue: 'XNAS', currency: 'USD', assetType: 'stock' }];
  assert.equal(searchNortivoCatalog('AAPL', custom).length, 1);
});

test('Yahoo normalizer uses true prior close, rejects venue mismatch, clamps adjusted daily bars, and excludes forming intraday bars', () => {
  const selected = { id: 'XNAS:AAPL:USD', symbol: 'AAPL', venue: 'XNAS', currency: 'USD' };
  const rights = { delayMinutes: 0, nonDisplay: true, coverage: 'test' };
  const daily = normalizeYahooQuoteAndBars(makeYahooDailyPayload('AAPL', 'NMS', 60), selected, { resolution: '1day', now: NOW, rights });
  assert.equal(daily.quote.source, NORTIVO_ENGINE_NAME);
  assert.equal(daily.quote.previousClose, '129.9'); // NOT stale chartPreviousClose=50
  assert.equal(daily.quote.freshness, 'current');
  assert.equal(daily.quote.executionEligible, true);
  assert.equal(daily.bars.length, 60);
  assert.ok(daily.bars.every(b => b.time.slice(0, 10) === b.sessionDate && b.timeKind === 'exchange_session_date' && b.complete === true));
  assert.ok(daily.bars.every(b => Number(b.high) >= Math.max(Number(b.open), Number(b.close)) && Number(b.low) <= Math.min(Number(b.open), Number(b.close))));

  assert.throws(() => normalizeYahooQuoteAndBars(makeYahooDailyPayload('AAPL', 'NYQ', 10), selected, { now: NOW, rights }), { code: 'PROVIDER_INVALID_DATA' });

  const intra = normalizeYahooQuoteAndBars(makeYahooIntradayPayload('AAPL', 'NMS', '5m', 25), selected, { resolution: '5min', now: NOW, rights });
  // Session 14:30 -> 16:00 is exactly 18 completed 5m bars; bars at/after 16:00 must be excluded
  assert.equal(intra.bars.length, 18);
  assert.equal(intra.bars.at(-1).time, '2026-12-10T15:55:00.000Z');
});

test('Tencent fallback kline normalizer and contiguous streak selector enforce valid consecutive sessions', () => {
  const selected = { id: 'XNAS:AAPL:USD', symbol: 'AAPL', venue: 'XNAS', currency: 'USD' };
  const days = makeTradingDates(55, '2026-12-09');
  const qfqday = days.map((d, i) => [d, String(100 + i), String(101 + i), String(102 + i), String(99 + i), '500000']);
  const bars = normalizeTencentFallbackBars({ data: { 'usAAPL.OQ': { qfqday } } }, selected, { now: NOW, rights: { delayMinutes: 0 } });
  assert.equal(bars.length, 55);
  assert.equal(contiguousTrailingDailyBars(bars).length, 55);
  // Drop an earlier bar — streak must only return the contiguous tail
  const broken = bars.filter((_, idx) => idx !== 10);
  assert.equal(contiguousTrailingDailyBars(broken).length, 44);
});

test('FX parsers compute accurate ECB XML and Norges Bank SDMX cross rates', () => {
  const ecb = parseEcbXmlCrossRates(SAMPLE_ECB_XML);
  assert.equal(ecb.date, '2026-12-10');
  assert.equal((ecb.rates.NOK / ecb.rates.USD).toFixed(2), '11.00');
  const nb = normalizeNorgesBankFx(SAMPLE_NB_FX);
  assert.equal(nb.date, '2026-12-10');
  assert.equal((nb.rates.EUR / nb.rates.USD).toFixed(2), '0.95');
});

test('multi-agency macro calendar parses BLS, BEA, FOMC, Treasury, ECB, Norges Bank and survives partial failures', async () => {
  assert.equal(classifyMacroImportance('Consumer Price Index', 'Bureau of Labor Statistics'), 3);
  assert.equal(classifyMacroImportance('Producer Price Index', 'Bureau of Labor Statistics'), 2);
  assert.equal(classifyMacroImportance('County Employment and Wages', 'Bureau of Labor Statistics'), 1);

  assert.equal(parseFomcCalendarHtml(SAMPLE_FOMC_HTML, { start: '2026-12-01', end: '2026-12-31' })[0].time, '2026-12-09T19:00:00.000Z');
  assert.equal(parseFomcCalendarHtml(SAMPLE_FOMC_HTML, { start: '2027-04-01', end: '2027-05-10' })[0].time, '2027-05-01T18:00:00.000Z');
  assert.equal(parseTreasuryAuctions(SAMPLE_TREASURY_JSON, { start: '2026-12-01', end: '2026-12-31' }).length, 2);
  assert.equal(parseEcbPolicyCalendarHtml(SAMPLE_ECB_HTML, { start: '2026-12-01', end: '2026-12-31' }).length, 1); // Day 1 skipped
  assert.equal(parseNorgesBankPolicyHtml(SAMPLE_NORGES_HTML, { start: '2026-12-01', end: '2026-12-31' })[0].importance, 3);

  const cal = await fetchNortivoCalendar({ fetcher: stubEngineFetcher(), clock: () => NOW, from: '2026-12-08', to: '2026-12-20' });
  assert.equal(cal.agencies.length, 6);
  assert.ok(cal.events.length >= 6);

  // Partial failure resilience (5 agencies down, 1 succeeds)
  const partial = await fetchNortivoCalendar({
    clock: () => NOW, from: '2026-12-08', to: '2026-12-20',
    fetcher: async url => String(url).includes('bls.gov') ? new Response(SAMPLE_BLS_ICS) : new Response('down', { status: 503 }),
  });
  assert.deepEqual(partial.agencies, ['bls']);
  assert.equal(partial.events.length, 1);

  // Total outage fails closed with 503
  await assert.rejects(() => fetchNortivoCalendar({
    clock: () => NOW, fetcher: async () => new Response('down', { status: 503 }),
  }), { code: 'PROVIDER_UNAVAILABLE' });
});

test('Yahoo -> Tencent quote failover works seamlessly when Yahoo returns 503', async () => {
  const legacy = await createLocalStore(':memory:');
  try {
    const engine = createNortivoEngineProviders(ENGINE_ENV, async url => {
      const u = new URL(String(url));
      if (u.hostname === 'query1.finance.yahoo.com') return new Response('err', { status: 503 });
      if (u.hostname === 'qt.gtimg.cn') {
        const fields = Array(40).fill('');
        fields[1] = 'Apple Inc.'; fields[2] = 'AAPL.OQ'; fields[3] = '155.25'; fields[4] = '153.00';
        fields[30] = '2026-12-10 10:59:58';
        return new Response(`v_usAAPL="${fields.join('~')}";`, { status: 200 });
      }
      return new Response('missing', { status: 404 });
    }, legacy.product, () => NOW);
    const out = await engine.quotes({ instrumentId: 'XNAS:AAPL:USD' });
    assert.equal(out.quote.price, '155.25');
    assert.equal(out.quote.source, NORTIVO_ENGINE_NAME);
    assert.equal(out.quote.upstreamSource, 'Tencent Market Quote');
  } finally { legacy.close(); }
});

test('end-to-end paid product flows run on Nortivo Engine with zero third-party data keys', async t => {
  const legacy = await createLocalStore(':memory:');
  t.after(() => legacy.close());
  const fetcher = stubEngineFetcher();
  const providers = createDataProviders(ENGINE_ENV, fetcher, legacy.product, () => NOW);

  // 1. Catalog, quote, intraday, history, FX, news, calendar
  const cat = await providers.catalog({ q: 'google' });
  assert.equal(cat.source, NORTIVO_ENGINE_NAME);
  assert.equal(cat.instruments[0].symbol, 'GOOGL');

  const q = await providers.quotes({ instrumentId: 'XNAS:AAPL:USD', resolution: '5min' });
  assert.equal(q.quote.source, NORTIVO_ENGINE_NAME);
  assert.equal(q.bars.length, 18);

  const hist = await providers.history({ instrumentId: 'XNAS:AAPL:USD' });
  assert.equal(hist.source, NORTIVO_ENGINE_NAME);
  assert.equal(hist.bars.length, 80);

  const fx = await providers.fx('USD', 'NOK');
  assert.equal(fx.source, NORTIVO_ENGINE_NAME);
  assert.equal(fx.rate, '10.95');
  assert.equal(fx.freshness, 'current');

  const news = await providers.news({ symbol: 'AAPL' });
  assert.equal(news.source, NORTIVO_ENGINE_NAME);
  assert.ok(news.items.some(i => i.source === 'SEC EDGAR'));
  assert.equal(news.items.filter(i => i.title.includes('record quarterly revenue')).length, 1);

  const cal = await providers.calendar({ from: '2026-12-08', to: '2026-12-20' });
  assert.equal(cal.source, NORTIVO_ENGINE_NAME);
  assert.ok(cal.events.length >= 6);

  // 2. Seed AI/broker/worker health and verify billingReady('portfolio') & billingReady('pro')
  const putHealth = async (ns, key, value) => legacy.product.transact([{ ns, key, ownerId: '00000000-0000-4000-8000-000000000001', expectedVersion: null, value }]);
  await putHealth('provider_health', 'ai', { reachable: true, lastSuccessAt: NOW, dataScope: providerEvidenceScope(ENGINE_ENV, 'openai') });
  await putHealth('provider_health', 'broker', { reachable: true, lastSuccessAt: NOW, appClientId: 'fixture', verifiedMode: 'live' });
  await putHealth('worker_health', 'executor', { status: 'running', lastHeartbeatAt: NOW, lastCompletedAt: NOW });

  const ctx = {
    user: { id: USER, kind: 'user' },
    account: { emailVerified: true, billing: { tier: 'pro', paidUntil: NOW + 86_400_000 } },
    entitlements: { tier: 'pro', features: ['market.read', 'news.read', 'calendar.read', 'strategy.write', 'backtest.run', 'scan.run', 'ai.basic', 'ai.advanced', 'broker.connect', 'automation.run'] },
    now: NOW, clock: () => NOW, env: ENGINE_ENV, store: legacy.product, fetcher,
    requireFeature: async () => {}, rate: async () => {},
  };
  ctx.readiness = await getIntegrationReadiness(ctx, { brokerStatus: { connections: [], liveReleaseEnabled: true } });
  ctx.readiness.email = { configured: true, permissionsReady: true, reachable: true, freshness: 'current' };
  assert.equal(ctx.readiness.market.provider, NORTIVO_ENGINE_NAME);
  assert.equal(ctx.readiness.market.sourceUrl, NORTIVO_ENGINE_URL);
  assert.equal(ctx.readiness.market.customerExecutionFeed, true);
  assert.equal(ctx.readiness.strategy.supported, true);
  assert.deepEqual(billingReady(ctx, 'portfolio'), { ready: true, configured: true, missing: [] });
  assert.deepEqual(billingReady(ctx, 'pro'), { ready: true, configured: true, missing: [] });

  // 3. Backtest + Scan
  const bt = await handleStrategy(ctx, 'product-backtest', {
    requestId: 'bt-nortivo-001',
    strategy: { instrumentId: 'XNAS:AAPL:USD', fast: 5, slow: 15, quantity: '2', connectionId: '', mode: 'paper', enabled: false },
    costs: { initialCash: 10000, fee: 1, slippageBps: 5 },
  }, {}, providers);
  assert.equal(bt.source, NORTIVO_ENGINE_NAME);
  assert.equal(bt.simulated, true);

  const scan = await handleStrategy(ctx, 'product-scan', { requestId: 'scan-ntv-001', instrumentIds: ['XNAS:AAPL:USD'] }, {}, providers);
  assert.equal(scan.results[0].source, NORTIVO_ENGINE_NAME);
  assert.ok(scan.results[0].signal);

  // 4. Stock Analysis & Market Watch
  const dailyCheck = await analyzeStock(ctx, { instrumentId: 'XNAS:AAPL:USD', analysis: 'stock' }, providers);
  assert.equal(dailyCheck.status, 'observed');
  assert.equal(dailyCheck.source, NORTIVO_ENGINE_NAME);
  assert.equal(dailyCheck.canExplain, true);

  const intraCheck = await analyzeStock(ctx, { instrumentId: 'XNAS:AAPL:USD', analysis: 'intraday' }, providers);
  assert.equal(intraCheck.status, 'observed');
  assert.equal(intraCheck.source, NORTIVO_ENGINE_NAME);

  const watch = await marketWatch(ctx, { instrumentId: 'XNAS:AAPL:USD' }, providers);
  assert.equal(watch.headlines.source, NORTIVO_ENGINE_PROVIDER);
  assert.equal(watch.calendar.source, NORTIVO_ENGINE_PROVIDER);

  // 5. Portfolio multi-currency USD -> NOK valuation
  const blank = createPortfolio({ name: 'Engine test', displayCurrency: 'NOK' }, { now: NOW });
  const pf = applyPortfolioCommand(blank, {
    type: 'opening_position',
    instrument: { id: 'XNAS:AAPL:USD', symbol: 'AAPL', name: 'Apple Inc.', venue: 'XNAS', assetType: 'stock', currency: 'USD' },
    quantity: '2', unitCost: '100',
  }, { now: NOW });
  const summary = await portfolioSummary({ now: NOW, clock: () => NOW, providers: { market: { quote: i => providers.quotes({ instrumentId: i.id }), fx: providers.fx } } }, pf);
  assert.equal(summary.valuationStatus, 'complete');
  assert.equal(summary.conversions[0].source, NORTIVO_ENGINE_NAME);

  // 6. Health probe under Nortivo's Engine
  const probeCtx = { ...ctx, env: { ...ENGINE_ENV, PRODUCT_ADMIN_USER_IDS: USER }, providers };
  const probe = await handleIntegrations(probeCtx, 'product-health-probe', {
    requestId: 'probe-ntv-001', services: ['market', 'strategy', 'news', 'calendar'],
  });
  for (const s of ['market', 'strategy', 'news', 'calendar']) {
    assert.equal(probe.results[s].success, true, s);
  }
});

test('stream grants and quote server relay Nortivo Engine ticks over WebSocket', { timeout: 6500 }, async t => {
  const secret = crypto.randomBytes(32).toString('base64url');
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = '127.0.0.1:' + server.address().port;
  const origin = 'http://' + base;
  const env = {
    PRODUCT_DATA_ENGINE: 'nortivo',
    TERMINAL_LOCAL: 'true',
    PRODUCT_QUOTE_STREAM_URL: `ws://${base}/v1/quotes`,
    PRODUCT_QUOTE_STREAM_SECRET: secret,
    PRODUCT_CUSTOMER_QUOTE_FEED: NORTIVO_ENGINE_PROVIDER,
  };
  const ctx = {
    user: { kind: 'user', id: USER, session_expires_at: NOW + 360_000 },
    account: { watchlist: ['XNAS:AAPL:USD'] },
    entitlements: { tier: 'pro', paidUntil: NOW + 180_000 },
    now: NOW, origin, sessionHash: crypto.randomUUID(), rate: async () => {}, env,
  };
  assert.equal(streamSettings(ctx)?.feed, NORTIVO_ENGINE_PROVIDER);
  const { ticket, url } = await issueStreamGrant(ctx, { instrumentId: 'XNAS:AAPL:USD' });
  const hub = attachQuoteServer(server, { env, origin, clock: () => NOW, intervalMs: 60_000, fetcher: stubEngineFetcher() });
  t.after(() => { hub.shutdown(); server.close(); });

  const ws = new WebSocket(url, { origin });
  await once(ws, 'open');
  const readyP = once(ws, 'message');
  ws.send(JSON.stringify({ type: 'authorize', ticket }));
  assert.equal(JSON.parse((await readyP)[0]).type, 'ready');
  const tickP = once(ws, 'message');
  hub.tick();
  await new Promise(r => setTimeout(r, 80));
  hub.tick();
  const { quote } = JSON.parse((await tickP)[0]);
  assert.equal(quote.source, NORTIVO_ENGINE_NAME);
  assert.equal(quote.freshness, 'current');
  assert.equal(quote.instrumentId, 'XNAS:AAPL:USD');
  const closed = once(ws, 'close');
  ws.close();
  await closed;
});

test('V3 quant engine computes indicators, risk/tail metrics, benchmark factor stats, and cross-source checks', () => {
  const days = makeTradingDates(260, '2026-12-09');
  const bars = days.map((d, i) => {
    const base = 100 + i * 0.2 + Math.sin(i / 5) * 3;
    return { sessionDate: d, time: `${d}T05:00:00.000Z`, open: base - 0.5, high: base + 1.2, low: base - 1.1, close: base + 0.3, volume: 1_000_000 + (i % 10) * 50_000 };
  });
  const bench = days.map((d, i) => {
    const base = 400 + i * 0.5 + Math.sin(i / 5) * 8;
    return { sessionDate: d, time: `${d}T05:00:00.000Z`, open: base - 1, high: base + 2, low: base - 2, close: base, volume: 5_000_000 };
  });
  const ind = computeIndicators(bars);
  assert.equal(ind.barsAnalyzed, 260);
  assert.ok(ind.sma20 > 0 && ind.sma50 > 0 && ind.sma200 > 0);
  assert.ok(ind.ema9 > 0 && ind.ema20 > 0 && ind.ema50 > 0 && ind.ema200 > 0);
  assert.ok(ind.rsi14 >= 0 && ind.rsi14 <= 100);
  assert.ok(ind.bollinger20.upper > ind.bollinger20.middle && ind.bollinger20.middle > ind.bollinger20.lower);
  assert.ok(ind.atr14 > 0 && ind.adx14.adx >= 0 && ind.adx14.adx <= 100);
  assert.ok(ind.range52w.high >= ind.lastClose && ind.range52w.low <= ind.lastClose);
  assert.equal(ind.macd.histogram, Number((ind.macd.line - ind.macd.signal).toFixed(4)));

  const risk = computeRiskAnalytics(bars, { benchmarkBars: bench, riskFreeRateAnnual: 0.04 });
  assert.equal(risk.tradingDays, 259);
  assert.ok(Number.isFinite(risk.cagrPct) && Number.isFinite(risk.sharpeRatio) && Number.isFinite(risk.sortinoRatio));
  assert.ok(risk.cvar95DailyPct >= risk.var95DailyPct);
  assert.ok(risk.cvar99DailyPct >= risk.var99DailyPct);
  assert.equal(risk.benchmark.overlapDays, 259);
  assert.ok(risk.benchmark.correlation > 0.8);
  assert.ok(Number.isFinite(risk.benchmark.beta) && Number.isFinite(risk.benchmark.alphaAnnualPct));

  assert.equal(crossSourcePriceCheck(100, 100.5).verified, true);
  assert.equal(crossSourcePriceCheck(100, 110).alert, 'price_divergence');
});

test('V3 FOMC shaded meetings, sovereign macro parsers, and calendar enrichment work accurately', async () => {
  const fomcFull = `<a id="2027">2027 FOMC Meetings</a>
    <div class="row fomc-meeting"><div class="fomc-meeting__month"><strong>January</strong></div><div class="fomc-meeting__date">26-27</div></div>
    <div class="fomc-meeting--shaded row fomc-meeting"><div class="fomc-meeting__month"><strong>March</strong></div><div class="fomc-meeting__date">16-17*</div></div>`;
  const fomcEvents = parseFomcCalendarHtml(fomcFull, { start: '2027-01-01', end: '2027-04-01' });
  assert.equal(fomcEvents.length, 2);
  assert.match(fomcEvents[1].title, /Economic Projections/);

  assert.equal(parseNyFedRate({ refRates: [{ type: 'EFFR', effectiveDate: '2026-12-17', percentRate: 4.14 }, { type: 'EFFR', effectiveDate: '2026-12-16', percentRate: 4.14 }] }).rate, 4.14);
  const yc = parseTreasuryYieldCurveXml(`<entry><content><m:properties><d:NEW_DATE>2026-12-18T00:00:00</d:NEW_DATE><d:BC_3MONTH>4.42</d:BC_3MONTH><d:BC_2YEAR>4.81</d:BC_2YEAR><d:BC_10YEAR>4.98</d:BC_10YEAR><d:BC_30YEAR>5.37</d:BC_30YEAR></m:properties></content></entry>`);
  assert.equal(yc.spread2s10sBps, 17);
  assert.equal(yc.spread3m10sBps, 56);
  assert.equal(yc.inverted, false);

  const bls = parseBlsMacroBatch({
    status: 'REQUEST_SUCCEEDED',
    Results: {
      series: [
        { seriesID: 'CUSR0000SA0', data: [{ year: '2026', period: 'M11', value: '337.0' }, { year: '2025', period: 'M11', value: '327.0' }] },
        { seriesID: 'LNS14000000', data: [{ year: '2026', period: 'M11', value: '4.0' }, { year: '2026', period: 'M10', value: '4.1' }] },
        { seriesID: 'CES0000000001', data: [{ year: '2026', period: 'M11', value: '159200' }, { year: '2026', period: 'M10', value: '159000' }] },
      ],
    },
  });
  assert.equal(bls.cpiYoY.value, 3.06);
  assert.equal(bls.unemploymentRate.value, 4.0);
  assert.equal(bls.nonfarmPayrollsChangeK.value, 200);
  assert.equal(parseEcbPolicyRateCsv('KEY,TIME_PERIOD,OBS_VALUE\nA,2026-06-01,2.75\nA,2026-09-16,2.5').rate, 2.5);
  assert.equal(parseNorgesBankPolicyRate({ data: { dataSets: [{ series: { '0:0:0:0': { observations: { '0': ['4.5'] } } } }], structure: { dimensions: { observation: [{ values: [{ id: '2026-12-17' }] }] } } } }).rate, 4.5);

  const macroSnap = await fetchNortivoMacroSnapshot({
    clock: () => NOW,
    fetcher: async url => {
      const s = String(url);
      if (s.includes('effr')) return Response.json({ refRates: [{ type: 'EFFR', effectiveDate: '2026-12-09', percentRate: 4.14 }] });
      if (s.includes('sofr')) return Response.json({ refRates: [{ type: 'SOFR', effectiveDate: '2026-12-09', percentRate: 4.17 }] });
      if (s.includes('daily_treasury_yield_curve')) return new Response('<m:properties><d:NEW_DATE>2026-12-09T00:00:00</d:NEW_DATE><d:BC_2YEAR>4.80</d:BC_2YEAR><d:BC_10YEAR>5.00</d:BC_10YEAR></m:properties>');
      if (s.includes('api.bls.gov')) return Response.json({ status: 'REQUEST_SUCCEEDED', Results: { series: [{ seriesID: 'CUSR0000SA0', data: [{ year: '2026', period: 'M11', value: '309.0' }, { year: '2025', period: 'M11', value: '300.0' }] }] } });
      if (s.includes('data-api.ecb.europa.eu')) return new Response('TIME_PERIOD,OBS_VALUE\n2026-09-16,2.5');
      if (s.includes('data.norges-bank.no')) return Response.json({ data: { dataSets: [{ series: { '0:0:0:0': { observations: { '0': ['4.5'] } } } }], structure: { dimensions: { observation: [{ values: [{ id: '2026-12-09' }] }] } } } });
      return new Response('missing', { status: 404 });
    },
  });
  assert.equal(macroSnap.sources.length, 6);

  const enriched = enrichCalendarWithMacro([
    { source: 'Bureau of Labor Statistics', title: 'Consumer Price Index', actual: null, consensus: null, previous: null },
    { source: 'Federal Reserve', title: 'Federal Reserve FOMC Interest Rate Decision', actual: null, consensus: null, previous: null },
  ], macroSnap);
  assert.equal(enriched[0].previous, '3.0%');
  assert.equal(enriched[0].actual, null);
  assert.equal(enriched[0].consensus, null);
  assert.equal(enriched[1].previous, '4.14%');
});

test('V3 L1 cache, FX efficiency, catalog dedup, batch APIs, paid fundamentals, analytics, circuit breaker, and backtest extras', async t => {
  const legacy = await createLocalStore(':memory:');
  t.after(() => legacy.close());
  const calls = { yahoo: 0, fx: 0, sec: 0, tencent: 0 };
  const fetcher = async url => {
    const u = new URL(String(url));
    if (u.hostname === 'www.sec.gov') {
      calls.sec++;
      return Response.json({ fields: ['cik', 'name', 'ticker', 'exchange'], data: [[1067983, 'BERKSHIRE HATHAWAY INC', 'BRK-B', 'NYSE'], [320193, 'Apple Inc.', 'AAPL', 'Nasdaq']] });
    }
    if (u.hostname === 'data.sec.gov') {
      return Response.json({ cik: '0000320193', name: 'Apple Inc.', tickers: ['AAPL'], exchanges: ['Nasdaq'], sic: '3571', filings: { recent: { form: [], accessionNumber: [], filingDate: [] } }, facts: { 'us-gaap': { Revenues: { units: { USD: [{ start: '2025-01-01', end: '2025-12-31', val: 400e9, form: '10-K', filed: '2026-02-01', accn: 'a1' }] } } } } });
    }
    if (u.hostname === 'qt.gtimg.cn') {
      calls.tencent++;
      const fields = Array(70).fill('');
      fields[2] = 'AAPL.OQ'; fields[3] = '337.76'; fields[4] = '328.73'; fields[30] = '2026-12-10 10:59:58'; fields[45] = '49000'; fields[46] = 'Apple Inc.';
      return new Response(`v_usAAPL="${fields.join('~')}";`);
    }
    if (u.hostname === 'query1.finance.yahoo.com') {
      const sym = decodeURIComponent(u.pathname.split('/').at(-1));
      if (sym.endsWith('=X')) {
        calls.fx++;
        return Response.json({ chart: { result: [{ meta: { regularMarketPrice: 10.95, regularMarketTime: Math.floor((NOW - 10 * 60_000) / 1000) } }] } });
      }
      calls.yahoo++;
      const venue = sym === 'SPY' ? 'PCX' : 'NMS';
      return Response.json(makeYahooDailyPayload(sym, venue, 120));
    }
    if (u.hostname.includes('newyorkfed.org')) return Response.json({ refRates: [{ type: 'EFFR', effectiveDate: '2026-12-09', percentRate: 4.5 }] });
    if (u.hostname.includes('home.treasury.gov')) return new Response('<m:properties><d:NEW_DATE>2026-12-09T00:00:00</d:NEW_DATE><d:BC_3MONTH>4.30</d:BC_3MONTH><d:BC_10YEAR>4.90</d:BC_10YEAR></m:properties>');
    return new Response('down', { status: 503 });
  };
  const providers = createDataProviders({ ...ENGINE_ENV, SEC_USER_AGENT: 'NortivoEngine/1.0 (+https://nortivo.no; support@nortivo.no)' }, fetcher, legacy.product, () => NOW);

  // 1. Catalog deduplicates BRK-B vs BRK.B
  const brk = await providers.catalog({ q: 'berkshire' });
  assert.equal(brk.instruments.length, 1);
  assert.equal(brk.instruments[0].id, 'XNYS:BRK.B:USD');

  // 2. L1 cache serves 120+ bar history in RAM with 1 upstream call
  const beforeY = calls.yahoo;
  await providers.history({ instrumentId: 'XNAS:AAPL:USD' });
  await providers.history({ instrumentId: 'XNAS:AAPL:USD' });
  assert.equal(calls.yahoo - beforeY, 1);

  // 3. Direct FX spot does NOT call redundant inverse pair & caches stale weekend FX briefly in L1
  const fx1 = await providers.fx('USD', 'NOK');
  const fx2 = await providers.fx('USD', 'NOK');
  assert.equal(fx1.rate, '10.95');
  assert.equal(fx2.freshness, 'stale');
  assert.equal(calls.fx, 1);

  // 4. Paid fundamentals() works cleanly without crashing on 2-arg legacy.product store
  const fund = await providers.fundamentals({ symbol: 'AAPL' });
  assert.equal(fund.t, 'AAPL');
  assert.ok(fund.metrics.marketCap > 0);

  // 5. Batch quotes, batch history, analytics, stats
  const qb = await providers.quotesBatch({ instrumentIds: ['XNAS:AAPL:USD', 'ARCX:SPY:USD'] });
  assert.equal(qb.quotes.length, 2);
  const hb = await providers.historyBatch({ instrumentIds: ['XNAS:AAPL:USD', 'ARCX:SPY:USD'] });
  assert.equal(Object.keys(hb.series).length, 2);
  const an = await providers.analytics({ instrumentId: 'XNAS:AAPL:USD', benchmarkId: 'ARCX:SPY:USD' });
  assert.equal(an.riskFreeRateUsedPct, 4.3);
  assert.ok(an.indicators.rsi14 >= 0);
  assert.ok(an.risk.benchmark.overlapDays > 50);
  const st = providers.engineStats();
  assert.ok(st.l1Hits >= 2 && st.hitRatePct > 0);

  // 6. Parallel scan & enriched backtest risk metrics
  const ctx = {
    now: NOW, user: { id: USER }, store: legacy.product,
    requireFeature: async () => {},
  };
  const scan = await handleStrategy(ctx, 'product-scan', { requestId: 'scan-v3-001', instrumentIds: ['XNAS:AAPL:USD', 'ARCX:SPY:USD'] }, {}, providers);
  assert.deepEqual(scan.results.map(r => r.instrumentId), ['XNAS:AAPL:USD', 'ARCX:SPY:USD']);
  const bt = await handleStrategy(ctx, 'product-backtest', {
    requestId: 'bt-v3-001',
    strategy: { instrumentId: 'XNAS:AAPL:USD', fast: 5, slow: 15, quantity: '2', connectionId: '', mode: 'paper', enabled: false },
    costs: { initialCash: 10000, fee: 1, slippageBps: 5 },
  }, {}, providers);
  assert.ok('cagrPercent' in bt.risk && 'sharpeRatio' in bt.risk && 'sortinoRatio' in bt.risk && 'maxDrawdownBars' in bt.risk);

  // 7. Circuit breaker opens after 3 consecutive upstream failures
  const deadEngine = createNortivoEngineProviders(ENGINE_ENV, async () => new Response('boom', { status: 503 }), legacy.product, () => NOW);
  for (let i = 0; i < 3; i++) {
    await deadEngine.quotes({ instrumentId: 'XNAS:AAPL:USD' }).catch(() => {});
  }
  assert.equal(deadEngine.engineStats().upstreams.yahoo.circuitState, 'open');
});
