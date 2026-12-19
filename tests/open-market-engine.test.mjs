import assert from 'node:assert/strict';
import test from 'node:test';
import { createMarketEditionData } from '../netlify/functions/market-edition-data.mjs';
import { findPeersForTicker, lookupCompanyDirectory, sectorFromSic } from '../netlify/research/company-peers-index.mjs';
import { parseEcbLatestUsdRates } from '../netlify/research/fx-reference-rates.mjs';
import {
  createOpenMarketEngine,
  decodeSec8kHeadline,
  extractSecFundamentals,
  parseFinancialNewsRss,
} from '../netlify/research/open-market-engine.mjs';
import { normalizeTencentExtendedQuote } from '../netlify/research/tencent-quote.mjs';

const NOW = Date.parse('2026-12-19T18:00:00Z');
const UA = 'Nortivo Research support@nortivo.no';
const RATE_KEY = 'local-test-rate-key-at-least-32-bytes-long';
const ALLOW_BUDGET = { reserveMarketEditionBudget: async () => ({ allowed: true, retryAfterMs: 0 }) };

function tencentExtRecord(symbol, overrides = {}) {
  const fields = Array(70).fill('');
  const defaults = {
    2: `${symbol}.OQ`,
    3: '337.76',
    4: '328.73',
    6: '146212118',
    30: '2026-12-18 16:00:02',
    31: '9.03',
    32: '2.75',
    35: 'USD',
    39: '37.61',
    45: '49083.89792',
    46: 'Apple Inc.',
    47: '8.98',
    48: '360.83',
    49: '242.57',
    51: '43.79',
    52: '0.32',
    62: '14532182000',
    66: '1.07',
  };
  Object.assign(fields, defaults, overrides);
  return `v_us${symbol}="${fields.join('~')}";`;
}

test('Tencent extended quote parser extracts valuation metrics and rejects mismatched tickers', () => {
  const q = normalizeTencentExtendedQuote(tencentExtRecord('AAPL'), 'AAPL', NOW);
  assert.equal(q.t, 'AAPL');
  assert.equal(q.name, 'Apple Inc.');
  assert.equal(q.exchange, 'NASDAQ');
  assert.equal(q.price, 337.76);
  assert.equal(q.pe, 37.61);
  assert.equal(q.pb, 43.79);
  assert.equal(q.eps, 8.98);
  assert.equal(q.high52, 360.83);
  assert.equal(q.low52, 242.57);
  assert.equal(q.dividendYield, 0.32);
  assert.equal(q.dividendPerShare, 1.07);
  assert.equal(q.sharesOutstanding, 14532182000);
  assert.ok(Math.abs(q.marketCap - 4908389792000) < 1e4);

  // Market cap sanity check falls back to shares * price when Tencent mcap is wildly off.
  const fixed = normalizeTencentExtendedQuote(tencentExtRecord('AAPL', { 45: '100' }), 'AAPL', NOW);
  assert.equal(fixed.marketCap, 14532182000 * 337.76);

  // Mismatched ticker fails closed.
  assert.throws(
    () => normalizeTencentExtendedQuote(tencentExtRecord('AAPL', { 2: 'MSFT.OQ' }), 'AAPL', NOW),
    error => error.code === 'upstream',
  );
});

test('SEC XBRL extractor merges tag transitions, prefers restatements, and computes YTD-adjusted TTM', () => {
  const facts = {
    facts: {
      'us-gaap': {
        SalesRevenueNet: {
          units: {
            USD: [
              { start: '2023-01-01', end: '2023-12-31', val: 100, form: '10-K', filed: '2024-02-10', accn: 'a1' },
            ],
          },
        },
        RevenueFromContractWithCustomerExcludingAssessedTax: {
          units: {
            USD: [
              { start: '2024-01-01', end: '2024-12-31', val: 110, form: '10-K', filed: '2025-02-10', accn: 'b1' },
              // Restatement supersedes original 110.
              { start: '2024-01-01', end: '2024-12-31', val: 120, form: '10-K/A', filed: '2025-03-01', accn: 'b2' },
              { start: '2025-01-01', end: '2025-12-31', val: 150, form: '10-K', filed: '2026-02-10', accn: 'c1' },
              // YTD 9M 2025 and 9M 2026 -> TTM = 150 + 130 - 105 = 175.
              { start: '2025-01-01', end: '2025-09-30', val: 105, form: '10-Q', filed: '2025-11-01', accn: 'q1' },
              { start: '2026-01-01', end: '2026-09-30', val: 130, form: '10-Q', filed: '2026-11-01', accn: 'q2' },
              // Future filing must be ignored.
              { start: '2026-01-01', end: '2026-12-31', val: 999, form: '10-K', filed: '2027-02-10', accn: 'f1' },
            ],
          },
        },
        OperatingIncomeLoss: {
          units: {
            USD: [{ start: '2025-01-01', end: '2025-12-31', val: 30, form: '10-K', filed: '2026-02-10', accn: 'c1' }],
          },
        },
        DepreciationAndAmortization: {
          units: {
            USD: [{ start: '2025-01-01', end: '2025-12-31', val: 10, form: '10-K', filed: '2026-02-10', accn: 'c1' }],
          },
        },
        NetCashProvidedByUsedInOperatingActivities: {
          units: {
            USD: [{ start: '2025-01-01', end: '2025-12-31', val: 50, form: '10-K', filed: '2026-02-10', accn: 'c1' }],
          },
        },
        PaymentsToAcquirePropertyPlantAndEquipment: {
          units: {
            USD: [{ start: '2025-01-01', end: '2025-12-31', val: 12, form: '10-K', filed: '2026-02-10', accn: 'c1' }],
          },
        },
        CashAndCashEquivalentsAtCarryingValue: {
          units: { USD: [{ end: '2025-12-31', val: 20, form: '10-K', filed: '2026-02-10', accn: 'c1' }] },
        },
        LongTermDebtNoncurrent: {
          units: { USD: [{ end: '2025-12-31', val: 45, form: '10-K', filed: '2026-02-10', accn: 'c1' }] },
        },
      },
    },
  };
  const out = extractSecFundamentals(facts, NOW);
  assert.equal(out.currency, 'USD');
  assert.equal(out.accountingStandard, 'us-gaap');
  assert.deepEqual(out.years.map(y => [y.fy, y.revenue]), [['2023', 100], ['2024', 120], ['2025', 150]]);
  assert.equal(out.years.at(-1).ebitda, 40);
  assert.equal(out.years.at(-1).netDebt, 25);
  assert.equal(out.years.at(-1).capex, -12);
  assert.equal(out.years.at(-1).freeCashFlow, 38);
  assert.equal(out.ttmBasis, 'ytd_adjusted');
  assert.equal(out.ttm.revenue, 175);
});

test('SEC XBRL extractor synthesizes 4-quarter TTM when no 10-K exists and detects IFRS currency', () => {
  const qFacts = {
    facts: {
      'ifrs-full': {
        Revenue: {
          units: {
            EUR: [
              { start: '2025-10-01', end: '2025-12-31', val: 10, form: '6-K', filed: '2026-01-20', accn: '1' },
              { start: '2026-01-01', end: '2026-03-31', val: 11, form: '6-K', filed: '2026-04-20', accn: '2' },
              { start: '2026-04-01', end: '2026-06-30', val: 12, form: '6-K', filed: '2026-07-20', accn: '3' },
              { start: '2026-07-01', end: '2026-09-30', val: 13, form: '6-K', filed: '2026-10-20', accn: '4' },
            ],
          },
        },
      },
    },
  };
  const out = extractSecFundamentals(qFacts, NOW);
  assert.equal(out.currency, 'EUR');
  assert.equal(out.accountingStandard, 'ifrs-full');
  assert.equal(out.ttmBasis, 'four_quarters');
  assert.equal(out.ttm.revenue, 46);
  assert.equal(out.quarters.length, 4);
});

test('SEC 8-K decoder and RSS parser produce clean, bounded, safe headlines', () => {
  assert.equal(
    decodeSec8kHeadline('AAPL', '8-K', ['2.02', '5.02', '9.01'], ''),
    'AAPL Form 8-K: Results of Operations and Financial Condition; Departure or Election of Directors or Officers',
  );
  assert.equal(decodeSec8kHeadline('MSFT', '10-Q', '', ''), 'MSFT · Quarterly Report (Form 10-Q)');

  const xml = `
    <rss><channel>
      <item>
        <title><![CDATA[Apple&#x2019;s Q4 update - Reuters]]></title>
        <link>https://www.reuters.com/tech/apple-q4?utm_source=rss&amp;.tsrc=rss</link>
        <source>Reuters</source>
        <pubDate>Fri, 18 Dec 2026 12:00:00 GMT</pubDate>
      </item>
      <item>
        <title>Bad script link</title>
        <link>javascript:alert(1)</link>
        <pubDate>Fri, 18 Dec 2026 12:00:00 GMT</pubDate>
      </item>
      <item>
        <title>Too old</title>
        <link>https://www.cnbc.com/old</link>
        <pubDate>Mon, 01 Dec 2026 12:00:00 GMT</pubDate>
      </item>
    </channel></rss>`;
  const items = parseFinancialNewsRss(xml, { now: NOW });
  assert.equal(items.length, 1);
  assert.equal(items[0].title, 'Apple’s Q4 update');
  assert.equal(items[0].source, 'Reuters');
  assert.equal(items[0].url, 'https://www.reuters.com/tech/apple-q4');
});

test('peer index returns same-industry peers and falls back to SIC sector mapping', () => {
  const aaplDir = lookupCompanyDirectory('AAPL');
  assert.equal(aaplDir.sector, 'Information Technology');
  const aaplPeers = findPeersForTicker('AAPL', { limit: 5 });
  assert.equal(aaplPeers.length, 5);
  assert.ok(!aaplPeers.includes('AAPL'));

  assert.equal(sectorFromSic('3571'), 'Information Technology');
  assert.equal(sectorFromSic('6021'), 'Financials');
  assert.equal(sectorFromSic('1311'), 'Energy');
  const fallbackPeers = findPeersForTicker('ZZZZ', { sic: '6021', limit: 4 });
  assert.equal(fallbackPeers.length, 4);
  for (const sym of fallbackPeers) assert.equal(lookupCompanyDirectory(sym).sector, 'Financials');
});

test('open market engine handles search ranking, RSS fallback, Form 4 capping, and graceful analysts', async () => {
  const catalog = {
    fields: ['cik', 'name', 'ticker', 'exchange'],
    data: [
      [1, 'Appletree Holdings', 'APPT', 'OTC'],
      [2, 'Apple Inc.', 'AAPL', 'Nasdaq'],
      [3, 'Apple Valley Corp', 'APPL', 'NYSE'],
    ],
  };
  const submissions = {
    cik: '0000000002', name: 'Apple Inc.', sic: '3571', sicDescription: 'Electronic Computers',
    exchanges: ['Nasdaq'], fiscalYearEnd: '0925', website: 'https://www.apple.com',
    addresses: { business: { city: 'CUPERTINO', stateOrCountry: 'CA' } },
    filings: {
      recent: {
        accessionNumber: ['0000000002-26-000001', '0000000002-26-000002', '0000000002-26-000003', '0000000002-26-000004'],
        form: ['8-K', '4', '4', '4'],
        filingDate: ['2026-12-18', '2026-12-17', '2026-12-17', '2026-12-17'],
        acceptanceDateTime: ['2026-12-18T14:00:00Z', '2026-12-17T14:00:00Z', '2026-12-17T13:00:00Z', '2026-12-17T12:00:00Z'],
        items: ['2.02,9.01', '', '', ''],
        primaryDocument: ['a.htm', 'b.xml', 'c.xml', 'd.xml'],
        primaryDocDescription: ['8-K', 'FORM 4', 'FORM 4', 'FORM 4'],
      },
    },
  };
  const googleXml = `<rss><channel><item><title>Apple launches update - CNBC</title><link>https://www.cnbc.com/aapl</link><source>CNBC</source><pubDate>Sat, 19 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>`;
  const engine = createOpenMarketEngine({
    userAgent: UA,
    clock: () => NOW,
    fetcher: async url => {
      const u = new URL(url);
      if (u.hostname === 'www.sec.gov') return Response.json(catalog);
      if (u.hostname === 'data.sec.gov') return Response.json(submissions);
      if (u.hostname === 'feeds.finance.yahoo.com') return new Response(null, { status: 500 });
      if (u.hostname === 'news.google.com') return new Response(googleXml);
      throw new Error('Unexpected URL: ' + url);
    },
  });

  const search = await engine.search('aapl');
  assert.equal(search.results[0].t, 'AAPL');
  assert.equal(search.source, 'SEC EDGAR');

  const news = await engine.news('AAPL');
  assert.equal(news.source, 'Google News RSS & SEC EDGAR');
  // 1 Google News + 1 8-K + 1 deduplicated Form 4 summary = 3 items.
  assert.equal(news.items.length, 3);
  assert.ok(news.items.some(i => i.title.includes('Results of Operations')));

  const analysts = await engine.analysts('AAPL');
  assert.deepEqual(analysts.months, []);
  assert.equal(analysts.available, false);
});

test('createMarketEditionData activates open engine automatically, prioritizes paid keys, and fails closed without either', async () => {
  const secCatalog = { fields: ['cik', 'name', 'ticker', 'exchange'], data: [[320193, 'Apple Inc.', 'AAPL', 'Nasdaq']] };
  const fetcher = async url => {
    const host = new URL(url).hostname;
    if (host === 'www.sec.gov') return Response.json(secCatalog);
    if (host === 'data.sec.gov') return Response.json({ cik: '0000320193', name: 'Apple Inc.', filings: { recent: { accessionNumber: [] } } });
    if (host === 'feeds.finance.yahoo.com') return new Response(`<rss><channel><item><title>AAPL headline</title><link>https://www.reuters.com/aapl</link><pubDate>Sat, 19 Dec 2026 12:00:00 GMT</pubDate></item></channel></rss>`);
    if (host === 'finnhub.io') return Response.json({ result: [{ symbol: 'AAPL', description: 'Apple Paid', type: 'Common Stock' }] });
    throw new Error('Unexpected host: ' + host);
  };

  // 1. Open engine mode (SEC_USER_AGENT set, no paid keys).
  let reserved = 0;
  const openHandler = createMarketEditionData({
    env: { SECURITY_CORE_RATE_KEY: RATE_KEY, SEC_USER_AGENT: UA },
    budgetStore: { reserveMarketEditionBudget: async () => { reserved++; return { allowed: true, retryAfterMs: 0 }; } },
    clock: () => NOW,
    fetcher,
  });
  const searchRes = await openHandler({ rawUrl: 'https://nortivo.no/api/market-edition-data/search?q=AAPL', httpMethod: 'GET', clientIp: '192.0.2.1' });
  assert.equal(searchRes.statusCode, 200);
  assert.equal(JSON.parse(searchRes.body).source, 'SEC EDGAR');
  assert.match(searchRes.headers['Netlify-CDN-Cache-Control'], /public, durable/);
  const korvntNews = await openHandler({ rawUrl: 'https://korvnt.no/api/market-edition-data/news?t=AAPL', httpMethod: 'GET', clientIp: '192.0.2.1' });
  assert.equal(korvntNews.statusCode, 200);
  assert.equal(JSON.parse(korvntNews.body).items[0].source, 'Reuters');
  assert.equal(reserved, 2);

  // 2. Paid key priority when Finnhub key is configured.
  const paidHandler = createMarketEditionData({
    env: { SECURITY_CORE_RATE_KEY: RATE_KEY, SEC_USER_AGENT: UA, NORTIVO_PUBLIC_FINNHUB_API_KEY: 'paid-key' },
    budgetStore: ALLOW_BUDGET,
    clock: () => NOW,
    fetcher,
  });
  const paidSearch = await paidHandler({ rawUrl: 'https://nortivo.no/api/market-edition-data/search?q=AAPL', httpMethod: 'GET', clientIp: '192.0.2.1' });
  assert.equal(paidSearch.statusCode, 200);
  assert.equal(JSON.parse(paidSearch.body).results[0].name, 'Apple Paid');

  // 3. Fail closed when neither SEC_USER_AGENT nor paid keys are configured.
  const closedHandler = createMarketEditionData({
    env: { SECURITY_CORE_RATE_KEY: RATE_KEY },
    budgetStore: ALLOW_BUDGET,
    clock: () => NOW,
    fetcher: () => assert.fail('must not fetch when unconfigured'),
  });
  assert.equal((await closedHandler({ rawUrl: 'https://nortivo.no/api/market-edition-data/search?q=AAPL', httpMethod: 'GET', clientIp: '192.0.2.1' })).statusCode, 503);
});

test('parseEcbLatestUsdRates extracts latest date and accurate USD cross-rates', () => {
  const xml = `
    <gesmes:Envelope><Cube>
      <Cube time="2026-12-17">
        <Cube currency="USD" rate="1.05"/><Cube currency="DKK" rate="7.45"/>
      </Cube>
      <Cube time="2026-12-18">
        <Cube currency="USD" rate="1.0704"/><Cube currency="DKK" rate="7.458"/><Cube currency="GBP" rate="0.83648"/>
      </Cube>
    </Cube></gesmes:Envelope>`;
  const parsed = parseEcbLatestUsdRates(xml);
  assert.equal(parsed.asOf, '2026-12-18');
  assert.equal(parsed.toUsd.USD, 1);
  assert.ok(Math.abs(parsed.toUsd.EUR - 1.0704) < 1e-6);
  assert.ok(Math.abs(parsed.toUsd.DKK - (1.0704 / 7.458)) < 1e-6);
  assert.ok(Math.abs(parsed.toUsd.GBP - (1.0704 / 0.83648)) < 1e-6);
  assert.equal(parseEcbLatestUsdRates('<gesmes:Envelope/>'), null);
});

test('multi-currency XBRL pinning keeps one currency and ECB FX enables ADR valuation', async () => {
  const facts = {
    facts: {
      'ifrs-full': {
        Revenue: {
          units: {
            EUR: [
              { start: '2024-01-01', end: '2024-12-31', val: 100, form: '20-F', filed: '2025-02-01', accn: '1' },
              { start: '2025-01-01', end: '2025-12-31', val: 120, form: '20-F', filed: '2026-02-01', accn: '2' },
            ],
            USD: [
              { start: '2023-01-01', end: '2023-12-31', val: 999, form: '20-F', filed: '2024-02-01', accn: '0' },
            ],
          },
        },
        Borrowings: {
          units: {
            EUR: [{ end: '2025-12-31', val: 40, form: '20-F', filed: '2026-02-01', accn: '2' }],
            USD: [{ end: '2025-12-31', val: 9999, form: '20-F', filed: '2026-02-01', accn: '2' }],
          },
        },
        DepreciationAmortisationAndImpairmentLossReversalOfImpairmentLossRecognisedInProfitOrLoss: {
          units: { EUR: [{ start: '2025-01-01', end: '2025-12-31', val: 10, form: '20-F', filed: '2026-02-01', accn: '2' }] },
        },
        ProfitLossFromOperatingActivities: {
          units: { EUR: [{ start: '2025-01-01', end: '2025-12-31', val: 30, form: '20-F', filed: '2026-02-01', accn: '2' }] },
        },
      },
      'us-gaap': {
        CashAndCashEquivalentsAtCarryingValue: {
          units: { EUR: [{ end: '2025-12-31', val: 20, form: '20-F', filed: '2026-02-01', accn: '2' }] },
        },
      },
    },
  };
  const extracted = extractSecFundamentals(facts, NOW);
  assert.equal(extracted.currency, 'EUR');
  assert.equal(extracted.years.length, 2);
  assert.equal(extracted.years.at(-1).debt, 40);
  assert.equal(extracted.years.at(-1).ebitda, 40);

  const ecbXml = `<gesmes:Envelope><Cube><Cube time="2026-12-18"><Cube currency="USD" rate="1.1"/></Cube></Cube></gesmes:Envelope>`;
  const engine = createOpenMarketEngine({
    userAgent: UA,
    clock: () => NOW,
    fetcher: async url => {
      const host = new URL(url).hostname;
      if (host === 'www.sec.gov') return Response.json({ fields: ['cik', 'name', 'ticker', 'exchange'], data: [[99, 'Euro Chip NV', 'ECHP', 'Nasdaq']] });
      if (host === 'data.sec.gov' && url.includes('submissions')) return Response.json({ cik: '0000000099', name: 'Euro Chip NV', sic: '3559', exchanges: ['Nasdaq'], filings: { recent: { accessionNumber: [] } } });
      if (host === 'data.sec.gov' && url.includes('companyfacts')) return Response.json(facts);
      if (host === 'www.ecb.europa.eu') return new Response(ecbXml);
      if (host === 'qt.gtimg.cn') return new Response(tencentExtRecord('ECHP', { 3: '100', 45: '0.000005', 62: '' }));
      throw new Error('Unexpected URL: ' + url);
    },
  });
  const fund = await engine.fundamentals('ECHP');
  assert.equal(fund.profile.currency, 'EUR');
  assert.equal(fund.provenance.fxRateToUsd, 1.1);
  assert.ok(fund.metrics.ps > 0 && Number.isFinite(fund.metrics.ps));
  assert.ok(fund.metrics.evEbitda > 0 && Number.isFinite(fund.metrics.evEbitda));
  assert.match(fund.source, /ECB FX/);
});

test('expanded XBRL tags cover CostsAndExpenses, Other PP&E capex, combined debt, and institutional analytics', () => {
  const facts = {
    facts: {
      'us-gaap': {
        Revenues: {
          units: {
            USD: [
              { start: '2023-01-01', end: '2023-12-31', val: 100, form: '10-K', filed: '2024-02-01', accn: '1' },
              { start: '2024-01-01', end: '2024-12-31', val: 120, form: '10-K', filed: '2025-02-01', accn: '2' },
              { start: '2025-01-01', end: '2025-12-31', val: 144, form: '10-K', filed: '2026-02-01', accn: '3' },
            ],
          },
        },
        CostsAndExpenses: {
          units: { USD: [{ start: '2025-01-01', end: '2025-12-31', val: 100, form: '10-K', filed: '2026-02-01', accn: '3' }] },
        },
        GrossProfit: {
          units: {
            USD: [
              { start: '2024-01-01', end: '2024-12-31', val: 50, form: '10-K', filed: '2025-02-01', accn: '2' },
              { start: '2025-01-01', end: '2025-12-31', val: 72, form: '10-K', filed: '2026-02-01', accn: '3' },
            ],
          },
        },
        NetIncomeLoss: {
          units: {
            USD: [
              { start: '2023-01-01', end: '2023-12-31', val: 10, form: '10-K', filed: '2024-02-01', accn: '1' },
              { start: '2024-01-01', end: '2024-12-31', val: 15, form: '10-K', filed: '2025-02-01', accn: '2' },
              { start: '2025-01-01', end: '2025-12-31', val: 24, form: '10-K', filed: '2026-02-01', accn: '3' },
            ],
          },
        },
        NetCashProvidedByUsedInOperatingActivities: {
          units: { USD: [{ start: '2025-01-01', end: '2025-12-31', val: 40, form: '10-K', filed: '2026-02-01', accn: '3' }] },
        },
        PaymentsToAcquireOtherPropertyPlantAndEquipment: {
          units: { USD: [{ start: '2025-01-01', end: '2025-12-31', val: 10, form: '10-K', filed: '2026-02-01', accn: '3' }] },
        },
        DebtLongtermAndShorttermCombinedAmount: {
          units: {
            USD: [
              { end: '2024-12-31', val: 50, form: '10-K', filed: '2025-02-01', accn: '2' },
              { end: '2025-12-31', val: 40, form: '10-K', filed: '2026-02-01', accn: '3' },
            ],
          },
        },
        AssetsCurrent: {
          units: {
            USD: [
              { end: '2024-12-31', val: 40, form: '10-K', filed: '2025-02-01', accn: '2' },
              { end: '2025-12-31', val: 60, form: '10-K', filed: '2026-02-01', accn: '3' },
            ],
          },
        },
        LiabilitiesCurrent: {
          units: {
            USD: [
              { end: '2024-12-31', val: 30, form: '10-K', filed: '2025-02-01', accn: '2' },
              { end: '2025-12-31', val: 30, form: '10-K', filed: '2026-02-01', accn: '3' },
            ],
          },
        },
        Liabilities: {
          units: { USD: [{ end: '2025-12-31', val: 80, form: '10-K', filed: '2026-02-01', accn: '3' }] },
        },
        Assets: {
          units: {
            USD: [
              { end: '2024-12-31', val: 150, form: '10-K', filed: '2025-02-01', accn: '2' },
              { end: '2025-12-31', val: 200, form: '10-K', filed: '2026-02-01', accn: '3' },
            ],
          },
        },
        StockholdersEquity: {
          units: { USD: [{ end: '2025-12-31', val: 120, form: '10-K', filed: '2026-02-01', accn: '3' }] },
        },
        RetainedEarningsAccumulatedDeficit: {
          units: { USD: [{ end: '2025-12-31', val: 50, form: '10-K', filed: '2026-02-01', accn: '3' }] },
        },
        InterestExpense: {
          units: { USD: [{ start: '2025-01-01', end: '2025-12-31', val: 4, form: '10-K', filed: '2026-02-01', accn: '3' }] },
        },
        CashAndCashEquivalentsAtCarryingValue: {
          units: { USD: [{ end: '2025-12-31', val: 20, form: '10-K', filed: '2026-02-01', accn: '3' }] },
        },
      },
    },
  };
  const out = extractSecFundamentals(facts, NOW);
  assert.equal(out.years.at(-1).operatingIncome, 44);
  assert.equal(out.years.at(-1).freeCashFlow, 30);
  assert.equal(out.years.at(-1).debt, 40);
  assert.equal(out.latestBalance.currentAssets, 60);
  assert.equal(out.latestBalance.currentLiabilities, 30);
});

test('V2 search supports brand aliases, spaceless matching, share-class rank boost, and OTC dedup', async () => {
  const catalog = {
    fields: ['cik', 'name', 'ticker', 'exchange'],
    data: [
      [1, 'Alphabet Inc.', 'GOOGL', 'Nasdaq'],
      [2, 'NOVO NORDISK A S', 'NVO', 'NYSE'],
      [3, 'TAIWAN SEMICONDUCTOR MANUFACTURING CO LTD', 'TSM', 'NYSE'],
      [3, 'TAIWAN SEMICONDUCTOR MANUFACTURING CO LTD', 'TSMWF', 'OTC'],
      [4, 'BRUKER CORP', 'BRKR', 'Nasdaq'],
      [5, 'BERKSHIRE HATHAWAY INC', 'BRK-B', 'NYSE'],
      [5, 'BERKSHIRE HATHAWAY INC', 'BRK-A', 'NYSE'],
    ],
  };
  const engine = createOpenMarketEngine({
    userAgent: UA,
    clock: () => NOW,
    fetcher: async () => Response.json(catalog),
  });
  assert.equal((await engine.search('google')).results[0].t, 'GOOGL');
  assert.equal((await engine.search('novonordisk')).results[0].t, 'NVO');
  const tsmc = (await engine.search('tsmc')).results;
  assert.equal(tsmc[0].t, 'TSM');
  assert.ok(!tsmc.some(r => r.t === 'TSMWF'));
  assert.equal((await engine.search('brk')).results[0].t, 'BRK-B');
});

test('V2 peers fix ADRs, SIC industry hints, share-class dedup, mega-cap scale, and ETFs', () => {
  const brkPeers = findPeersForTicker('BRK-B', { limit: 5 });
  assert.ok(!brkPeers.includes('BRK.B') && !brkPeers.includes('BRK.A') && !brkPeers.includes('BRK-B'));

  const aaplPeers = findPeersForTicker('AAPL', { limit: 5 });
  assert.ok(!aaplPeers.includes('SONO'));

  const asmlPeers = findPeersForTicker('ASML', { limit: 5 });
  assert.ok(asmlPeers.some(sym => ['NVDA', 'AVGO', 'MU', 'AMD', 'TSM', 'AMAT', 'LRCX', 'KLAC'].includes(sym)));

  const rivnPeers = findPeersForTicker('RIVN', { sic: '3711', limit: 5 });
  assert.ok(rivnPeers.includes('TSLA'));

  const spyPeers = findPeersForTicker('SPY', { limit: 5 });
  assert.deepEqual(spyPeers, ['QQQ', 'VOO', 'IVV', 'IWM', 'DIA']);
});

test('V2 news ranks direct company items ahead of related macro, deduplicates syndications, and normalizes BRK.B', async () => {
  let yahooUrl = '';
  const rss = `
    <rss><channel>
      <item>
        <title>Fed chair discusses inflation path for 2027</title>
        <link>https://www.cnbc.com/fed-inflation</link>
        <pubDate>Sat, 19 Dec 2026 17:00:00 GMT</pubDate>
      </item>
      <item>
        <title>Berkshire Hathaway boosts cash stake to record high</title>
        <link>https://247wallst.com/brk-cash-1</link>
        <pubDate>Fri, 18 Dec 2026 12:00:00 GMT</pubDate>
      </item>
      <item>
        <title>Berkshire Hathaway boosts cash stake to record high today</title>
        <link>https://www.reuters.com/brk-cash-2</link>
        <pubDate>Fri, 18 Dec 2026 12:00:00 GMT</pubDate>
      </item>
    </channel></rss>`;
  const engine = createOpenMarketEngine({
    userAgent: UA,
    clock: () => NOW,
    fetcher: async url => {
      const u = new URL(url);
      if (u.hostname === 'feeds.finance.yahoo.com') { yahooUrl = url; return new Response(rss); }
      if (u.hostname === 'www.sec.gov') return Response.json({ fields: ['cik', 'name', 'ticker', 'exchange'], data: [[1067983, 'BERKSHIRE HATHAWAY INC', 'BRK-B', 'NYSE']] });
      if (u.hostname === 'data.sec.gov') return Response.json({ cik: '0001067983', name: 'BERKSHIRE HATHAWAY INC', filings: { recent: { accessionNumber: [] } } });
      throw new Error('Unexpected: ' + url);
    },
  });
  const out = await engine.news('BRK.B');
  assert.match(yahooUrl, /s=BRK-B/);
  assert.equal(out.items[0].relevance, 'direct');
  assert.equal(out.items[0].source, 'Reuters');
  assert.equal(out.items.filter(i => /boosts cash stake/i.test(i.title)).length, 1);
  assert.equal(out.items.at(-1).relevance, 'related');
});

test('single-flight coalescing shares concurrent SEC directory fetches', async () => {
  let catalogFetches = 0;
  const engine = createOpenMarketEngine({
    userAgent: UA,
    clock: () => NOW,
    fetcher: async () => {
      catalogFetches++;
      await new Promise(r => setTimeout(r, 25));
      return Response.json({ fields: ['cik', 'name', 'ticker', 'exchange'], data: [[320193, 'Apple Inc.', 'AAPL', 'Nasdaq']] });
    },
  });
  const results = await Promise.all([
    engine.search('AAPL'), engine.search('AAPL'), engine.search('AAPL'), engine.search('AAPL'), engine.search('AAPL'),
  ]);
  assert.equal(catalogFetches, 1);
  assert.ok(results.every(r => r.results[0].t === 'AAPL'));
});
